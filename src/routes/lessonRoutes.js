const express = require('express');
const router = express.Router();
const {
  getLessons,
  getLessonById,
  verifyCheckpoint,
  createLesson,
} = require('../controllers/lessonController');
const { requireAuth } = require('../middleware/auth');

router.route('/').get(getLessons).post(requireAuth, createLesson);
router.route('/:lessonId').get(getLessonById);
router.route('/:lessonId/checkpoint/verify').post(requireAuth, verifyCheckpoint);

module.exports = router;
