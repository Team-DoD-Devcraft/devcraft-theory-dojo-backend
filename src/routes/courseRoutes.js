const express = require('express');
const router = express.Router();
const { getAllCourses, getCourseById, createCourse } = require('../controllers/courseController');

router.route('/').get(getAllCourses).post(createCourse);
router.route('/:courseId').get(getCourseById);

module.exports = router;
