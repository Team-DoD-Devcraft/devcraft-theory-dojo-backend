const express = require('express');
const router = express.Router();
const { getPuzzles, getPuzzleById, submitPuzzleBatch } = require('../controllers/puzzleController');
const { requireAuth } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');
const { submissionRateLimiter } = require('../middleware/rateLimiters');

router.route('/').get(validate({ query: schemas.puzzlesQuery }), getPuzzles);

router
  .route('/submit')
  .post(
    submissionRateLimiter,
    requireAuth,
    validate({ body: schemas.submitPuzzleBatchBody }),
    submitPuzzleBatch
  );

router.route('/:puzzleId').get(validate({ params: schemas.puzzleIdParam }), getPuzzleById);

module.exports = router;
