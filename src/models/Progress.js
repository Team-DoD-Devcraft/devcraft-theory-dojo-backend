const mongoose = require('mongoose');

const WeekActivitySchema = new mongoose.Schema(
  {
    day: { type: String, required: true },
    active: { type: Boolean, default: false },
  },
  { _id: false }
);

const ProgressSchema = new mongoose.Schema(
  {
    userEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    courseId: {
      type: String,
      required: true,
      default: 'react-fundamentals',
    },
    completedLessons: [
      {
        type: Number,
      },
    ],
    currentLessonId: {
      type: Number,
      default: 1,
    },
    streakDays: {
      type: Number,
      default: 0,
    },
    totalXp: {
      type: Number,
      default: 0,
    },
    solvedPuzzles: [
      {
        type: Number,
      },
    ],
    weeklyActivity: {
      type: [WeekActivitySchema],
      default: () => [
        { day: 'M', active: false },
        { day: 'T', active: false },
        { day: 'W', active: false },
        { day: 'T', active: false },
        { day: 'F', active: false },
        { day: 'S', active: false },
        { day: 'S', active: false },
      ],
    },
    lastActiveDate: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

ProgressSchema.index({ userEmail: 1, courseId: 1 }, { unique: true });

module.exports = mongoose.model('Progress', ProgressSchema);
