const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const Puzzle = require('../models/Puzzle');
const PuzzleAttempt = require('../models/PuzzleAttempt');
const { allocateNextId, syncCounterFloor } = require('../models/Counter');
const { isAnswerMatch } = require('../services/gradingService');
const {
  parsePagination,
  formatPaginatedResponse,
  toLessonDto,
  toAdminLessonDto,
} = require('../utils/dtos');

function normalizeLessonPayload(rawPayload) {
  const payload = { ...rawPayload };
  if (payload.video && Array.isArray(payload.video.checkpoints)) {
    const existingMarkers = Array.isArray(payload.video.markers) ? [...payload.video.markers] : [];
    const markerSecs = new Set(existingMarkers.map((m) => m.sec));

    for (const cp of payload.video.checkpoints) {
      if (!markerSecs.has(cp.sec)) {
        existingMarkers.push({
          sec: cp.sec,
          label: cp.label || 'Checkpoint',
          description: '',
          checkpoint: true,
        });
        markerSecs.add(cp.sec);
      }
    }

    existingMarkers.sort((a, b) => a.sec - b.sec);
    payload.video = {
      ...payload.video,
      markers: existingMarkers,
    };
  }
  return payload;
}

async function isActiveCourse(courseId) {
  const exists = await Course.exists({
    courseId,
    isArchived: { $ne: true },
  });
  return Boolean(exists);
}

async function resolveNextActiveLessonId(courseId, currentLessonDoc) {
  const nextActive = await Lesson.findOne({
    courseId,
    isArchived: { $ne: true },
    $or: [
      { order: { $gt: currentLessonDoc.order } },
      { order: currentLessonDoc.order, lessonId: { $gt: currentLessonDoc.lessonId } },
    ],
  })
    .sort({ order: 1, lessonId: 1 })
    .select('lessonId');

  return nextActive ? nextActive.lessonId : currentLessonDoc.lessonId;
}

exports.resolveNextActiveLessonId = resolveNextActiveLessonId;

// @desc    Get active lessons for active courses (optionally filtered by courseId & level)
// @route   GET /api/lessons?courseId=react-fundamentals&level=Beginner&page=1&limit=50
exports.getLessons = async (req, res, next) => {
  try {
    const { courseId, level } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const filter = { isArchived: { $ne: true } };

    if (courseId) {
      if (!(await isActiveCourse(courseId))) {
        return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
      }
      filter.courseId = courseId;
    } else {
      const activeCourses = await Course.find({ isArchived: { $ne: true } }).select('courseId');
      const activeCourseIds = activeCourses.map((c) => c.courseId);
      if (activeCourseIds.length === 0) {
        return res.status(200).json(formatPaginatedResponse([], page, limit, 0));
      }
      filter.courseId = { $in: activeCourseIds };
    }

    if (level) {
      filter.level = level;
    }

    const [lessons, total] = await Promise.all([
      Lesson.find(filter).sort({ order: 1, lessonId: 1 }).skip(skip).limit(limit),
      Lesson.countDocuments(filter),
    ]);
    const data = lessons.map((doc) => toLessonDto(doc, undefined));

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get lessons for Admin Studio (includes checkpoint answers and archive metadata)
// @route   GET /api/lessons/admin?courseId=...&includeArchived=true&page=1&limit=50
exports.getAdminLessons = async (req, res, next) => {
  try {
    const { courseId, level, includeArchived } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const filter = includeArchived ? {} : { isArchived: { $ne: true } };
    if (courseId) filter.courseId = courseId;
    if (level) filter.level = level;

    const [lessons, total] = await Promise.all([
      Lesson.find(filter).sort({ courseId: 1, order: 1, lessonId: 1 }).skip(skip).limit(limit),
      Lesson.countDocuments(filter),
    ]);
    const data = lessons.map(toAdminLessonDto);

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single active lesson by numeric lessonId (answers stripped via DTO)
// @route   GET /api/lessons/:lessonId
exports.getLessonById = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lessonDoc = await Lesson.findOne({
      lessonId,
      isArchived: { $ne: true },
    });
    if (!lessonDoc || !(await isActiveCourse(lessonDoc.courseId))) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const nextDoc = await Lesson.findOne({
      courseId: lessonDoc.courseId,
      isArchived: { $ne: true },
      order: { $gt: lessonDoc.order },
    })
      .sort({ order: 1, lessonId: 1 })
      .select('lessonId title minutes order');

    return res.status(200).json({
      success: true,
      data: toLessonDto(lessonDoc, nextDoc || null),
    });
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single lesson for Admin Studio (includes checkpoint answers & archive state)
// @route   GET /api/lessons/:lessonId/admin
exports.getAdminLessonById = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lessonDoc = await Lesson.findOne({ lessonId });
    if (!lessonDoc) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    return res.status(200).json({
      success: true,
      data: toAdminLessonDto(lessonDoc),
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

    const lesson = await Lesson.findOne({
      lessonId,
      isArchived: { $ne: true },
    });
    if (!lesson || !(await isActiveCourse(lesson.courseId))) {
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

// @desc    Create new lesson (auto-allocates lessonId via Counter if omitted)
// @route   POST /api/lessons
exports.createLesson = async (req, res, next) => {
  try {
    const parentCourseExists = await Course.exists({ courseId: req.body.courseId });
    if (!parentCourseExists) {
      return res.status(404).json({ success: false, message: 'Parent course not found' });
    }

    const payload = normalizeLessonPayload(req.body);
    const explicitIdProvided = payload.lessonId !== undefined;

    if (explicitIdProvided) {
      const existingLesson = await Lesson.exists({ lessonId: payload.lessonId });
      if (existingLesson) {
        return res.status(409).json({
          success: false,
          message: 'Resource with this identifier already exists.',
        });
      }
      await syncCounterFloor('lessonId', payload.lessonId);
    } else {
      const highestLesson = await Lesson.findOne().sort({ lessonId: -1 }).select('lessonId');
      payload.lessonId = await allocateNextId('lessonId', highestLesson?.lessonId || 0);
    }

    const lesson = await Lesson.create(payload);

    return res.status(201).json({ success: true, data: toAdminLessonDto(lesson) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Update lesson content (lessonId is immutable)
// @route   PUT /api/lessons/:lessonId
exports.updateLesson = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const existing = await Lesson.findOne({ lessonId });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    if (req.body.courseId && req.body.courseId !== existing.courseId) {
      const parentCourseExists = await Course.exists({ courseId: req.body.courseId });
      if (!parentCourseExists) {
        return res.status(404).json({ success: false, message: 'Parent course not found' });
      }

      const [hasDependentPuzzles, hasHistoricalAttempts] = await Promise.all([
        Puzzle.exists({ lessonId }),
        PuzzleAttempt.exists({ lessonId, courseId: existing.courseId }),
      ]);
      if (hasDependentPuzzles || hasHistoricalAttempts) {
        return res.status(409).json({
          success: false,
          message:
            'Cannot move lesson to another course while dependent puzzles or attempts exist.',
        });
      }
    }

    const payload = normalizeLessonPayload(req.body);
    const updated = await Lesson.findOneAndUpdate(
      { lessonId },
      { $set: payload },
      { new: true, runValidators: true }
    );

    return res.status(200).json({ success: true, data: toAdminLessonDto(updated) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Soft-archive a lesson without overwriting child puzzle archive flags
// @route   PATCH /api/lessons/:lessonId/archive
exports.archiveLesson = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lesson = await Lesson.findOne({ lessonId });
    if (!lesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    if (!lesson.isArchived) {
      lesson.isArchived = true;
      lesson.archivedAt = new Date();
      await lesson.save();
    }

    return res.status(200).json({ success: true, data: toAdminLessonDto(lesson) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Restore a soft-archived lesson
// @route   PATCH /api/lessons/:lessonId/restore
exports.restoreLesson = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const lesson = await Lesson.findOne({ lessonId });
    if (!lesson) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    if (lesson.isArchived) {
      lesson.isArchived = false;
      lesson.archivedAt = null;
      await lesson.save();
    }

    return res.status(200).json({ success: true, data: toAdminLessonDto(lesson) });
  } catch (error) {
    return next(error);
  }
};
