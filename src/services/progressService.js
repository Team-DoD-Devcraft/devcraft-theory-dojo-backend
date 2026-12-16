const Progress = require('../models/Progress');
const Lesson = require('../models/Lesson');
const PuzzleAttempt = require('../models/PuzzleAttempt');

// Timezone policy: all streakDays and weeklyActivity calculations use UTC calendar dates.
const DAY_INDEX_MAP = [6, 0, 1, 2, 3, 4, 5]; // Map UTC getUTCDay() (0=Sun..6=Sat) to M..S (0..6)
const LESSON_COMPLETION_XP = 50;

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function getYesterdayDateString() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function defaultWeek() {
  return [
    { day: 'M', active: false },
    { day: 'T', active: false },
    { day: 'W', active: false },
    { day: 'T', active: false },
    { day: 'F', active: false },
    { day: 'S', active: false },
    { day: 'S', active: false },
  ];
}

function isAfterInCurriculumOrder(candidate, reference) {
  if (candidate.order !== reference.order) {
    return candidate.order > reference.order;
  }
  return candidate.lessonId > reference.lessonId;
}

function computeTargetActiveLessonIndex(allLessonsSorted, activeLessonsSorted, progressDoc) {
  if (!Array.isArray(activeLessonsSorted) || activeLessonsSorted.length === 0) {
    return -1;
  }

  const completedSet = new Set(progressDoc?.completedLessons || []);
  const storedId = progressDoc?.currentLessonId;
  const storedActiveIdx = activeLessonsSorted.findIndex((l) => l.lessonId === storedId);

  if (completedSet.size === 0) {
    return storedActiveIdx >= 0 ? storedActiveIdx : 0;
  }

  let furthestCompleted = null;
  for (const lesson of allLessonsSorted) {
    if (completedSet.has(lesson.lessonId)) {
      if (!furthestCompleted || isAfterInCurriculumOrder(lesson, furthestCompleted)) {
        furthestCompleted = lesson;
      }
    }
  }

  if (furthestCompleted) {
    const nextAfterIdx = activeLessonsSorted.findIndex(
      (l) => !completedSet.has(l.lessonId) && isAfterInCurriculumOrder(l, furthestCompleted)
    );
    if (nextAfterIdx >= 0) {
      return nextAfterIdx;
    }
  }

  const firstUncompletedIdx = activeLessonsSorted.findIndex((l) => !completedSet.has(l.lessonId));
  if (firstUncompletedIdx >= 0) {
    return firstUncompletedIdx;
  }

  return activeLessonsSorted.length - 1;
}

async function getOrCreateProgress(user, courseId = 'react-fundamentals') {
  const userId = String(user?.userId || '').trim();
  if (!userId) {
    const err = new Error('Authenticated immutable userId is required.');
    err.statusCode = 401;
    throw err;
  }

  const userEmail = String(user?.email || '')
    .trim()
    .toLowerCase();

  const existing = await Progress.findOne({ userId, courseId });
  if (existing) {
    if (userEmail && existing.userEmail !== userEmail) {
      existing.userEmail = userEmail;
      await existing.save();
    }
    return existing;
  }

  // Security: never auto-adopt legacy Progress records by unverified email equality.
  return Progress.findOneAndUpdate(
    { userId, courseId },
    {
      $setOnInsert: {
        userId,
        userEmail,
        courseId,
        completedLessons: [],
        currentLessonId: 1,
        streakDays: 0,
        totalXp: 0,
        solvedPuzzles: [],
        weeklyActivity: defaultWeek(),
        lastActiveDate: '',
      },
    },
    { upsert: true, new: true }
  );
}

async function reconcileCurrentLessonByCurriculumOrder(userId, courseId) {
  const allLessons = await Lesson.find({ courseId })
    .sort({ order: 1, lessonId: 1 })
    .select('lessonId order isArchived');

  if (!Array.isArray(allLessons) || allLessons.length === 0) {
    return Progress.findOne({ userId, courseId });
  }

  const activeLessons = allLessons.filter((l) => !l.isArchived);
  if (activeLessons.length === 0) {
    return Progress.findOne({ userId, courseId });
  }

  const progress = await Progress.findOne({ userId, courseId });
  if (!progress) {
    return null;
  }

  const completedSet = new Set(progress.completedLessons || []);
  const storedActiveIdx = activeLessons.findIndex((l) => l.lessonId === progress.currentLessonId);
  const targetIdx = computeTargetActiveLessonIndex(allLessons, activeLessons, progress);

  if (targetIdx < 0) {
    return progress;
  }

  const targetLessonId = activeLessons[targetIdx].lessonId;
  const needsUpdate =
    storedActiveIdx === -1 ||
    (completedSet.has(progress.currentLessonId) && progress.currentLessonId !== targetLessonId) ||
    storedActiveIdx < targetIdx;

  if (!needsUpdate || progress.currentLessonId === targetLessonId) {
    return progress;
  }

  // Only block overwriting if a concurrent writer has already advanced to an active uncompleted lesson at or ahead of targetIdx
  const nonRegressingAheadIds = activeLessons
    .slice(targetIdx)
    .map((l) => l.lessonId)
    .filter((id) => !completedSet.has(id) || id === targetLessonId);

  await Progress.updateOne(
    {
      userId,
      courseId,
      currentLessonId: { $nin: nonRegressingAheadIds },
    },
    {
      $set: { currentLessonId: targetLessonId },
    }
  );

  return Progress.findOne({ userId, courseId });
}

async function recordDailyActivityAtomically(userId, courseId) {
  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();
  const dayIdx = DAY_INDEX_MAP[new Date().getUTCDay()];

  await Progress.updateOne(
    {
      userId,
      courseId,
      $or: [{ weeklyActivity: { $exists: false } }, { weeklyActivity: { $size: 0 } }],
    },
    { $set: { weeklyActivity: defaultWeek() } }
  );

  await Progress.updateOne(
    { userId, courseId },
    { $set: { [`weeklyActivity.${dayIdx}.active`]: true } }
  );

  const continuedStreak = await Progress.findOneAndUpdate(
    { userId, courseId, lastActiveDate: yesterday },
    { $set: { lastActiveDate: today }, $inc: { streakDays: 1 } },
    { new: true }
  );
  if (continuedStreak) return continuedStreak;

  const resetStreak = await Progress.findOneAndUpdate(
    { userId, courseId, lastActiveDate: { $nin: [today, yesterday] } },
    { $set: { lastActiveDate: today, streakDays: 1 } },
    { new: true }
  );
  if (resetStreak) return resetStreak;

  return Progress.findOne({ userId, courseId });
}

async function awardBatchProgressAtomically({
  user,
  courseId = 'react-fundamentals',
  lessonId,
  solvedRewards = [],
  lessonCompleted = false,
}) {
  const base = await getOrCreateProgress(user, courseId);
  const userId = base.userId;
  let xpAwarded = 0;

  for (const item of solvedRewards) {
    const reward = Number(item.xpReward) || 25;
    const wonSolve = await Progress.findOneAndUpdate(
      { userId, courseId, solvedPuzzles: { $ne: item.puzzleId } },
      {
        $addToSet: { solvedPuzzles: item.puzzleId },
        $inc: { totalXp: reward },
      },
      { new: true }
    );
    if (wonSolve) {
      xpAwarded += reward;
    }
  }

  if (lessonCompleted) {
    const wonLesson = await Progress.findOneAndUpdate(
      { userId, courseId, completedLessons: { $ne: lessonId } },
      {
        $addToSet: { completedLessons: lessonId },
        $inc: { totalXp: LESSON_COMPLETION_XP },
      },
      { new: true }
    );
    if (wonLesson) {
      xpAwarded += LESSON_COMPLETION_XP;
    }
  }

  await reconcileCurrentLessonByCurriculumOrder(userId, courseId);
  const freshProgress = await recordDailyActivityAtomically(userId, courseId);
  return { progress: freshProgress, xpAwarded };
}

async function completeLessonAtomically({ user, courseId = 'react-fundamentals', lessonId }) {
  const base = await getOrCreateProgress(user, courseId);
  const userId = base.userId;
  let xpAwarded = 0;

  const wonLesson = await Progress.findOneAndUpdate(
    { userId, courseId, completedLessons: { $ne: lessonId } },
    {
      $addToSet: { completedLessons: lessonId },
      $inc: { totalXp: LESSON_COMPLETION_XP },
    },
    { new: true }
  );

  if (wonLesson) {
    xpAwarded = LESSON_COMPLETION_XP;
  }

  await reconcileCurrentLessonByCurriculumOrder(userId, courseId);
  const freshProgress = await recordDailyActivityAtomically(userId, courseId);
  return { progress: freshProgress, xpAwarded };
}

function computeAttributedXpFromSnapshot(pendingGrant, progressDoc, lessonId, passed) {
  if (!pendingGrant || !progressDoc) return 0;

  const preSolvedSet = new Set(pendingGrant.preSolvedPuzzles || []);
  const postSolvedSet = new Set(progressDoc.solvedPuzzles || []);
  let attributedXp = 0;

  for (const item of pendingGrant.solvedRewards || []) {
    const reward = Number(item.xpReward) || 25;
    if (!preSolvedSet.has(item.puzzleId) && postSolvedSet.has(item.puzzleId)) {
      attributedXp += reward;
    }
  }

  const postCompletedSet = new Set(progressDoc.completedLessons || []);
  if (passed && !pendingGrant.preLessonCompleted && postCompletedSet.has(lessonId)) {
    attributedXp += LESSON_COMPLETION_XP;
  }

  return attributedXp;
}

async function finalizePendingAttemptAtomically(user, attemptDoc) {
  if (!attemptDoc || attemptDoc.status === 'completed') {
    const progress = await getOrCreateProgress(user, attemptDoc?.courseId || 'react-fundamentals');
    return { attemptDoc, progress };
  }

  const pendingGrant = attemptDoc.pendingGrant || {
    solvedRewards: [],
    preSolvedPuzzles: [],
    preLessonCompleted: false,
  };

  const { progress, xpAwarded: liveAwarded } = await awardBatchProgressAtomically({
    user,
    courseId: attemptDoc.courseId,
    lessonId: attemptDoc.lessonId,
    solvedRewards: pendingGrant.solvedRewards || [],
    lessonCompleted: Boolean(attemptDoc.passed),
  });

  const snapshotXp = computeAttributedXpFromSnapshot(
    pendingGrant,
    progress,
    attemptDoc.lessonId,
    Boolean(attemptDoc.passed)
  );
  const finalXpAwarded = Math.max(liveAwarded, snapshotXp);

  const finalized = await PuzzleAttempt.findOneAndUpdate(
    { _id: attemptDoc._id },
    {
      $set: {
        status: 'completed',
        xpAwarded: finalXpAwarded,
      },
      $unset: {
        pendingGrant: 1,
      },
    },
    { new: true }
  );

  return {
    attemptDoc: finalized || attemptDoc,
    progress,
  };
}

async function recoverPendingAttemptsForUser(user, courseId) {
  const userId = String(user?.userId || '').trim();
  if (!userId) return [];

  const filter = { userId, status: 'pending' };
  if (courseId) filter.courseId = courseId;

  const pendingAttempts = await PuzzleAttempt.find(filter).sort({ createdAt: 1 });
  const recovered = [];
  for (const pending of pendingAttempts) {
    const res = await finalizePendingAttemptAtomically(user, pending);
    recovered.push(res);
  }
  return recovered;
}

module.exports = {
  LESSON_COMPLETION_XP,
  computeTargetActiveLessonIndex,
  getOrCreateProgress,
  reconcileCurrentLessonByCurriculumOrder,
  recordDailyActivityAtomically,
  awardBatchProgressAtomically,
  completeLessonAtomically,
  finalizePendingAttemptAtomically,
  recoverPendingAttemptsForUser,
  defaultWeek,
};
