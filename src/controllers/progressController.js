const Lesson = require('../models/Lesson');
const Course = require('../models/Course');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const { getOrCreateProgress, applyDailyActivity, defaultWeek } = require('../utils/progressHelper');

function formatAttemptDate(dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// @desc    Get authenticated user progress, attempt history, and stats
// @route   GET /api/progress?courseId=react-fundamentals
exports.getUserProgress = async (req, res, next) => {
  try {
    const authEmail = req.user.email;
    const requestedEmail = req.query.userEmail ? String(req.query.userEmail).trim().toLowerCase() : null;

    if (requestedEmail && requestedEmail !== authEmail) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot access another learner progress',
      });
    }

    const courseId = req.query.courseId || 'react-fundamentals';
    const progress = await getOrCreateProgress(authEmail, courseId);

    const [courseDoc, lessonDocs, attempts] = await Promise.all([
      Course.findOne({ courseId }),
      Lesson.find({ courseId }).sort({ order: 1 }),
      PuzzleAttempt.find({ userEmail: authEmail, courseId }).sort({ createdAt: -1 }),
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

    // Dynamic insight from latest multi-attempt lesson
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
      data: {
        userEmail: authEmail,
        courseId,
        completedLessons: progress.completedLessons || [],
        currentLessonId: progress.currentLessonId || 1,
        totalXp: progress.totalXp || 0,
        solvedPuzzles: progress.solvedPuzzles || [],
        stats: {
          lessonsCompleted: (progress.completedLessons || []).length,
          streakDays: progress.streakDays || 0,
          week: progress.weeklyActivity?.length === 7 ? progress.weeklyActivity : defaultWeek(),
        },
        insight,
        lessons: progressLessons,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Mark a lesson as completed (idempotent, no duplicate XP)
// @route   POST /api/progress/complete-lesson
exports.completeLesson = async (req, res, next) => {
  try {
    const authEmail = req.user.email;
    const { lessonId, courseId = 'react-fundamentals' } = req.body || {};
    const parsedLessonId = Number(lessonId);

    if (!Number.isInteger(parsedLessonId) || parsedLessonId < 1) {
      return res.status(400).json({ success: false, message: 'Valid lessonId is required' });
    }

    const lessonExists = await Lesson.exists({ lessonId: parsedLessonId, courseId });
    if (!lessonExists) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const progress = await getOrCreateProgress(authEmail, courseId);
    const completedSet = new Set(progress.completedLessons || []);
    let xpAwarded = 0;

    if (!completedSet.has(parsedLessonId)) {
      completedSet.add(parsedLessonId);
      xpAwarded = 50;
      progress.totalXp = (progress.totalXp || 0) + xpAwarded;
    }

    progress.completedLessons = Array.from(completedSet);
    if (parsedLessonId >= (progress.currentLessonId || 1)) {
      progress.currentLessonId = parsedLessonId + 1;
    }
    applyDailyActivity(progress);
    await progress.save();

    return res.status(200).json({
      success: true,
      message: 'Lesson completed successfully',
      xpAwarded,
      data: progress,
    });
  } catch (error) {
    return next(error);
  }
};
