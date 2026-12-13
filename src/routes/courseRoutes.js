const express = require('express');
const router = express.Router();
const { getAllCourses, getCourseById, createCourse } = require('../controllers/courseController');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

router
  .route('/')
  .get(validate({ query: schemas.coursesQuery }), getAllCourses)
  .post(
    requireAuth,
    requirePermission('course:create'),
    validate({ body: schemas.createCourseBody }),
    createCourse
  );

router.route('/:courseId').get(validate({ params: schemas.courseIdParam }), getCourseById);

module.exports = router;
