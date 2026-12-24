const express = require('express');
const router = express.Router();
const {
  getUserProgress,
  getAttemptReview,
  completeLesson,
} = require('../controllers/progressController');
const { requireAuth } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

router.route('/').get(requireAuth, validate({ query: schemas.progressQuery }), getUserProgress);

router
  .route('/attempts/:attemptId')
  .get(requireAuth, validate({ params: schemas.attemptIdParam }), getAttemptReview);

router
  .route('/complete-lesson')
  .post(requireAuth, validate({ body: schemas.completeLessonBody }), completeLesson);

module.exports = router;
