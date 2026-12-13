const Course = require('../models/Course');
const { toCourseDto } = require('../utils/dtos');

// @desc    Get all available curriculum courses (paginated)
// @route   GET /api/courses?page=1&limit=50
exports.getAllCourses = async (req, res, next) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const [courses, total] = await Promise.all([
      Course.find().sort({ createdAt: 1 }).skip(skip).limit(limit),
      Course.countDocuments(),
    ]);
    const data = courses.map(toCourseDto);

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

// @desc    Get single course by courseId
// @route   GET /api/courses/:courseId
exports.getCourseById = async (req, res, next) => {
  try {
    const course = await Course.findOne({ courseId: req.params.courseId });
    if (!course) {
      return res.status(404).json({ success: false, message: 'Course not found' });
    }
    return res.status(200).json({ success: true, data: toCourseDto(course) });
  } catch (error) {
    return next(error);
  }
};

// @desc    Create course metadata
// @route   POST /api/courses
exports.createCourse = async (req, res, next) => {
  try {
    const course = await Course.create(req.body);
    return res.status(201).json({ success: true, data: toCourseDto(course) });
  } catch (error) {
    return next(error);
  }
};
