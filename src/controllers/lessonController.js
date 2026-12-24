const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const { allocateNextId, markArchiveFeatureActive } = require('../models/Counter');
const { videoSchema } = require('../middleware/validate');
const { isAnswerMatch } = require('../services/gradingService');
const { asLean } = require('../utils/queryHelpers');
const { getOrSetCatalogCache, invalidateCatalogCache } = require('../utils/catalogCache');
const {
  parsePagination,
  formatPaginatedResponse,
  toLessonSummaryDto,
  toLessonDto,
  toAdminLessonDto,
  toLessonMutationDto,
} = require('../utils/dtos');

const LESSON_SUMMARY_PROJECTION =
  'lessonId courseId moduleId moduleTitle moduleOrder title level minutes order glyph tone status';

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
    status: { $ne: 'draft' },
  });
  return Boolean(exists);
}

// @desc    Get active published lessons for active courses (supports lightweight ?view=summary)
// @route   GET /api/lessons?courseId=react-fundamentals&moduleId=...&level=Beginner&view=summary&page=1&limit=50
exports.getLessons = async (req, res, next) => {
  try {
    const { courseId, moduleId, level, view } = req.query;
    const { page, limit, skip } = parsePagination(req.query);
    const isSummary = view === 'summary';
    const cacheKey = `lessons:${courseId || 'all'}:${moduleId || 'all'}:${level || 'all'}:${isSummary ? 'summary' : 'full'}:${page}:${limit}`;

    const payload = await getOrSetCatalogCache(cacheKey, async () => {
      const filter = { isArchived: { $ne: true }, status: { $ne: 'draft' } };
      if (level) filter.level = level;
      if (moduleId) filter.moduleId = moduleId;

      let lessons;
      let total;

      if (courseId) {
        filter.courseId = courseId;
        let query = Lesson.find(filter).sort({ order: 1, lessonId: 1 }).skip(skip).limit(limit);
        if (isSummary) {
          query = query.select(LESSON_SUMMARY_PROJECTION);
        }
        const [courseActive, rows, count] = await Promise.all([
          isActiveCourse(courseId),
          asLean(query),
          Lesson.countDocuments(filter),
        ]);
        if (!courseActive) {
          return formatPaginatedResponse([], page, limit, 0);
        }
        lessons = rows;
        total = count;
      } else {
        const activeCourses = await asLean(
          Course.find({ isArchived: { $ne: true }, status: { $ne: 'draft' } }).select('courseId')
        );
        const activeCourseIds = activeCourses.map((c) => c.courseId);
        if (activeCourseIds.length === 0) {
          return formatPaginatedResponse([], page, limit, 0);
        }
        filter.courseId = { $in: activeCourseIds };
        let query = Lesson.find(filter).sort({ order: 1, lessonId: 1 }).skip(skip).limit(limit);
        if (isSummary) {
          query = query.select(LESSON_SUMMARY_PROJECTION);
        }
        [lessons, total] = await Promise.all([asLean(query), Lesson.countDocuments(filter)]);
      }

      const data = isSummary
        ? lessons.map(toLessonSummaryDto)
        : lessons.map((doc) => toLessonDto(doc, undefined));

      return formatPaginatedResponse(data, page, limit, total);
    });

    return res.status(200).json(payload);
  } catch (error) {
    return next(error);
  }
};

// @desc    Get lessons for Admin Studio (includes checkpoint answers, draft & archive metadata)
// @route   GET /api/lessons/admin?courseId=...&moduleId=...&status=...&includeArchived=false&page=1&limit=50
exports.getAdminLessons = async (req, res, next) => {
  try {
    const { courseId, moduleId, level, status, includeArchived } = req.query;
    const { page, limit, skip } = parsePagination(req.query);

    const filter = includeArchived ? {} : { isArchived: { $ne: true } };
    if (courseId) filter.courseId = courseId;
    if (moduleId) filter.moduleId = moduleId;
    if (level) filter.level = level;
    if (status) filter.status = status;

    const [lessons, total] = await Promise.all([
      asLean(
        Lesson.find(filter).sort({ courseId: 1, order: 1, lessonId: 1 }).skip(skip).limit(limit)
      ),
      Lesson.countDocuments(filter),
    ]);
    const data = lessons.map(toAdminLessonDto);

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single active published lesson by numeric lessonId (answers stripped via DTO)
// @route   GET /api/lessons/:lessonId
exports.getLessonById = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const dto = await getOrSetCatalogCache(`lesson:${lessonId}`, async () => {
      const lessonDoc = await asLean(
        Lesson.findOne({
          lessonId,
          isArchived: { $ne: true },
          status: { $ne: 'draft' },
        })
      );
      if (!lessonDoc) {
        return null;
      }

      const [courseActive, nextDoc] = await Promise.all([
        isActiveCourse(lessonDoc.courseId),
        asLean(
          Lesson.findOne({
            courseId: lessonDoc.courseId,
            isArchived: { $ne: true },
            status: { $ne: 'draft' },
            $or: [
              { order: { $gt: lessonDoc.order } },
              { order: lessonDoc.order, lessonId: { $gt: lessonDoc.lessonId } },
            ],
          })
            .sort({ order: 1, lessonId: 1 })
            .select('lessonId title minutes order')
        ),
      ]);

      if (!courseActive) {
        return null;
      }

      return toLessonDto(lessonDoc, nextDoc || null);
    });

    if (!dto) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    return res.status(200).json({
      success: true,
      data: dto,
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

    const lesson = await asLean(
      Lesson.findOne({
        lessonId,
        isArchived: { $ne: true },
        status: { $ne: 'draft' },
      })
    );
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

// @desc    Create new lesson (server-side Counter ID allocation; secrets gated on lesson:read:admin)
// @route   POST /api/lessons
exports.createLesson = async (req, res, next) => {
  try {
    const parentCourse = await Course.findOne({ courseId: req.body.courseId }).select(
      'courseId isArchived'
    );
    if (!parentCourse) {
      return res.status(404).json({ success: false, message: 'Parent course not found' });
    }
    if (parentCourse.isArchived) {
      return res.status(409).json({
        success: false,
        message: 'Cannot create a lesson under an archived course. Restore the course first.',
      });
    }

    const payload = normalizeLessonPayload(req.body);
    delete payload.lessonId;

    const highestLesson = await Lesson.findOne().sort({ lessonId: -1 }).select('lessonId');
    payload.lessonId = await allocateNextId('lessonId', highestLesson?.lessonId || 0);

    const lesson = await Lesson.create(payload);
    invalidateCatalogCache();

    return res.status(201).json({
      success: true,
      data: toLessonMutationDto(lesson, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

function toPlainSubdoc(doc) {
  if (!doc || typeof doc !== 'object') return {};
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete plain._id;
  return plain;
}

function syncMarkersForPartialCheckpoints(existingMarkers, nextCheckpoints) {
  const nextCheckpointSecs = new Set(nextCheckpoints.map((cp) => cp.sec));
  return existingMarkers
    .map(toPlainSubdoc)
    .filter((marker) => !marker.checkpoint || nextCheckpointSecs.has(marker.sec))
    .map((marker) =>
      nextCheckpointSecs.has(marker.sec) && !marker.checkpoint
        ? { ...marker, checkpoint: true }
        : marker
    );
}

// @desc    Update lesson content (lessonId and courseId are immutable; partial video updates merge cleanly)
// @route   PUT /api/lessons/:lessonId
exports.updateLesson = async (req, res, next) => {
  try {
    const lessonId = Number(req.params.lessonId);
    const existing = await Lesson.findOne({ lessonId });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    const rawUpdate = { ...req.body };
    delete rawUpdate.lessonId;
    delete rawUpdate.courseId;

    if (rawUpdate.video) {
      const existingVideo = toPlainSubdoc(existing.video);
      const hasExplicitMarkers = Object.prototype.hasOwnProperty.call(rawUpdate.video, 'markers');
      const hasCheckpointsUpdate =
        Object.prototype.hasOwnProperty.call(rawUpdate.video, 'checkpoints') &&
        Array.isArray(rawUpdate.video.checkpoints);
      const baseMarkers = Array.isArray(existingVideo.markers)
        ? hasCheckpointsUpdate && !hasExplicitMarkers
          ? syncMarkersForPartialCheckpoints(existingVideo.markers, rawUpdate.video.checkpoints)
          : existingVideo.markers.map(toPlainSubdoc)
        : [];

      const mergedVideo = {
        title: existingVideo.title ?? '',
        url: existingVideo.url ?? '',
        durationSeconds: existingVideo.durationSeconds ?? 0,
        startSec: existingVideo.startSec ?? 0,
        caption: existingVideo.caption ?? '',
        code: existingVideo.code ?? '',
        captions: Array.isArray(existingVideo.captions) ? existingVideo.captions : [],
        provider: existingVideo.provider ?? 'cdn',
        thumbnailUrl: existingVideo.thumbnailUrl ?? '',
        markers: baseMarkers,
        checkpoints: Array.isArray(existingVideo.checkpoints)
          ? existingVideo.checkpoints.map(toPlainSubdoc)
          : [],
        ...rawUpdate.video,
      };

      const checked = videoSchema.safeParse(mergedVideo);
      if (!checked.success) {
        return res.status(400).json({
          success: false,
          message: checked.error.issues[0]?.message || 'Invalid merged video payload',
          errors: checked.error.issues.map((issue) => ({
            path: ['video', ...issue.path].join('.'),
            message: issue.message,
          })),
        });
      }
      rawUpdate.video = checked.data;
    }

    const payload = normalizeLessonPayload(rawUpdate);
    const updateFilter = {
      lessonId,
      ...(rawUpdate.video && existing.updatedAt ? { updatedAt: existing.updatedAt } : {}),
      ...(rawUpdate.video && typeof existing.__v === 'number' ? { __v: existing.__v } : {}),
    };
    const updateOps = {
      $set: payload,
      ...(typeof existing.__v === 'number' ? { $inc: { __v: 1 } } : {}),
    };
    const updated = await Lesson.findOneAndUpdate(updateFilter, updateOps, {
      new: true,
      runValidators: true,
    });
    if (!updated) {
      if (rawUpdate.video && (await Lesson.exists({ lessonId }))) {
        return res.status(409).json({
          success: false,
          message: 'Lesson video was modified concurrently. Please reload and retry.',
        });
      }
      return res.status(404).json({ success: false, message: 'Lesson not found' });
    }

    return res.status(200).json({
      success: true,
      data: toLessonMutationDto((invalidateCatalogCache(), updated), req.user),
    });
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

    await markArchiveFeatureActive();

    if (!lesson.isArchived) {
      lesson.isArchived = true;
      lesson.archivedAt = new Date();
      await lesson.save();
    }
    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      data: toLessonMutationDto(lesson, req.user),
    });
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
    invalidateCatalogCache();

    return res.status(200).json({
      success: true,
      data: toLessonMutationDto(lesson, req.user),
    });
  } catch (error) {
    return next(error);
  }
};
