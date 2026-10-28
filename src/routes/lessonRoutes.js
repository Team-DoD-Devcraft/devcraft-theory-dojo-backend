const express = require('express');
const router = express.Router();
const { getLessons, getLessonById, createLesson } = require('../controllers/lessonController');

router.route('/').get(getLessons).post(createLesson);
router.route('/:lessonId').get(getLessonById);

module.exports = router;
