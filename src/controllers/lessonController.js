const Lesson = require('../models/Lesson');

// @desc    Get all lessons for a course
// @route   GET /api/lessons?courseId=react-fundamentals
exports.getLessons = async (req, res, next) => {
  try {
    const { courseId } = req.query;
    const filter = courseId ? { courseId } : {};
    const lessons = await Lesson.find(filter).sort({ order: 1 });

    res.status(200).json({
      success: true,
      count: lessons.length,
      data: lessons,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single lesson by lessonId
// @route   GET /api/lessons/:lessonId
exports.getLessonById = async (req, res, next) => {
  try {
    const lesson = await Lesson.findOne({ lessonId: Number(req.params.lessonId) });
    if (!lesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }
    res.status(200).json({ success: true, data: lesson });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new lesson
// @route   POST /api/lessons
exports.createLesson = async (req, res, next) => {
  try {
    const lesson = await Lesson.create(req.body);
    res.status(201).json({ success: true, data: lesson });
  } catch (error) {
    next(error);
  }
};
