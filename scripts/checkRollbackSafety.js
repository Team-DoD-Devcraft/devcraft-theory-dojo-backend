const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Course = require('../src/models/Course');
const Lesson = require('../src/models/Lesson');
const Puzzle = require('../src/models/Puzzle');
const { Counter, ARCHIVE_SCHEMA_FENCE_KEY } = require('../src/models/Counter');

async function evaluatePreV11RollbackSafety() {
  const [fenceDoc, archivedCourses, archivedLessons, archivedPuzzles] = await Promise.all([
    Counter.findOne({ _id: ARCHIVE_SCHEMA_FENCE_KEY }),
    Course.countDocuments({ isArchived: true }),
    Lesson.countDocuments({ isArchived: true }),
    Puzzle.countDocuments({ isArchived: true }),
  ]);

  const archiveFenceSet = Boolean(fenceDoc && fenceDoc.seq >= 1);
  const hasArchivedRecords = archivedCourses > 0 || archivedLessons > 0 || archivedPuzzles > 0;

  return {
    safeForArchiveUnawareRollback: !archiveFenceSet && !hasArchivedRecords,
    archiveFenceSet,
    archivedCounts: {
      courses: archivedCourses,
      lessons: archivedLessons,
      puzzles: archivedPuzzles,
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
      if (!report.safeForArchiveUnawareRollback) {
        console.error(
          `[Rollback Blocked] Datastore has archive fence=${report.archiveFenceSet} and archived counts=${JSON.stringify(report.archivedCounts)}. Do NOT route traffic to archive-unaware (< v1.1) application instances.`
        );
        process.exit(1);
      }
      console.log('[Rollback Check] Safe: no archive writes recorded in datastore.');
      process.exit(0);
    })
    .catch(async (err) => {
      await mongoose.disconnect().catch(() => {});
      console.error(`[Rollback Check Error] ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  evaluatePreV11RollbackSafety,
};
