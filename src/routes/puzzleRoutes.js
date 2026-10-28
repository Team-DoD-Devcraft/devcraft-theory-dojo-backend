const express = require('express');
const router = express.Router();
const { getPuzzles, getPuzzleById, verifyPuzzle } = require('../controllers/puzzleController');

router.route('/').get(getPuzzles);
router.route('/:puzzleId').get(getPuzzleById);
router.route('/:puzzleId/verify').post(verifyPuzzle);

module.exports = router;
