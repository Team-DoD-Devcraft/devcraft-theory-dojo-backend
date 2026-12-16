const express = require('express');
const router = express.Router();
const {
  getLessons,
  getAdminLessons,
  getLessonById,
  getAdminLessonById,
  verifyCheckpoint,
  createLesson,
  updateLesson,
  archiveLesson,
  restoreLesson,
} = require('../controllers/lessonController');
const { requireAuth, requirePermission, requireArchivingEnabled } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');
const { submissionRateLimiter } = require('../middleware/rateLimiters');

router
  .route('/')
  .get(validate({ query: schemas.lessonsQuery }), getLessons)
  .post(
    requireAuth,
    requirePermission('lesson:create'),
    validate({ body: schemas.createLessonBody }),
    createLesson
  );

router
  .route('/admin')
  .get(
    requireAuth,
    requirePermission('lesson:read:admin'),
    validate({ query: schemas.adminLessonsQuery }),
    getAdminLessons
  );

router
  .route('/:lessonId/admin')
  .get(
    requireAuth,
    requirePermission('lesson:read:admin'),
    validate({ params: schemas.lessonIdParam }),
    getAdminLessonById
  );

router
  .route('/:lessonId')
  .get(validate({ params: schemas.lessonIdParam }), getLessonById)
  .put(
    requireAuth,
    requirePermission('lesson:update'),
    validate({ params: schemas.lessonIdParam, body: schemas.updateLessonBody }),
    updateLesson
  );

router
  .route('/:lessonId/archive')
  .patch(
    requireAuth,
    requirePermission('lesson:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.lessonIdParam }),
    archiveLesson
  );

router
  .route('/:lessonId/restore')
  .patch(
    requireAuth,
    requirePermission('lesson:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.lessonIdParam }),
    restoreLesson
  );

router
  .route('/:lessonId/checkpoint/verify')
  .post(
    submissionRateLimiter,
    requireAuth,
    validate({ params: schemas.lessonIdParam, body: schemas.verifyCheckpointBody }),
    verifyCheckpoint
  );

module.exports = router;
