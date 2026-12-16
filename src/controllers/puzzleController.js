const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const Puzzle = require('../models/Puzzle');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const { allocateNextId, syncCounterFloor } = require('../models/Counter');
const { resolveNextActiveLessonId } = require('./lessonController');
const { gradePuzzleBatch } = require('../services/gradingService');
const { awardBatchProgressAtomically } = require('../services/progressService');
const {
  parsePagination,
  formatPaginatedResponse,
  toPuzzleDto,
  toAdminPuzzleDto,
} = require('../utils/dtos');

async function isParentHierarchyActive(courseId, lessonId) {
  const [courseActive, lessonActive] = await Promise.all([
    Course.exists({ courseId, isArchived: { $ne: true } }),
    Lesson.exists({ lessonId, courseId, isArchived: { $ne: true } }),
  ]);
  return Boolean(courseActive && lessonActive);
}

// @desc    Get active puzzles for active courses/lessons (DTO strips answers & explanation)
// @route   GET /api/puzzles?courseId=...&lessonId=...&page=1&limit=50
exports.getPuzzles = async (req, res, next) => {
  try {
    const { courseId, lessonId } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const courseFilter = { isArchived: { $ne: true } };
    if (courseId) courseFilter.courseId = courseId;

    const activeCourses = await Course.find(courseFilter).select('courseId');
    const activeCourseIds = activeCourses.map((c) => c.courseId);
    if (activeCourseIds.length === 0) {
      return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
    }

    const lessonFilter = {
      courseId: { $in: activeCourseIds },
      isArchived: { $ne: true },
    };
    if (lessonId !== undefined) {
      lessonFilter.lessonId = Number(lessonId);
    }

    const activeLessons = await Lesson.find(lessonFilter).select('lessonId');
    const activeLessonIds = activeLessons.map((l) => l.lessonId);
    if (activeLessonIds.length === 0) {
      return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
    }

    const filter = {
      courseId: { $in: activeCourseIds },
      lessonId: { $in: activeLessonIds },
      isArchived: { $ne: true },
    };

    const [puzzles, total] = await Promise.all([
      Puzzle.find(filter).sort({ order: 1, puzzleId: 1 }).skip(skip).limit(limit),
      Puzzle.countDocuments(filter),
    ]);
    const data = puzzles.map(toPuzzleDto);

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get puzzles for Admin Studio (includes answers, explanation, and archive state)
// @route   GET /api/puzzles/admin?courseId=...&lessonId=...&includeArchived=true&page=1&limit=50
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
    const puzzle = await Puzzle.findOne({
      puzzleId,
      isArchived: { $ne: true },
    });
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

// @desc    Create new puzzle (verifies parent lesson belongs to courseId; auto-allocates puzzleId)
// @route   POST /api/puzzles
exports.createPuzzle = async (req, res, next) => {
  try {
    const parentLessonExists = await Lesson.exists({
      lessonId: req.body.lessonId,
      courseId: req.body.courseId,
    });
    if (!parentLessonExists) {
      return res.status(404).json({
        success: false,
        message: 'Parent lesson not found in specified course',
      });
    }

    const payload = { ...req.body };
    const explicitIdProvided = payload.puzzleId !== undefined;

    if (explicitIdProvided) {
      const existingPuzzle = await Puzzle.exists({ puzzleId: payload.puzzleId });
      if (existingPuzzle) {
        return res.status(409).json({
          success: false,
          message: 'Resource with this identifier already exists.',
        });
      }
      await syncCounterFloor('puzzleId', payload.puzzleId);
    } else {
      const highestPuzzle = await Puzzle.findOne().sort({ puzzleId: -1 }).select('puzzleId');
      payload.puzzleId = await allocateNextId('puzzleId', highestPuzzle?.puzzleId || 0);
    }

    const puzzle = await Puzzle.create(payload);

    return res.status(201).json({ success: true, data: toAdminPuzzleDto(puzzle) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Update puzzle (puzzleId is immutable)
// @route   PUT /api/puzzles/:puzzleId
exports.updatePuzzle = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const existing = await Puzzle.findOne({ puzzleId });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }

    if (req.body.courseId !== undefined || req.body.lessonId !== undefined) {
      const targetCourseId = req.body.courseId ?? existing.courseId;
      const targetLessonId = req.body.lessonId ?? existing.lessonId;
      const parentLessonExists = await Lesson.exists({
        lessonId: targetLessonId,
        courseId: targetCourseId,
      });
      if (!parentLessonExists) {
        return res.status(404).json({
          success: false,
          message: 'Parent lesson not found in specified course',
        });
      }
    }

    const updated = await Puzzle.findOneAndUpdate(
      { puzzleId },
      { $set: req.body },
      { new: true, runValidators: true }
    );

    return res.status(200).json({ success: true, data: toAdminPuzzleDto(updated) });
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

    if (!puzzle.isArchived) {
      puzzle.isArchived = true;
      puzzle.archivedAt = new Date();
      await puzzle.save();
    }

    return res.status(200).json({ success: true, data: toAdminPuzzleDto(puzzle) });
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

    return res.status(200).json({ success: true, data: toAdminPuzzleDto(puzzle) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Canonical server-side puzzle batch grading with atomic XP deduplication
// @route   POST /api/puzzles/submit
exports.submitPuzzleBatch = async (req, res, next) => {
  try {
    const { userId, email: userEmail } = req.user;
    const { lessonId, courseId, answers } = req.body;
    const parsedLessonId = Number(lessonId);

    const [courseActive, activeLesson] = await Promise.all([
      Course.exists({ courseId, isArchived: { $ne: true } }),
      Lesson.findOne({
        lessonId: parsedLessonId,
        courseId,
        isArchived: { $ne: true },
      }).select('lessonId order'),
    ]);

    if (!courseActive || !activeLesson) {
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
      return res.status(404).json({
        success: false,
        message: 'No active puzzles found for this lesson',
      });
    }

    const graded = gradePuzzleBatch(puzzles, answers);
    const nextLessonId = graded.passed
      ? await resolveNextActiveLessonId(courseId, activeLesson)
      : activeLesson.lessonId;

    const { progress, xpAwarded } = await awardBatchProgressAtomically({
      user: req.user,
      courseId,
      lessonId: parsedLessonId,
      solvedRewards: graded.solvedRewards,
      lessonCompleted: graded.passed,
      nextLessonId,
    });

    const priorCount = await PuzzleAttempt.countDocuments({
      userId,
      courseId,
      lessonId: parsedLessonId,
    });
    const attemptNumber = priorCount + 1;

    const attemptDoc = await PuzzleAttempt.create({
      userId,
      userEmail,
      courseId,
      lessonId: parsedLessonId,
      attempt: attemptNumber,
      score: graded.score,
      total: graded.total,
      passed: graded.passed,
      xpAwarded,
      missedTopics: graded.missedTopics,
      results: graded.results,
    });

    return res.status(201).json({
      success: true,
      data: {
        attemptId: attemptDoc._id,
        attempt: attemptNumber,
        score: graded.score,
        total: graded.total,
        passed: graded.passed,
        xpAwarded,
        missedTopics: graded.missedTopics,
        results: graded.results,
        streakDays: progress.streakDays,
        totalXp: progress.totalXp,
        completedLessons: progress.completedLessons,
      },
    });
  } catch (error) {
    return next(error);
  }
};
