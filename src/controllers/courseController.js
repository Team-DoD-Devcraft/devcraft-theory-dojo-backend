const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const { markArchiveFeatureActive } = require('../models/Counter');
const { asLean } = require('../utils/queryHelpers');
const { getOrSetCatalogCache, invalidateCatalogCache } = require('../utils/catalogCache');
const {
  parsePagination,
  formatPaginatedResponse,
  toCourseDto,
  toAdminCourseDto,
} = require('../utils/dtos');

async function getActiveLessonCountsByCourseIds(courseIds) {
  if (!Array.isArray(courseIds) || courseIds.length === 0) {
    return new Map();
  }

  const rows = await Lesson.aggregate([
    {
      $match: {
        courseId: { $in: courseIds },
        isArchived: { $ne: true },
        status: { $ne: 'draft' },
      },
    },
    {
      $group: {
        _id: '$courseId',
        count: { $sum: 1 },
      },
    },
  ]);

  return new Map((rows || []).map((row) => [row._id, row.count]));
}

async function countActiveLessonsForCourse(courseId) {
  return Lesson.countDocuments({
    courseId,
    isArchived: { $ne: true },
    status: { $ne: 'draft' },
  });
}

async function safeCountActiveLessonsPostCommit(courseId, fallback = 0) {
  try {
    return await countActiveLessonsForCourse(courseId);
  } catch {
    return fallback;
  }
}

// @desc    Get all active curriculum courses for learners (paginated)
// @route   GET /api/courses?page=1&limit=50
exports.getAllCourses = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const cacheKey = `courses:list:${page}:${limit}`;
    const payload = await getOrSetCatalogCache(cacheKey, async () => {
      const filter = { isArchived: { $ne: true }, status: { $ne: 'draft' } };

      const [courses, total] = await Promise.all([
        asLean(Course.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit)),
        Course.countDocuments(filter),
      ]);

      const lessonCounts = await getActiveLessonCountsByCourseIds(courses.map((c) => c.courseId));
      const data = courses.map((course) =>
        toCourseDto(course, lessonCounts.get(course.courseId) ?? 0)
      );

      return formatPaginatedResponse(data, page, limit, total);
    });

    return res.status(200).json(payload);
  } catch (error) {
    return next(error);
  }
};

// @desc    Get all courses for Admin Studio (including archived/draft when requested)
// @route   GET /api/admin/courses?includeArchived=false&status=draft&page=1&limit=50
exports.getAdminCourses = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = req.query.includeArchived ? {} : { isArchived: { $ne: true } };
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const [courses, total] = await Promise.all([
      asLean(Course.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit)),
      Course.countDocuments(filter),
    ]);

    const lessonCounts = await getActiveLessonCountsByCourseIds(courses.map((c) => c.courseId));
    const data = courses.map((course) =>
      toAdminCourseDto(course, lessonCounts.get(course.courseId) ?? 0)
    );

    return res.status(200).json(formatPaginatedResponse(data, page, limit, total));
  } catch (error) {
    return next(error);
  }
};

// @desc    Get single active course by courseId
// @route   GET /api/courses/:courseId
exports.getCourseById = async (req, res, next) => {
  try {
    const courseId = req.params.courseId;
    const dto = await getOrSetCatalogCache(`course:${courseId}`, async () => {
      const [course, activeTotalLessons] = await Promise.all([
        asLean(
          Course.findOne({
            courseId,
            isArchived: { $ne: true },
            status: { $ne: 'draft' },
          })
        ),
        countActiveLessonsForCourse(courseId),
      ]);
      if (!course) return null;
      return toCourseDto(course, activeTotalLessons);
    });

    if (!dto) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }

    return res.status(200).json({ success: true, data: dto });
  } catch (error) {
    return next(error);
  }
};

// @desc    Create course metadata
// @route   POST /api/courses
exports.createCourse = async (req, res, next) => {
  try {
    const course = await Course.create(req.body);
    invalidateCatalogCache();
    const activeTotalLessons = await safeCountActiveLessonsPostCommit(course.courseId, 0);
    return res
      .status(201)
      .json({ success: true, data: toAdminCourseDto(course, activeTotalLessons) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Update course metadata (courseId slug is immutable)
// @route   PUT /api/courses/:courseId
exports.updateCourse = async (req, res, next) => {
  try {
    const course = await Course.findOneAndUpdate(
      { courseId: req.params.courseId },
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }
    invalidateCatalogCache();

    const activeTotalLessons = await safeCountActiveLessonsPostCommit(
      course.courseId,
      course.totalLessons || 0
    );
    return res
      .status(200)
      .json({ success: true, data: toAdminCourseDto(course, activeTotalLessons) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Soft-archive a course without mutating child lesson/puzzle archive flags
// @route   PATCH /api/courses/:courseId/archive
exports.archiveCourse = async (req, res, next) => {
  try {
    const course = await Course.findOne({ courseId: req.params.courseId });
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }

    await markArchiveFeatureActive();

    if (!course.isArchived) {
      course.isArchived = true;
      course.archivedAt = new Date();
      await course.save();
    }
    invalidateCatalogCache();

    const activeTotalLessons = await safeCountActiveLessonsPostCommit(
      course.courseId,
      course.totalLessons || 0
    );
    return res
      .status(200)
      .json({ success: true, data: toAdminCourseDto(course, activeTotalLessons) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Restore a soft-archived course
// @route   PATCH /api/courses/:courseId/restore
exports.restoreCourse = async (req, res, next) => {
  try {
    const course = await Course.findOne({ courseId: req.params.courseId });
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }

    if (course.isArchived) {
      course.isArchived = false;
      course.archivedAt = null;
      await course.save();
    }
    invalidateCatalogCache();

    const activeTotalLessons = await safeCountActiveLessonsPostCommit(
      course.courseId,
      course.totalLessons || 0
    );
    return res
      .status(200)
      .json({ success: true, data: toAdminCourseDto(course, activeTotalLessons) });
  } catch (error) {
    return next(error);
  }
};
