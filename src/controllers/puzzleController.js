const Puzzle = require('../models/Puzzle');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const Lesson = require('../models/Lesson');
const { isAnswerMatch } = require('../utils/grading');
const { getOrCreateProgress, applyDailyActivity } = require('../utils/progressHelper');

// @desc    Get puzzles for a course or lesson (answers & explanations omitted before submission)
// @route   GET /api/puzzles?courseId=...&lessonId=...
exports.getPuzzles = async (req, res, next) => {
  try {
    const { courseId, lessonId } = req.query;
    const filter = {};
    if (courseId) filter.courseId = courseId;

    if (lessonId !== undefined) {
      const parsedLessonId = Number(lessonId);
      if (!Number.isInteger(parsedLessonId) || parsedLessonId < 1) {
        return res.status(400).json({ success: false, message: 'Invalid lessonId query parameter' });
      }
      filter.lessonId = parsedLessonId;
    }

    const puzzles = await Puzzle.find(filter)
      .sort({ order: 1, puzzleId: 1 })
      .select('-answers -explanation');

    return res.status(200).json({
      success: true,
      count: puzzles.length,
      data: puzzles,
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single puzzle by ID (answers & explanation omitted)
// @route   GET /api/puzzles/:puzzleId
exports.getPuzzleById = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    if (!Number.isInteger(puzzleId) || puzzleId < 1) {
      return res.status(400).json({ success: false, message: 'Invalid puzzle ID' });
    }

    const puzzle = await Puzzle.findOne({ puzzleId }).select('-answers -explanation');
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    return res.status(200).json({ success: true, data: puzzle });
  } catch (error) {
    return next(error);
  }
};

// @desc    Grade full lesson puzzle batch on backend, record PuzzleAttempt, prevent duplicate XP
// @route   POST /api/puzzles/submit
exports.submitPuzzleBatch = async (req, res, next) => {
  try {
    const userEmail = req.user.email;
    const { lessonId, courseId = 'react-fundamentals', answers } = req.body || {};

    const parsedLessonId = Number(lessonId);
    if (!Number.isInteger(parsedLessonId) || parsedLessonId < 1) {
      return res.status(400).json({ success: false, message: 'Valid lessonId is required' });
    }

    if (!answers || typeof answers !== 'object' || Object.keys(answers).length === 0) {
      return res.status(400).json({ success: false, message: 'Submission answers cannot be empty' });
    }

    const hasAnyValue = Object.values(answers).some(
      (val) => typeof val === 'string' && val.trim().length > 0
    );
    if (!hasAnyValue) {
      return res.status(400).json({ success: false, message: 'Provide at least one non-empty answer' });
    }

    const puzzles = await Puzzle.find({ courseId, lessonId: parsedLessonId }).sort({ order: 1, puzzleId: 1 });
    if (puzzles.length === 0) {
      return res.status(404).json({ success: false, message: 'No puzzles found for this lesson' });
    }

    const progress = await getOrCreateProgress(userEmail, courseId);
    const solvedSet = new Set(progress.solvedPuzzles || []);
    let xpAwarded = 0;

    const results = puzzles.map((q) => {
      const submitted = answers[q.puzzleId] ?? answers[String(q.puzzleId)] ?? '';
      const userAnswer = typeof submitted === 'string' ? submitted : '';
      const isCorrect = isAnswerMatch(q.answers, userAnswer);

      if (isCorrect && !solvedSet.has(q.puzzleId)) {
        xpAwarded += q.xpReward || 25;
        solvedSet.add(q.puzzleId);
      }

      return {
        puzzleId: q.puzzleId,
        topic: q.topic,
        userAnswer,
        correctAnswer: q.answers[0] || '',
        explanation: q.explanation || '',
        isCorrect,
      };
    });

    const score = results.filter((r) => r.isCorrect).length;
    const total = puzzles.length;
    const passed = score === total;
    const missedTopics = results.filter((r) => !r.isCorrect).map((r) => r.topic);

    const priorCount = await PuzzleAttempt.countDocuments({
      userEmail,
      courseId,
      lessonId: parsedLessonId,
    });
    const attemptNumber = priorCount + 1;

    // Award lesson completion XP only the first time a lesson is completed
    const completedSet = new Set(progress.completedLessons || []);
    if (passed && !completedSet.has(parsedLessonId)) {
      completedSet.add(parsedLessonId);
      xpAwarded += 50;

      const totalLessonsInCourse = await Lesson.countDocuments({ courseId });
      if (parsedLessonId >= progress.currentLessonId) {
        progress.currentLessonId = Math.min(parsedLessonId + 1, Math.max(totalLessonsInCourse, 1));
      }
    }

    progress.solvedPuzzles = Array.from(solvedSet);
    progress.completedLessons = Array.from(completedSet);
    progress.totalXp = (progress.totalXp || 0) + xpAwarded;
    applyDailyActivity(progress);
    await progress.save();

    const attemptDoc = await PuzzleAttempt.create({
      userEmail,
      courseId,
      lessonId: parsedLessonId,
      attempt: attemptNumber,
      score,
      total,
      passed,
      xpAwarded,
      missedTopics,
      results,
    });

    return res.status(201).json({
      success: true,
      data: {
        attemptId: attemptDoc._id,
        attempt: attemptNumber,
        score,
        total,
        passed,
        xpAwarded,
        missedTopics,
        results,
        streakDays: progress.streakDays,
        totalXp: progress.totalXp,
        completedLessons: progress.completedLessons,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Verify single puzzle submission (prevents duplicate XP)
// @route   POST /api/puzzles/:puzzleId/verify
exports.verifyPuzzle = async (req, res, next) => {
  try {
    const puzzleId = Number(req.params.puzzleId);
    if (!Number.isInteger(puzzleId) || puzzleId < 1) {
      return res.status(400).json({ success: false, message: 'Invalid puzzle ID' });
    }

    const { answer } = req.body || {};
    if (typeof answer !== 'string' || !answer.trim()) {
      return res.status(400).json({ success: false, message: 'Answer cannot be empty' });
    }

    const puzzle = await Puzzle.findOne({ puzzleId });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }

    const userEmail = req.user.email;
    const isCorrect = isAnswerMatch(puzzle.answers, answer);

    const progress = await getOrCreateProgress(userEmail, puzzle.courseId);
    const alreadySolved = (progress.solvedPuzzles || []).includes(puzzle.puzzleId);

    let xpAwarded = 0;
    if (isCorrect && !alreadySolved) {
      xpAwarded = puzzle.xpReward || 25;
      progress.solvedPuzzles.push(puzzle.puzzleId);
      progress.totalXp = (progress.totalXp || 0) + xpAwarded;
      applyDailyActivity(progress);
      await progress.save();
    }

    return res.status(200).json({
      success: true,
      isCorrect,
      xpAwarded,
      alreadySolved,
      hint: isCorrect ? null : puzzle.hint,
      explanation: isCorrect ? puzzle.explanation : null,
    });
  } catch (error) {
    return next(error);
  }
};
