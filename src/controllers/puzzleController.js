const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const Puzzle = require('../models/Puzzle');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const { allocateNextId, markArchiveFeatureActive } = require('../models/Counter');
const { parseIdempotencyKeyHeader } = require('../middleware/validate');
const { gradePuzzleBatch } = require('../services/gradingService');
const { asLean } = require('../utils/queryHelpers');
const { getOrSetCatalogCache, invalidateCatalogCache } = require('../utils/catalogCache');
const {
  getOrCreateProgress,
  finalizePendingAttemptAtomically,
} = require('../services/progressService');
const {
  parsePagination,
  formatPaginatedResponse,
  toPuzzleDto,
  toAdminPuzzleDto,
  toPuzzleMutationDto,
} = require('../utils/dtos');

async function isParentHierarchyActive(courseId, lessonId) {
  const [courseActive, lessonActive] = await Promise.all([
    Course.exists({ courseId, isArchived: { $ne: true }, status: { $ne: 'draft' } }),
    Lesson.exists({ lessonId, courseId, isArchived: { $ne: true }, status: { $ne: 'draft' } }),
  ]);
  return Boolean(courseActive && lessonActive);
}

function formatSubmissionPayload(attemptDoc, progressDoc, extra = {}) {
  return {
    attemptId: attemptDoc._id,
    attempt: attemptDoc.attempt,
    score: attemptDoc.score,
    total: attemptDoc.total,
    passed: attemptDoc.passed,
    xpAwarded: attemptDoc.xpAwarded || 0,
    missedTopics: attemptDoc.missedTopics || [],
    results: attemptDoc.results || [],
    streakDays: progressDoc.streakDays || 0,
    totalXp: progressDoc.totalXp || 0,
    completedLessons: progressDoc.completedLessons || [],
    currentLessonId: progressDoc.currentLessonId || 1,
    ...extra,
  };
}

// @desc    Get active puzzles for active courses/lessons (DTO strips answers & explanation)
// @route   GET /api/puzzles?courseId=...&lessonId=...&page=1&limit=50
exports.getPuzzles = async (req, res, next) => {
  try {
    const { courseId, lessonId } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    if (courseId && lessonId !== undefined) {
      const numericLessonId = Number(lessonId);
      const cacheKey = `puzzles:${courseId}:${numericLessonId}:${page}:${limit}`;
      const payload = await getOrSetCatalogCache(cacheKey, async () => {
        const filter = {
          courseId,
          lessonId: numericLessonId,
          isArchived: { $ne: true },
        };
        const [parentActive, puzzles, total] = await Promise.all([
          isParentHierarchyActive(courseId, numericLessonId),
          asLean(Puzzle.find(filter).sort({ order: 1, puzzleId: 1 }).skip(skip).limit(limit)),
          Puzzle.countDocuments(filter),
        ]);
        if (!parentActive) {
          return formatPaginatedResponse([], page, limit, 0);
        }
        return formatPaginatedResponse(puzzles.map(toPuzzleDto), page, limit, total);
      });
      return res.status(200).json(payload);
    }

    const courseFilter = { isArchived: { $ne: true }, status: { $ne: 'draft' } };
    if (courseId) courseFilter.courseId = courseId;

    const activeCourses = await asLean(Course.find(courseFilter).select('courseId'));
    const activeCourseIds = activeCourses.map((c) => c.courseId);
    if (activeCourseIds.length === 0) {
      return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
    }

    const lessonFilter = {
      courseId: { $in: activeCourseIds },
      isArchived: { $ne: true },
      status: { $ne: 'draft' },
    };
    if (lessonId !== undefined) {
      lessonFilter.lessonId = Number(lessonId);
    }

    const activeLessons = await asLean(Lesson.find(lessonFilter).select('courseId lessonId'));
    if (activeLessons.length === 0) {
      return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
    }

    // Match exact (courseId, lessonId) parent pairs rather than independent $in sets
    const filter = {
      isArchived: { $ne: true },
      $or: activeLessons.map((l) => ({
        courseId: l.courseId,
        lessonId: l.lessonId,
      })),
    };

    const [puzzles, total] = await Promise.all([
      asLean(Puzzle.find(filter).sort({ order: 1, puzzleId: 1 }).skip(skip).limit(limit)),
      Puzzle.countDocuments(filter),
    ]);
    const data = puzzles.map(toPuzzleDto);

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get puzzles for Admin Studio (includes answers, explanation, and archive state)
// @route   GET /api/puzzles/admin?courseId=...&lessonId=...&includeArchived=false&page=1&limit=50
exports.getAdminPuzzles = async (req, res, next) => {
  try {
    const { courseId, lessonId, includeArchived } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const filter = includeArchived ? {} : { isArchived: { $ne: true } };
    if (courseId) filter.courseId = courseId;
    if (lessonId !== undefined) filter.lessonId = Number(lessonId);

    const [puzzles, total] = await Promise.all([
      Puzzle.find(filter)
        .sort({ courseId: 1, lessonId: 1, order: 1, puzzleId: 1 })
        .skip(skip)
        .limit(limit),
      Puzzle.countDocuments(filter),
    ]);
    const data = puzzles.map(toAdminPuzzleDto);

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single active puzzle by ID (DTO strips answers & explanation)
// @route   GET /api/puzzles/:puzzleId
exports.getPuzzleById = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const puzzle = await asLean(
      Puzzle.findOne({
        puzzleId,
        isArchived: { $ne: true },
      })
    );
    if (!puzzle || !(await isParentHierarchyActive(puzzle.courseId, puzzle.lessonId))) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    return res.status(200).json({ success: true, data: toPuzzleDto(puzzle) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single puzzle for Admin Studio (includes answers, explanation, archive state)
// @route   GET /api/puzzles/:puzzleId/admin
exports.getAdminPuzzleById = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const puzzle = await Puzzle.findOne({ puzzleId });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    return res.status(200).json({ success: true, data: toAdminPuzzleDto(puzzle) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Create new puzzle (server-side Counter ID allocation; secrets gated on puzzle:read:admin)
// @route   POST /api/puzzles
exports.createPuzzle = async (req, res, next) => {
  try {
    const [parentCourse, parentLesson] = await Promise.all([
      Course.findOne({ courseId: req.body.courseId }).select('courseId isArchived'),
      Lesson.findOne({
        lessonId: req.body.lessonId,
        courseId: req.body.courseId,
      }).select('lessonId isArchived'),
    ]);
    if (!parentCourse || !parentLesson) {
      return res.status(404).json({
        success: false,
        message: 'Parent lesson not found in specified course',
      });
    }
    if (parentCourse.isArchived || parentLesson.isArchived) {
      return res.status(409).json({
        success: false,
        message:
          'Cannot create a puzzle under an archived course or lesson. Restore the parent content first.',
      });
    }

    const payload = { ...req.body };
    delete payload.puzzleId;

    const highestPuzzle = await Puzzle.findOne().sort({ puzzleId: -1 }).select('puzzleId');
    payload.puzzleId = await allocateNextId('puzzleId', highestPuzzle?.puzzleId || 0);

    const puzzle = await Puzzle.create(payload);
    invalidateCatalogCache();

    return res.status(201).json({
      success: true,
      data: toPuzzleMutationDto(puzzle, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Update puzzle (puzzleId, courseId, and lessonId are immutable)
// @route   PUT /api/puzzles/:puzzleId
exports.updatePuzzle = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const payload = { ...req.body };
    delete payload.puzzleId;
    delete payload.courseId;
    delete payload.lessonId;

    const updated = await Puzzle.findOneAndUpdate(
      { puzzleId },
      { $set: payload },
      { new: true, runValidators: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      data: toPuzzleMutationDto(updated, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Soft-archive a puzzle (preserves historical attempts and earned XP)
// @route   PATCH /api/puzzles/:puzzleId/archive
exports.archivePuzzle = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const puzzle = await Puzzle.findOne({ puzzleId });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }

    await markArchiveFeatureActive();

    if (!puzzle.isArchived) {
      puzzle.isArchived = true;
      puzzle.archivedAt = new Date();
      await puzzle.save();
    }
    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      data: toPuzzleMutationDto(puzzle, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Restore a soft-archived puzzle
// @route   PATCH /api/puzzles/:puzzleId/restore
exports.restorePuzzle = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const puzzle = await Puzzle.findOne({ puzzleId });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }

    if (puzzle.isArchived) {
      puzzle.isArchived = false;
      puzzle.archivedAt = null;
      await puzzle.save();
    }
    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      data: toPuzzleMutationDto(puzzle, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Canonical server-side puzzle batch grading with two-phase idempotent attempt/XP recovery
// @route   POST /api/puzzles/submit
exports.submitPuzzleBatch = async (req, res, next) => {
  try {
    const { userId, email: userEmail } = req.user;
    const { lessonId, courseId, answers } = req.body;
    const parsedLessonId = Number(lessonId);

    const parsedHeader = parseIdempotencyKeyHeader(req.headers['x-idempotency-key']);
    if (!parsedHeader.valid) {
      return res.status(400).json({
        success: false,
        message: parsedHeader.message,
      });
    }
    const submissionKey = parsedHeader.key;

    // 1. Idempotent replay / recovery by explicit X-Idempotency-Key (works even if curriculum was archived after acceptance)
    if (submissionKey) {
      const existingByKey = await PuzzleAttempt.findOne({ userId, submissionKey });
      if (existingByKey) {
        if (existingByKey.courseId !== courseId || existingByKey.lessonId !== parsedLessonId) {
          return res.status(409).json({
            success: false,
            message: 'X-Idempotency-Key was already used for a different lesson submission.',
          });
        }
        const { attemptDoc, progress } = await finalizePendingAttemptAtomically(
          req.user,
          existingByKey
        );
        return res.status(200).json({
          success: true,
          replayed: true,
          data: formatSubmissionPayload(attemptDoc, progress),
        });
      }
    }

    // 2. Recover any interrupted pending attempt for this (userId, courseId, lessonId) before archive rejection
    const orphanedPending = await PuzzleAttempt.findOne({
      userId,
      courseId,
      lessonId: parsedLessonId,
      status: 'pending',
    }).sort({ createdAt: 1 });

    const hierarchyActive = await isParentHierarchyActive(courseId, parsedLessonId);

    let recoveredAttempt = null;
    if (orphanedPending) {
      recoveredAttempt = await finalizePendingAttemptAtomically(req.user, orphanedPending);
      const matchesRequestedKey =
        !submissionKey ||
        !orphanedPending.submissionKey ||
        orphanedPending.submissionKey === submissionKey;
      if (!hierarchyActive && matchesRequestedKey) {
        return res.status(200).json({
          success: true,
          recovered: true,
          data: formatSubmissionPayload(recoveredAttempt.attemptDoc, recoveredAttempt.progress),
        });
      }
    }

    if (!hierarchyActive) {
      return res.status(404).json({
        success: false,
        message: 'No active puzzles found for this lesson',
      });
    }

    const puzzles = await Puzzle.find({
      courseId,
      lessonId: parsedLessonId,
      isArchived: { $ne: true },
    }).sort({
      order: 1,
      puzzleId: 1,
    });
    if (puzzles.length === 0) {
      if (recoveredAttempt) {
        return res.status(200).json({
          success: true,
          recovered: true,
          data: formatSubmissionPayload(recoveredAttempt.attemptDoc, recoveredAttempt.progress),
        });
      }
      return res.status(404).json({
        success: false,
        message: 'No active puzzles found for this lesson',
      });
    }

    const graded = gradePuzzleBatch(puzzles, answers);
    await getOrCreateProgress(req.user, courseId);

    const priorCount = await PuzzleAttempt.countDocuments({
      userId,
      courseId,
      lessonId: parsedLessonId,
    });
    const attemptCounterKey = `attempt:${userId}:${courseId}:${parsedLessonId}`;
    const attemptNumber = await allocateNextId(attemptCounterKey, priorCount);

    let pendingAttempt;
    try {
      pendingAttempt = await PuzzleAttempt.create({
        userId,
        userEmail,
        courseId,
        lessonId: parsedLessonId,
        attempt: attemptNumber,
        score: graded.score,
        total: graded.total,
        passed: graded.passed,
        xpAwarded: 0,
        status: 'pending',
        ...(submissionKey ? { submissionKey } : {}),
        pendingGrant: {
          solvedRewards: graded.solvedRewards,
        },
        missedTopics: graded.missedTopics,
        results: graded.results,
      });
    } catch (err) {
      if (err && err.code === 11000 && submissionKey) {
        const winner = await PuzzleAttempt.findOne({ userId, submissionKey });
        if (winner) {
          if (winner.courseId !== courseId || winner.lessonId !== parsedLessonId) {
            return res.status(409).json({
              success: false,
              message: 'X-Idempotency-Key was already used for a different lesson submission.',
            });
          }
          const { attemptDoc, progress } = await finalizePendingAttemptAtomically(req.user, winner);
          return res.status(200).json({
            success: true,
            replayed: true,
            data: formatSubmissionPayload(attemptDoc, progress),
          });
        }
      }
      throw err;
    }

    const { attemptDoc, progress } = await finalizePendingAttemptAtomically(
      req.user,
      pendingAttempt
    );

    return res.status(201).json({
      success: true,
      data: formatSubmissionPayload(attemptDoc, progress),
    });
  } catch (error) {
    return next(error);
  }
};
