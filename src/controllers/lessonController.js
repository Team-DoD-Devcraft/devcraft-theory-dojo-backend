const Lesson = require('../models/Lesson');
const { isAnswerMatch } = require('../utils/grading');

function sanitizeLesson(lessonDoc) {
  const lesson = typeof lessonDoc.toObject === 'function' ? lessonDoc.toObject() : { ...lessonDoc };
  if (lesson.video && Array.isArray(lesson.video.checkpoints)) {
    lesson.video.checkpoints = lesson.video.checkpoints.map((cp) => ({
      sec: cp.sec,
      prompt: cp.prompt,
      label: cp.label,
      code: cp.code,
    }));
  }
  return lesson;
}

// @desc    Get all lessons for a course (optionally filtered by level)
// @route   GET /api/lessons?courseId=react-fundamentals&level=Beginner
exports.getLessons = async (req, res, next) => {
  try {
    const { courseId, level } = req.query;
    const filter = {};
    if (courseId) filter.courseId = courseId;
    if (level && ['Beginner', 'Intermediate', 'Advanced'].includes(level)) {
      filter.level = level;
    }

    const lessons = await Lesson.find(filter).sort({ order: 1 });
    const sanitized = lessons.map(sanitizeLesson);

    res.status(200).json({
      success: true,
      count: sanitized.length,
      data: sanitized,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single lesson by numeric lessonId (answers stripped from checkpoints)
// @route   GET /api/lessons/:lessonId
exports.getLessonById = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    if (!Number.isInteger(lessonId) || lessonId < 1) {
      return res.status(400).json({ success: false, message: 'Invalid lesson ID' });
    }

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

    const data = sanitizeLesson(lessonDoc);
    data.nextLesson = nextDoc
      ? {
          lessonId: nextDoc.lessonId,
          title: nextDoc.title,
          minutes: nextDoc.minutes,
          order: nextDoc.order,
        }
      : null;

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

// @desc    Verify an in-video checkpoint popup answer on backend
// @route   POST /api/lessons/:lessonId/checkpoint/verify
exports.verifyCheckpoint = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    if (!Number.isInteger(lessonId) || lessonId < 1) {
      return res.status(400).json({ success: false, message: 'Invalid lesson ID' });
    }

    const { sec, answer } = req.body || {};
    const checkpointSec = Number(sec);
    if (!Number.isFinite(checkpointSec)) {
      return res.status(400).json({ success: false, message: 'Checkpoint timestamp (sec) is required' });
    }
    if (typeof answer !== 'string' || !answer.trim()) {
      return res.status(400).json({ success: false, message: 'Answer cannot be empty' });
    }

    const lesson = await Lesson.findOne({ lessonId });
    if (!lesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const checkpoints = lesson.video?.checkpoints || [];
    const target = checkpoints.find((cp) => cp.sec === checkpointSec);
    if (!target) {
      return res.status(404).json({ success: false, message: 'Checkpoint question not found' });
    }

    const isCorrect = isAnswerMatch(target.answers, answer);
    return res.status(200).json({
      success: true,
      isCorrect,
      explanation: target.explanation || '',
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
    res.status(201).json({ success: true, data: sanitizeLesson(lesson) });
  } catch (error) {
    next(error);
  }
};
