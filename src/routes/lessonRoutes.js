const express = require('express');
const router = express.Router();
const {
  getLessons,
  getLessonById,
  verifyCheckpoint,
  createLesson,
} = require('../controllers/lessonController');
const { requireAuth, requirePermission } = require('../middleware/auth');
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

router.route('/:lessonId').get(validate({ params: schemas.lessonIdParam }), getLessonById);

router
  .route('/:lessonId/checkpoint/verify')
  .post(
    submissionRateLimiter,
    requireAuth,
    validate({ params: schemas.lessonIdParam, body: schemas.verifyCheckpointBody }),
    verifyCheckpoint
  );

module.exports = router;
