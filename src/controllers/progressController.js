const Lesson = require('../models/Lesson');
const Course = require('../models/Course');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const {
  getOrCreateProgress,
  completeLessonAtomically,
  defaultWeek,
} = require('../services/progressService');
const { toProgressDto } = require('../utils/dtos');

function formatAttemptDate(dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// @desc    Get authenticated user progress, attempt history, and stats
// @route   GET /api/progress?courseId=react-fundamentals
exports.getUserProgress = async (req, res, next) => {
  try {
    const authUserId = req.user.userId;
    const authEmail = req.user.email;
    const requestedUserId = req.query.userId ? String(req.query.userId).trim() : null;
    const requestedEmail = req.query.userEmail
      ? String(req.query.userEmail).trim().toLowerCase()
      : null;

    if (
      (requestedUserId && requestedUserId !== authUserId) ||
      (requestedEmail && requestedEmail !== authEmail)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot access another learner progress',
      });
    }

    const courseId = req.query.courseId || 'react-fundamentals';
    const progress = await getOrCreateProgress(req.user, courseId);

    const [courseDoc, lessonDocs, attempts] = await Promise.all([
      Course.findOne({ courseId }),
      Lesson.find({ courseId }).sort({ order: 1 }),
      PuzzleAttempt.find({
        $or: [{ userId: authUserId }, { userEmail: authEmail, userId: { $exists: false } }],
        courseId,
      }).sort({ createdAt: -1 }),
    ]);

    const lessonMap = new Map(lessonDocs.map((l) => [l.lessonId, l]));
    const attemptsByLesson = new Map();

    for (const att of attempts) {
      if (!attemptsByLesson.has(att.lessonId)) {
        attemptsByLesson.set(att.lessonId, []);
      }
      attemptsByLesson.get(att.lessonId).push({
        attempt: att.attempt,
        date: formatAttemptDate(att.createdAt),
        score: att.score,
        total: att.total,
      });
    }

    const progressLessons = Array.from(attemptsByLesson.entries()).map(([lId, attList]) => {
      const lDoc = lessonMap.get(lId);
      return {
        id: String(lId),
        title: lDoc?.title || `Lesson ${lId}`,
        course: courseDoc?.title || 'Course',
        glyph: lDoc?.glyph || '</>',
        tone: lDoc?.tone || 'primary',
        attempts: attList,
      };
    });

    let insight = null;
    for (const pl of progressLessons) {
      if (pl.attempts.length >= 2) {
        const latest = pl.attempts[0];
        const prev = pl.attempts[1];
        insight = {
          lesson: pl.title,
          message:
            latest.score >= prev.score
              ? `improved from ${prev.score}/${prev.total} to ${latest.score}/${latest.total}. Keep going!`
              : `latest score ${latest.score}/${latest.total}. Review missed concepts to improve!`,
        };
        break;
      }
    }

    return res.status(200).json({
      success: true,
      data: toProgressDto({
        progress,
        courseId,
        defaultWeek,
        insight,
        progressLessons,
      }),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Mark a lesson as completed (atomic, idempotent, no duplicate XP)
// @route   POST /api/progress/complete-lesson
exports.completeLesson = async (req, res, next) => {
  try {
    const parsedLessonId = Number(req.body.lessonId);
    const courseId = req.body.courseId || 'react-fundamentals';

    const [courseActive, lessonActive] = await Promise.all([
      Course.exists({ courseId, isArchived: { $ne: true } }),
      Lesson.exists({ lessonId: parsedLessonId, courseId, isArchived: { $ne: true } }),
    ]);
    if (!courseActive || !lessonActive) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const totalLessonsInCourse = await Lesson.countDocuments({
      courseId,
      isArchived: { $ne: true },
    });
    const nextLessonId = Math.min(parsedLessonId + 1, Math.max(totalLessonsInCourse, 1));

    const { progress, xpAwarded } = await completeLessonAtomically({
      user: req.user,
      courseId,
      lessonId: parsedLessonId,
      nextLessonId,
    });

    return res.status(200).json({
      success: true,
      message: 'Lesson completed successfully',
      xpAwarded,
      data: {
        userId: progress.userId,
        userEmail: progress.userEmail,
        courseId: progress.courseId,
        completedLessons: progress.completedLessons,
        currentLessonId: progress.currentLessonId,
        totalXp: progress.totalXp,
        streakDays: progress.streakDays,
      },
    });
  } catch (error) {
    return next(error);
  }
};
