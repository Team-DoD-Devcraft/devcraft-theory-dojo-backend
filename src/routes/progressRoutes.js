const express = require('express');
const router = express.Router();
const { getUserProgress, completeLesson } = require('../controllers/progressController');

router.route('/').get(getUserProgress);
router.route('/complete-lesson').post(completeLesson);

module.exports = router;
