const express = require('express');
const router = express.Router();
const adminRouter = express.Router();
const {
  getAllCourses,
  getAdminCourses,
  getCourseById,
  createCourse,
  updateCourse,
  archiveCourse,
  restoreCourse,
} = require('../controllers/courseController');
const { requireAuth, requirePermission, requireArchivingEnabled } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

adminRouter
  .route('/')
  .get(
    requireAuth,
    requirePermission('course:read:admin'),
    validate({ query: schemas.adminCoursesQuery }),
    getAdminCourses
  );

router
  .route('/')
  .get(validate({ query: schemas.coursesQuery }), getAllCourses)
  .post(
    requireAuth,
    requirePermission('course:create'),
    validate({ body: schemas.createCourseBody }),
    createCourse
  );

router
  .route('/:courseId')
  .get(validate({ params: schemas.courseIdParam }), getCourseById)
  .put(
    requireAuth,
    requirePermission('course:update'),
    validate({ params: schemas.courseIdParam, body: schemas.updateCourseBody }),
    updateCourse
  );

router
  .route('/:courseId/archive')
  .patch(
    requireAuth,
    requirePermission('course:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.courseIdParam }),
    archiveCourse
  );

router
  .route('/:courseId/restore')
  .patch(
    requireAuth,
    requirePermission('course:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.courseIdParam }),
    restoreCourse
  );

router.adminRouter = adminRouter;

module.exports = router;
