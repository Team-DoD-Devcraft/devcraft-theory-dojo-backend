const express = require('express');
const router = express.Router();
const {
  getPuzzles,
  getAdminPuzzles,
  getPuzzleById,
  getAdminPuzzleById,
  createPuzzle,
  updatePuzzle,
  archivePuzzle,
  restorePuzzle,
  submitPuzzleBatch,
} = require('../controllers/puzzleController');
const { requireAuth, requirePermission, requireArchivingEnabled } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');
const { submissionRateLimiter } = require('../middleware/rateLimiters');

router
  .route('/')
  .get(validate({ query: schemas.puzzlesQuery }), getPuzzles)
  .post(
    requireAuth,
    requirePermission('puzzle:create'),
    validate({ body: schemas.createPuzzleBody }),
    createPuzzle
  );

router
  .route('/admin')
  .get(
    requireAuth,
    requirePermission('puzzle:read:admin'),
    validate({ query: schemas.adminPuzzlesQuery }),
    getAdminPuzzles
  );

router
  .route('/submit')
  .post(
    submissionRateLimiter,
    requireAuth,
    validate({ body: schemas.submitPuzzleBatchBody }),
    submitPuzzleBatch
  );

router
  .route('/:puzzleId/admin')
  .get(
    requireAuth,
    requirePermission('puzzle:read:admin'),
    validate({ params: schemas.puzzleIdParam }),
    getAdminPuzzleById
  );

router
  .route('/:puzzleId')
  .get(validate({ params: schemas.puzzleIdParam }), getPuzzleById)
  .put(
    requireAuth,
    requirePermission('puzzle:update'),
    validate({ params: schemas.puzzleIdParam, body: schemas.updatePuzzleBody }),
    updatePuzzle
  );

router
  .route('/:puzzleId/archive')
  .patch(
    requireAuth,
    requirePermission('puzzle:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.puzzleIdParam }),
    archivePuzzle
  );

router
  .route('/:puzzleId/restore')
  .patch(
    requireAuth,
    requirePermission('puzzle:archive'),
    requireArchivingEnabled,
    validate({ params: schemas.puzzleIdParam }),
    restorePuzzle
  );

module.exports = router;
