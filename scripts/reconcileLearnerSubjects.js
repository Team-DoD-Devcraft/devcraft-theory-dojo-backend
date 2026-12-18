const fs = require('fs');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Progress = require('../src/models/Progress');
const Puzzle = require('../src/models/Puzzle');
const PuzzleAttempt = require('../src/models/PuzzleAttempt');
const { allocateNextId } = require('../src/models/Counter');
const {
  LESSON_COMPLETION_XP,
  reconcileCurrentLessonByCurriculumOrder,
} = require('../src/services/progressService');

function validateSubjectMappings(mappings) {
  if (!Array.isArray(mappings) || mappings.length === 0) {
    throw new Error('Mappings must be a non-empty array of { legacyUserId, canonicalSub } pairs.');
  }

  const seenLegacy = new Set();
  for (let i = 0; i < mappings.length; i += 1) {
    const entry = mappings[i];
    if (!entry || typeof entry !== 'object' || 'matchByEmail' in entry) {
      throw new Error(
        `Invalid mapping at index ${i}: unverified email-based auto-matching is forbidden.`
      );
    }

    const legacyUserId = typeof entry.legacyUserId === 'string' ? entry.legacyUserId.trim() : '';
    const canonicalSub = typeof entry.canonicalSub === 'string' ? entry.canonicalSub.trim() : '';

    if (!legacyUserId || !canonicalSub) {
      throw new Error(
        `Invalid mapping at index ${i}: both non-empty legacyUserId and canonicalSub are required.`
      );
    }
    if (legacyUserId === canonicalSub) {
      throw new Error(
        `Invalid mapping at index ${i}: legacyUserId and canonicalSub are identical.`
      );
    }
    if (seenLegacy.has(legacyUserId)) {
      throw new Error(`Duplicate legacyUserId "${legacyUserId}" in mapping file.`);
    }
    seenLegacy.add(legacyUserId);
  }
}

async function computeDeduplicatedCourseXp(courseId, completedLessons, solvedPuzzles) {
  let xp = completedLessons.length * LESSON_COMPLETION_XP;
  if (solvedPuzzles.length > 0) {
    const puzzleDocs = await Puzzle.find({
      courseId,
      puzzleId: { $in: solvedPuzzles },
    }).select('puzzleId xpReward');
    const rewardMap = new Map(puzzleDocs.map((p) => [p.puzzleId, Number(p.xpReward) || 25]));
    for (const pid of solvedPuzzles) {
      xp += rewardMap.get(pid) || 25;
    }
  }
  return xp;
}

function mergeWeeklyActivity(targetWeek = [], legacyWeek = []) {
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return days.map((day, idx) => ({
    day: targetWeek[idx]?.day || legacyWeek[idx]?.day || day,
    active: Boolean(targetWeek[idx]?.active || legacyWeek[idx]?.active),
  }));
}

function mergeLastActiveDate(dateA = '', dateB = '') {
  const a = typeof dateA === 'string' ? dateA.trim() : '';
  const b = typeof dateB === 'string' ? dateB.trim() : '';
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

function toPlainRewardGrants(raw) {
  if (!raw) return {};
  if (raw instanceof Map) {
    return Object.fromEntries(raw.entries());
  }
  if (typeof raw === 'object') {
    return { ...raw };
  }
  return {};
}

function mergeRewardGrants(targetGrants, legacyGrants) {
  const merged = {
    ...toPlainRewardGrants(legacyGrants),
    ...toPlainRewardGrants(targetGrants),
  };
  return merged;
}

async function mergeProgressCourseAtomically(legacyDoc, cleanSub, cleanEmail) {
  const courseId = legacyDoc.courseId;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const targetDoc = await Progress.findOne({ userId: cleanSub, courseId });

    if (!targetDoc) {
      try {
        await Progress.updateOne(
          { _id: legacyDoc._id, userId: legacyDoc.userId },
          {
            $set: {
              userId: cleanSub,
              ...(cleanEmail ? { userEmail: cleanEmail } : {}),
            },
          }
        );
        await reconcileCurrentLessonByCurriculumOrder(cleanSub, courseId);
        return 'rebound';
      } catch (err) {
        if (err && err.code === 11000) {
          continue;
        }
        throw err;
      }
    }

    const mergedCompleted = Array.from(
      new Set([...(targetDoc.completedLessons || []), ...(legacyDoc.completedLessons || [])])
    );
    const mergedSolved = Array.from(
      new Set([...(targetDoc.solvedPuzzles || []), ...(legacyDoc.solvedPuzzles || [])])
    );
    const recomputedXp = await computeDeduplicatedCourseXp(courseId, mergedCompleted, mergedSolved);
    const safeTotalXp = Math.max(recomputedXp, targetDoc.totalXp || 0, legacyDoc.totalXp || 0);
    const mergedWeek = mergeWeeklyActivity(targetDoc.weeklyActivity, legacyDoc.weeklyActivity);
    const mergedLastDate = mergeLastActiveDate(targetDoc.lastActiveDate, legacyDoc.lastActiveDate);
    const mergedRewardGrants = mergeRewardGrants(targetDoc.rewardGrants, legacyDoc.rewardGrants);

    const casConditions = [];
    if (typeof targetDoc.streakDays === 'number') {
      casConditions.push({ streakDays: targetDoc.streakDays });
    } else {
      casConditions.push({ $or: [{ streakDays: 0 }, { streakDays: { $exists: false } }] });
    }
    if (typeof targetDoc.lastActiveDate === 'string' && targetDoc.lastActiveDate.length > 0) {
      casConditions.push({ lastActiveDate: targetDoc.lastActiveDate });
    } else {
      casConditions.push({
        $or: [{ lastActiveDate: '' }, { lastActiveDate: { $exists: false } }],
      });
    }

    const casFilter = {
      _id: targetDoc._id,
      completedLessons: targetDoc.completedLessons || [],
      solvedPuzzles: targetDoc.solvedPuzzles || [],
      totalXp: targetDoc.totalXp || 0,
      $and: casConditions,
      ...(typeof targetDoc.__v === 'number' ? { __v: targetDoc.__v } : {}),
    };
    if (Array.isArray(targetDoc.weeklyActivity) && targetDoc.weeklyActivity.length === 7) {
      for (let i = 0; i < 7; i += 1) {
        casFilter[`weeklyActivity.${i}.active`] = Boolean(targetDoc.weeklyActivity[i]?.active);
      }
    }

    // Compare-and-swap against full progress snapshot (including streak & weekly activity) so concurrent writes are never overwritten
    const casRes = await Progress.updateOne(casFilter, {
      $set: {
        completedLessons: mergedCompleted,
        solvedPuzzles: mergedSolved,
        totalXp: safeTotalXp,
        streakDays: Math.max(targetDoc.streakDays || 0, legacyDoc.streakDays || 0),
        weeklyActivity: mergedWeek,
        lastActiveDate: mergedLastDate,
        ...(Object.keys(mergedRewardGrants).length > 0 ? { rewardGrants: mergedRewardGrants } : {}),
        ...(cleanEmail ? { userEmail: cleanEmail } : {}),
      },
      ...(typeof targetDoc.__v === 'number' ? { $inc: { __v: 1 } } : {}),
    });

    if (casRes?.modifiedCount === 1) {
      await Progress.deleteOne({ _id: legacyDoc._id });
      await reconcileCurrentLessonByCurriculumOrder(cleanSub, courseId);
      return 'merged';
    }
  }

  throw new Error(
    `Concurrent Progress updates detected for userId="${cleanSub}", courseId="${courseId}". Quiesce learner writes and retry.`
  );
}

async function reconcileLearnerSubjectMapping({
  legacyUserId,
  canonicalSub,
  verifiedEmail = '',
  dryRun = true,
}) {
  validateSubjectMappings([{ legacyUserId, canonicalSub }]);

  const cleanLegacy = legacyUserId.trim();
  const cleanSub = canonicalSub.trim();
  const cleanEmail = String(verifiedEmail || '')
    .trim()
    .toLowerCase();

  const [legacyProgressDocs, legacyAttempts] = await Promise.all([
    Progress.find({ userId: cleanLegacy }),
    PuzzleAttempt.find({ userId: cleanLegacy }).sort({ createdAt: 1, attempt: 1 }),
  ]);

  // Preflight check: fail BEFORE any writes if transferring submissionKeys would collide on (userId, submissionKey)
  const legacyKeys = legacyAttempts
    .map((a) => a.submissionKey)
    .filter((k) => typeof k === 'string' && k.length > 0);
  if (legacyKeys.length > 0) {
    const conflictingAttempt = await PuzzleAttempt.findOne({
      userId: cleanSub,
      submissionKey: { $in: legacyKeys },
    });
    if (conflictingAttempt) {
      throw new Error(
        `Submission key conflict detected before migration for canonicalSub="${cleanSub}" (key="${conflictingAttempt.submissionKey}"). Resolve key collision explicitly before migrating.`
      );
    }
  }

  const summary = {
    legacyUserId: cleanLegacy,
    canonicalSub: cleanSub,
    dryRun,
    progressCoursesFound: legacyProgressDocs.map((p) => p.courseId),
    attemptsFound: legacyAttempts.length,
    progressMerged: 0,
    progressRebound: 0,
    attemptsRebound: 0,
  };

  if (dryRun) {
    return summary;
  }

  for (const legacyDoc of legacyProgressDocs) {
    const outcome = await mergeProgressCourseAtomically(legacyDoc, cleanSub, cleanEmail);
    if (outcome === 'merged') {
      summary.progressMerged += 1;
    } else {
      summary.progressRebound += 1;
    }
  }

  const byCourseLesson = new Map();
  for (const att of legacyAttempts) {
    const key = `${att.courseId}::${att.lessonId}`;
    if (!byCourseLesson.has(key)) byCourseLesson.set(key, []);
    byCourseLesson.get(key).push(att);
  }

  for (const [, group] of byCourseLesson.entries()) {
    const { courseId, lessonId } = group[0];
    const existingCanonicalAttempts = await PuzzleAttempt.find({
      userId: cleanSub,
      courseId,
      lessonId,
    }).select('attempt');
    const maxExistingAttempt = existingCanonicalAttempts.reduce(
      (max, doc) => Math.max(max, doc.attempt || 0),
      0
    );

    const counterKey = `attempt:${cleanSub}:${courseId}:${lessonId}`;
    for (const legacyAtt of group) {
      const nextAttemptNum = await allocateNextId(counterKey, maxExistingAttempt);
      await PuzzleAttempt.updateOne(
        { _id: legacyAtt._id },
        {
          $set: {
            userId: cleanSub,
            attempt: nextAttemptNum,
            ...(cleanEmail ? { userEmail: cleanEmail } : {}),
          },
        }
      );
      summary.attemptsRebound += 1;
    }
  }

  return summary;
}

if (require.main === module) {
  dotenv.config();
  const mappingPath = process.argv[2];
  const applyFlag = process.argv.includes('--apply');
  const mongoUri = (process.env.MONGO_URI || '').trim();

  if (!mappingPath || !mongoUri) {
    console.error(
      'Usage: node scripts/reconcileLearnerSubjects.js <verified-mappings.json> [--apply]'
    );
    process.exit(1);
  }

  const rawMappings = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
  validateSubjectMappings(rawMappings);

  mongoose
    .connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
    .then(async () => {
      const results = [];
      for (const item of rawMappings) {
        results.push(
          await reconcileLearnerSubjectMapping({
            ...item,
            dryRun: !applyFlag,
          })
        );
      }
      console.log(JSON.stringify({ dryRun: !applyFlag, results }, null, 2));
      await mongoose.disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      await mongoose.disconnect().catch(() => {});
      console.error(`[Subject Migration Error] ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  validateSubjectMappings,
  reconcileLearnerSubjectMapping,
};
