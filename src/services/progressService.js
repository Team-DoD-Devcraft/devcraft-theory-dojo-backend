const Progress = require('../models/Progress');

// Timezone policy: all streakDays and weeklyActivity calculations use UTC calendar dates.
const DAY_INDEX_MAP = [6, 0, 1, 2, 3, 4, 5]; // Map UTC getUTCDay() (0=Sun..6=Sat) to M..S (0..6)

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

async function getOrCreateProgress(user, courseId = 'react-fundamentals') {
  const userId = String(user?.userId || user?.email || '').trim();
  const userEmail = String(user?.email || '')
    .trim()
    .toLowerCase();

  let existing = await Progress.findOne({ userId, courseId });
  if (existing) {
    if (userEmail && existing.userEmail !== userEmail) {
      existing.userEmail = userEmail;
      await existing.save();
    }
    return existing;
  }

  // Migrate legacy records created solely by userEmail if no userId document exists yet
  if (userEmail) {
    const legacy = await Progress.findOneAndUpdate(
      { userEmail, courseId, $or: [{ userId: { $exists: false } }, { userId: '' }] },
      { $set: { userId, userEmail } },
      { new: true }
    );
    if (legacy) return legacy;
  }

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

async function recordDailyActivityAtomically(userId, courseId) {
  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();
  const dayIdx = DAY_INDEX_MAP[new Date().getUTCDay()];

  // Ensure weeklyActivity has 7 items before indexed update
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

  // Atomically advance streak once per UTC calendar day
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
  nextLessonId = 1,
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
        $inc: { totalXp: 50 },
        $max: { currentLessonId: nextLessonId },
      },
      { new: true }
    );
    if (wonLesson) {
      xpAwarded += 50;
    }
  }

  const freshProgress = await recordDailyActivityAtomically(userId, courseId);
  return { progress: freshProgress, xpAwarded };
}

async function completeLessonAtomically({
  user,
  courseId = 'react-fundamentals',
  lessonId,
  nextLessonId,
}) {
  const base = await getOrCreateProgress(user, courseId);
  const userId = base.userId;
  let xpAwarded = 0;

  const wonLesson = await Progress.findOneAndUpdate(
    { userId, courseId, completedLessons: { $ne: lessonId } },
    {
      $addToSet: { completedLessons: lessonId },
      $inc: { totalXp: 50 },
      $max: { currentLessonId: nextLessonId },
    },
    { new: true }
  );

  if (wonLesson) {
    xpAwarded = 50;
  }

  const freshProgress = await recordDailyActivityAtomically(userId, courseId);
  return { progress: freshProgress, xpAwarded };
}

module.exports = {
  getOrCreateProgress,
  recordDailyActivityAtomically,
  awardBatchProgressAtomically,
  completeLessonAtomically,
  defaultWeek,
};
