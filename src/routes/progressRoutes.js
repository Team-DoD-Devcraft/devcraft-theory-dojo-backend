const express = require('express');
const router = express.Router();
const { getUserProgress, completeLesson } = require('../controllers/progressController');
const { requireAuth } = require('../middleware/auth');

router.route('/').get(requireAuth, getUserProgress);
router.route('/complete-lesson').post(requireAuth, completeLesson);

module.exports = router;
