const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Course = require('../src/models/Course');
const Lesson = require('../src/models/Lesson');
const Puzzle = require('../src/models/Puzzle');
const { Counter, MAX_SAFE_COUNTER_ID, ARCHIVE_SCHEMA_FENCE_KEY } = require('../src/models/Counter');

const MIN_COUNTER_HEADROOM = 1000;

async function evaluatePreV11RollbackSafety() {
  const [
    fenceDoc,
    archivedCourses,
    archivedLessons,
    archivedPuzzles,
    lessonCounter,
    puzzleCounter,
    highestLesson,
    highestPuzzle,
  ] = await Promise.all([
    Counter.findOne({ _id: ARCHIVE_SCHEMA_FENCE_KEY }),
    Course.countDocuments({ isArchived: true }),
    Lesson.countDocuments({ isArchived: true }),
    Puzzle.countDocuments({ isArchived: true }),
    Counter.findOne({ _id: 'lessonId' }),
    Counter.findOne({ _id: 'puzzleId' }),
    Lesson.findOne().sort({ lessonId: -1 }).select('lessonId'),
    Puzzle.findOne().sort({ puzzleId: -1 }).select('puzzleId'),
  ]);

  const archiveFenceSet = Boolean(fenceDoc && fenceDoc.seq >= 1);
  const hasArchivedRecords = archivedCourses > 0 || archivedLessons > 0 || archivedPuzzles > 0;

  const effectiveLessonFloor = Math.max(lessonCounter?.seq || 0, highestLesson?.lessonId || 0);
  const effectivePuzzleFloor = Math.max(puzzleCounter?.seq || 0, highestPuzzle?.puzzleId || 0);
  const lessonHeadroom = MAX_SAFE_COUNTER_ID - effectiveLessonFloor;
  const puzzleHeadroom = MAX_SAFE_COUNTER_ID - effectivePuzzleFloor;

  return {
    safeForArchiveUnawareRollback: !archiveFenceSet && !hasArchivedRecords,
    archiveFenceSet,
    archivedCounts: {
      courses: archivedCourses,
      lessons: archivedLessons,
      puzzles: archivedPuzzles,
    },
    counterPreflight: {
      sufficientAllocationHeadroom:
        lessonHeadroom >= MIN_COUNTER_HEADROOM && puzzleHeadroom >= MIN_COUNTER_HEADROOM,
      effectiveLessonFloor,
      effectivePuzzleFloor,
      lessonHeadroom,
      puzzleHeadroom,
    },
  };
}

if (require.main === module) {
  dotenv.config();
  const mongoUri = (process.env.MONGO_URI || '').trim();
  if (!mongoUri) {
    console.error('[Rollback Check Error] MONGO_URI is required.');
    process.exit(1);
  }

  mongoose
    .connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
    .then(() => evaluatePreV11RollbackSafety())
    .then(async (report) => {
      await mongoose.disconnect();
      if (!report.counterPreflight.sufficientAllocationHeadroom) {
        console.error(
          `[Counter Preflight Warning] High stored ID floor detected: ${JSON.stringify(report.counterPreflight)}`
        );
      }
      if (!report.safeForArchiveUnawareRollback) {
        console.error(
          `[Rollback Blocked] Datastore has archive fence=${report.archiveFenceSet} and archived counts=${JSON.stringify(report.archivedCounts)}. Do NOT route traffic to archive-unaware (< v1.1) application instances.`
        );
        process.exit(1);
      }
      console.log('[Rollback Check] Safe: no archive writes or fence recorded in datastore.');
      process.exit(0);
    })
    .catch(async (err) => {
      await mongoose.disconnect().catch(() => {});
      console.error(`[Rollback Check Error] ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  MIN_COUNTER_HEADROOM,
  evaluatePreV11RollbackSafety,
};
