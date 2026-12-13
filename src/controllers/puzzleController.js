const Puzzle = require('../models/Puzzle');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const Lesson = require('../models/Lesson');
const { gradePuzzleBatch } = require('../services/gradingService');
const { awardBatchProgressAtomically } = require('../services/progressService');
const { toPuzzleDto } = require('../utils/dtos');

// @desc    Get puzzles for a course or lesson (DTO strips answers & explanation, paginated)
// @route   GET /api/puzzles?courseId=...&lessonId=...&page=1&limit=50
exports.getPuzzles = async (req, res, next) => {
  try {
    const { courseId, lessonId } = req.query;
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const filter = {};
    if (courseId) filter.courseId = courseId;
    if (lessonId !== undefined) filter.lessonId = Number(lessonId);

    const [puzzles, total] = await Promise.all([
      Puzzle.find(filter).sort({ order: 1, puzzleId: 1 }).skip(skip).limit(limit),
      Puzzle.countDocuments(filter),
    ]);
    const data = puzzles.map(toPuzzleDto);

    return res.status(200).json({
      success: true,
      count: data.length,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      data,
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single puzzle by ID (DTO strips answers & explanation)
// @route   GET /api/puzzles/:puzzleId
exports.getPuzzleById = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    const puzzle = await Puzzle.findOne({ puzzleId });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    return res.status(200).json({ success: true, data: toPuzzleDto(puzzle) });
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

    const puzzles = await Puzzle.find({ courseId, lessonId: parsedLessonId }).sort({
      order: 1,
      puzzleId: 1,
    });
    if (puzzles.length === 0) {
      return res.status(404).json({ success: false, message: 'No puzzles found for this lesson' });
    }

    const graded = gradePuzzleBatch(puzzles, answers);
    const totalLessonsInCourse = graded.passed ? await Lesson.countDocuments({ courseId }) : 1;
    const nextLessonId = Math.min(parsedLessonId + 1, Math.max(totalLessonsInCourse, 1));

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
