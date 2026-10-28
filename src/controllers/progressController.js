const Progress = require('../models/Progress');

// @desc    Get user progress for course
// @route   GET /api/progress?userEmail=...&courseId=...
exports.getUserProgress = async (req, res, next) => {
  try {
    const userEmail = (req.query.userEmail || 'kaushalya@devcraft.io').toLowerCase();
    const courseId = req.query.courseId || 'react-fundamentals';

    let progress = await Progress.findOne({ userEmail, courseId });
    if (!progress) {
      // Create initial progress if it doesn't exist
      progress = await Progress.create({
        userEmail,
        courseId,
        completedLessons: [1, 2, 3],
        currentLessonId: 4,
        streakDays: 5,
        totalXp: 180,
        solvedPuzzles: [1, 2, 3],
      });
    }

    res.status(200).json({
      success: true,
      data: progress,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark a lesson as completed
// @route   POST /api/progress/complete-lesson
exports.completeLesson = async (req, res, next) => {
  try {
    const { lessonId, userEmail = 'kaushalya@devcraft.io', courseId = 'react-fundamentals' } = req.body;

    const progress = await Progress.findOneAndUpdate(
      { userEmail: userEmail.toLowerCase(), courseId },
      {
        $addToSet: { completedLessons: Number(lessonId) },
        $set: { currentLessonId: Number(lessonId) + 1 },
        $inc: { totalXp: 50 },
      },
      { upsert: true, new: true }
    );

    res.status(200).json({
      success: true,
      message: 'Lesson completed successfully',
      data: progress,
    });
  } catch (error) {
    next(error);
  }
};
