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
    const courseId = legacyDoc.courseId;
    const targetDoc = await Progress.findOne({ userId: cleanSub, courseId });

    if (!targetDoc) {
      await Progress.updateOne(
        { _id: legacyDoc._id },
        {
          $set: {
            userId: cleanSub,
            ...(cleanEmail ? { userEmail: cleanEmail } : {}),
          },
        }
      );
      await reconcileCurrentLessonByCurriculumOrder(cleanSub, courseId);
      summary.progressRebound += 1;
    } else {
      const mergedCompleted = Array.from(
        new Set([...(targetDoc.completedLessons || []), ...(legacyDoc.completedLessons || [])])
      );
      const mergedSolved = Array.from(
        new Set([...(targetDoc.solvedPuzzles || []), ...(legacyDoc.solvedPuzzles || [])])
      );
      const recomputedXp = await computeDeduplicatedCourseXp(
        courseId,
        mergedCompleted,
        mergedSolved
      );
      const safeTotalXp = Math.max(recomputedXp, targetDoc.totalXp || 0, legacyDoc.totalXp || 0);

      await Progress.updateOne(
        { _id: targetDoc._id },
        {
          $set: {
            completedLessons: mergedCompleted,
            solvedPuzzles: mergedSolved,
            totalXp: safeTotalXp,
            streakDays: Math.max(targetDoc.streakDays || 0, legacyDoc.streakDays || 0),
            ...(cleanEmail ? { userEmail: cleanEmail } : {}),
          },
        }
      );
      await Progress.deleteOne({ _id: legacyDoc._id });
      await reconcileCurrentLessonByCurriculumOrder(cleanSub, courseId);
      summary.progressMerged += 1;
    }
  }

  // Group legacy attempts by (courseId, lessonId) so attempt numbers stay unique if canonicalSub already has attempts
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
