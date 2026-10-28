const Course = require('../models/Course');

// @desc    Get all available curriculum courses
// @route   GET /api/courses
exports.getAllCourses = async (req, res, next) => {
  try {
    const courses = await Course.find().sort({ createdAt: 1 });
    res.status(200).json({
      success: true,
      count: courses.length,
      data: courses,
    });
  } catch (error) {
    next(error);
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
    res.status(200).json({ success: true, data: course });
  } catch (error) {
    next(error);
  }
};

// @desc    Create course metadata
// @route   POST /api/courses
exports.createCourse = async (req, res, next) => {
  try {
    const course = await Course.create(req.body);
    res.status(201).json({ success: true, data: course });
  } catch (error) {
    next(error);
  }
};
