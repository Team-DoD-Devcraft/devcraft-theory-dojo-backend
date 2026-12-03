const express = require('express');
const router = express.Router();
const {
  getPuzzles,
  getPuzzleById,
  submitPuzzleBatch,
  verifyPuzzle,
} = require('../controllers/puzzleController');
const { requireAuth } = require('../middleware/auth');

router.route('/').get(getPuzzles);
router.route('/submit').post(requireAuth, submitPuzzleBatch);
router.route('/:puzzleId').get(getPuzzleById);
router.route('/:puzzleId/verify').post(requireAuth, verifyPuzzle);

module.exports = router;
