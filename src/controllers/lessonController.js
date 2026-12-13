const Lesson = require('../models/Lesson');
const { isAnswerMatch } = require('../services/gradingService');
const { toLessonDto } = require('../utils/dtos');

// @desc    Get all lessons for a course (optionally filtered by level, paginated)
// @route   GET /api/lessons?courseId=react-fundamentals&level=Beginner&page=1&limit=50
exports.getLessons = async (req, res, next) => {
  try {
    const { courseId, level } = req.query;
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const filter = {};
    if (courseId) filter.courseId = courseId;
    if (level) filter.level = level;

    const [lessons, total] = await Promise.all([
      Lesson.find(filter).sort({ order: 1 }).skip(skip).limit(limit),
      Lesson.countDocuments(filter),
    ]);
    const data = lessons.map((doc) => toLessonDto(doc, undefined));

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

// @desc    Get single lesson by numeric lessonId (answers stripped via DTO)
// @route   GET /api/lessons/:lessonId
exports.getLessonById = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lessonDoc = await Lesson.findOne({ lessonId });
    if (!lessonDoc) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const nextDoc = await Lesson.findOne({
      courseId: lessonDoc.courseId,
      order: { $gt: lessonDoc.order },
    })
      .sort({ order: 1 })
      .select('lessonId title minutes order');

    return res.status(200).json({
      success: true,
      data: toLessonDto(lessonDoc, nextDoc || null),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Verify an in-video checkpoint popup answer on backend
// @route   POST /api/lessons/:lessonId/checkpoint/verify
exports.verifyCheckpoint = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const { sec, answer } = req.body;

    const lesson = await Lesson.findOne({ lessonId });
    if (!lesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const checkpoints = lesson.video?.checkpoints || [];
    const target = checkpoints.find((cp) => cp.sec === Number(sec));
    if (!target) {
      return res.status(404).json({ success: false, message: 'Checkpoint question not found' });
    }

    const isCorrect = isAnswerMatch(target.answers, answer);
    return res.status(200).json({
      success: true,
      isCorrect,
      explanation: isCorrect ? target.explanation || '' : '',
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Create new lesson
// @route   POST /api/lessons
exports.createLesson = async (req, res, next) => {
  try {
    const lesson = await Lesson.create(req.body);
    return res.status(201).json({ success: true, data: toLessonDto(lesson, undefined) });
  } catch (error) {
    return next(error);
  }
};
