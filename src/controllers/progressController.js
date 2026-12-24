const Lesson = require('../models/Lesson');
const Course = require('../models/Course');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const { getDefaultCourseId } = require('../config/env');
const { getOrSetCatalogCache } = require('../utils/catalogCache');
const { asLean, formatAttemptDate } = require('../utils/queryHelpers');
const {
  getOrCreateProgress,
  reconcileCurrentLessonByCurriculumOrder,
  completeLessonAtomically,
  recoverPendingAttemptsForUser,
  defaultWeek,
} = require('../services/progressService');
const { toProgressDto, toAttemptReviewDto } = require('../utils/dtos');

// @desc    Get authenticated user progress, unified lesson/attempt history, and stats
// @route   GET /api/progress?courseId=...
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

    const courseId = req.query.courseId || getDefaultCourseId();

    const [recovered, baseProgress, courseDoc, lessonDocs, initialAttempts] = await Promise.all([
      recoverPendingAttemptsForUser(req.user, courseId),
      getOrCreateProgress(req.user, courseId),
      getOrSetCatalogCache(`progress-meta:course:${courseId}`, () =>
        asLean(Course.findOne({ courseId }).select('courseId title isArchived status'))
      ),
      getOrSetCatalogCache(`progress-meta:lessons:${courseId}`, () =>
        asLean(
          Lesson.find({ courseId })
            .sort({ order: 1, lessonId: 1 })
            .select(
              'lessonId title glyph tone order isArchived status moduleId moduleTitle moduleOrder'
            )
        )
      ),
      asLean(
        PuzzleAttempt.find({
          userId: authUserId,
          courseId,
          status: { $ne: 'pending' },
        })
          .sort({ createdAt: -1 })
          .select('_id attempt score total passed xpAwarded missedTopics lessonId createdAt')
      ),
    ]);

    let workingProgress = baseProgress;
    let attempts = initialAttempts;
    if (Array.isArray(recovered) && recovered.length > 0) {
      const latestRecovery = recovered[recovered.length - 1];
      if (latestRecovery?.progress) {
        workingProgress = latestRecovery.progress;
      }
      attempts = await asLean(
        PuzzleAttempt.find({
          userId: authUserId,
          courseId,
          status: { $ne: 'pending' },
        })
          .sort({ createdAt: -1 })
          .select('_id attempt score total passed xpAwarded missedTopics lessonId createdAt')
      );
    }

    const reconciledProgress =
      (await reconcileCurrentLessonByCurriculumOrder(authUserId, courseId, {
        preloadedProgress: workingProgress,
        preloadedLessons: lessonDocs,
      })) || workingProgress;

    const lessonMap = new Map(lessonDocs.map((l) => [l.lessonId, l]));
    const completedSet = new Set(reconciledProgress.completedLessons || []);
    const attemptsByLesson = new Map();

    for (const att of attempts) {
      if (!attemptsByLesson.has(att.lessonId)) {
        attemptsByLesson.set(att.lessonId, []);
      }
      attemptsByLesson.get(att.lessonId).push({
        attemptId: att._id ? String(att._id) : undefined,
        attempt: att.attempt,
        date: formatAttemptDate(att.createdAt),
        score: att.score,
        total: att.total,
        passed: Boolean(att.passed),
        xpAwarded: att.xpAwarded || 0,
        missedTopics: Array.isArray(att.missedTopics) ? att.missedTopics : [],
      });
    }

    const seenLessonIds = new Set();
    const progressLessons = [];

    const buildHistoryEntry = (lId, attList) => {
      const lDoc = lessonMap.get(lId);
      const isLessonCompleted = completedSet.has(lId);
      const hasAttempts = attList.length > 0;
      const completionSource =
        isLessonCompleted && hasAttempts ? 'both' : isLessonCompleted ? 'lesson' : 'puzzle';

      return {
        id: String(lId),
        title: lDoc?.title || `Lesson ${lId}`,
        course: courseDoc?.title || 'Course',
        glyph: lDoc?.glyph || '</>',
        tone: lDoc?.tone || 'primary',
        completed: isLessonCompleted,
        completionSource,
        archived: Boolean(courseDoc?.isArchived || lDoc?.isArchived || !lDoc),
        attempts: attList,
      };
    };

    // Preserve most-recent attempt order first, then include completed lessons that have 0 puzzle attempts
    for (const [lId, attList] of attemptsByLesson.entries()) {
      seenLessonIds.add(lId);
      progressLessons.push(buildHistoryEntry(lId, attList));
    }

    for (const lDoc of lessonDocs) {
      if (completedSet.has(lDoc.lessonId) && !seenLessonIds.has(lDoc.lessonId)) {
        seenLessonIds.add(lDoc.lessonId);
        progressLessons.push(buildHistoryEntry(lDoc.lessonId, []));
      }
    }

    for (const completedId of completedSet) {
      if (!seenLessonIds.has(completedId)) {
        seenLessonIds.add(completedId);
        progressLessons.push(buildHistoryEntry(completedId, []));
      }
    }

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
        progress: reconciledProgress,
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

// @desc    Get owner-checked historical answer review for one completed puzzle attempt
// @route   GET /api/progress/attempts/:attemptId
exports.getAttemptReview = async (req, res, next) => {
  try {
    const attemptDoc = await asLean(PuzzleAttempt.findOne({ _id: req.params.attemptId }));
    if (!attemptDoc || attemptDoc.status === 'pending') {
      return res.status(404).json({ success: false, message: 'Attempt not found' });
    }

    if (attemptDoc.userId !== req.user.userId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot access another learner attempt',
      });
    }

    const [courseDoc, lessonDoc] = await Promise.all([
      getOrSetCatalogCache(`attempt-meta:course:${attemptDoc.courseId}`, () =>
        asLean(
          Course.findOne({ courseId: attemptDoc.courseId }).select('courseId title isArchived')
        )
      ),
      getOrSetCatalogCache(
        `attempt-meta:lesson:${attemptDoc.courseId}:${attemptDoc.lessonId}`,
        () =>
          asLean(
            Lesson.findOne({
              courseId: attemptDoc.courseId,
              lessonId: attemptDoc.lessonId,
            }).select('lessonId title isArchived')
          )
      ),
    ]);

    return res.status(200).json({
      success: true,
      data: toAttemptReviewDto(attemptDoc, courseDoc, lessonDoc),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Mark a lesson as completed (atomic, idempotent, curriculum-order progression)
// @route   POST /api/progress/complete-lesson
exports.completeLesson = async (req, res, next) => {
  try {
    const parsedLessonId = Number(req.body.lessonId);
    const courseId = req.body.courseId || getDefaultCourseId();

    const [courseActive, lessonActive] = await Promise.all([
      Course.exists({ courseId, isArchived: { $ne: true }, status: { $ne: 'draft' } }),
      Lesson.exists({
        lessonId: parsedLessonId,
        courseId,
        isArchived: { $ne: true },
        status: { $ne: 'draft' },
      }),
    ]);
    if (!courseActive || !lessonActive) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const { progress, xpAwarded } = await completeLessonAtomically({
      user: req.user,
      courseId,
      lessonId: parsedLessonId,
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
