const Puzzle = require('../models/Puzzle');
const Progress = require('../models/Progress');

// @desc    Get all puzzle challenges
// @route   GET /api/puzzles
exports.getPuzzles = async (req, res, next) => {
  try {
    const { courseId } = req.query;
    const filter = courseId ? { courseId } : {};
    const puzzles = await Puzzle.find(filter).sort({ puzzleId: 1 });

    res.status(200).json({
      success: true,
      count: puzzles.length,
      data: puzzles,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single puzzle by ID
// @route   GET /api/puzzles/:puzzleId
exports.getPuzzleById = async (req, res, next) => {
  try {
    const puzzle = await Puzzle.findOne({ puzzleId: Number(req.params.puzzleId) });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }
    res.status(200).json({ success: true, data: puzzle });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify puzzle submission
// @route   POST /api/puzzles/:puzzleId/verify
exports.verifyPuzzle = async (req, res, next) => {
  try {
    const { puzzleId } = req.params;
    const { answer, userEmail = 'kaushalya@devcraft.io' } = req.body;

    const puzzle = await Puzzle.findOne({ puzzleId: Number(puzzleId) });
    if (!puzzle) {
      return res.status(404).json({ success: false, message: 'Puzzle not found' });
    }

    const trimmedAnswer = (answer || '').trim();
    // Validate whether submitted answer matches any accepted format
    const isCorrect = puzzle.answers.some(
      (validAns) => validAns.trim().toLowerCase() === trimmedAnswer.toLowerCase()
    );

    let xpAwarded = 0;
    if (isCorrect) {
      xpAwarded = puzzle.xpReward;
      // Update progress record
      await Progress.findOneAndUpdate(
        { userEmail, courseId: puzzle.courseId },
        {
          $addToSet: { solvedPuzzles: puzzle.puzzleId },
          $inc: { totalXp: xpAwarded },
          $push: {
            submissions: {
              puzzleId: puzzle.puzzleId,
              submittedAnswer: trimmedAnswer,
              isCorrect: true,
              submittedAt: new Date(),
            },
          },
        },
        { upsert: true, new: true }
      );
    } else {
      // Record failed attempt
      await Progress.findOneAndUpdate(
        { userEmail, courseId: puzzle.courseId },
        {
          $push: {
            submissions: {
              puzzleId: puzzle.puzzleId,
              submittedAnswer: trimmedAnswer,
              isCorrect: false,
              submittedAt: new Date(),
            },
          },
        },
        { upsert: true }
      );
    }

    res.status(200).json({
      success: true,
      isCorrect,
      xpAwarded,
      hint: isCorrect ? null : puzzle.hint,
      explanation: isCorrect ? puzzle.explanation : null,
    });
  } catch (error) {
    next(error);
  }
};
