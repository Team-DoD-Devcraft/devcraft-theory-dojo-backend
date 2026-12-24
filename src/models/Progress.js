const mongoose = require('mongoose');
const { getDefaultCourseId } = require('../config/env');

const WeekActivitySchema = new mongoose.Schema(
  {
    day: { type: String, required: true },
    active: { type: Boolean, default: false },
  },
  { _id: false }
);

const ProgressSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
    },
    userEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    courseId: {
      type: String,
      required: true,
      default: getDefaultCourseId,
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
    rewardGrants: {
      type: Map,
      of: String,
      default: undefined,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

ProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true });
ProgressSchema.index({ userEmail: 1, courseId: 1 });

module.exports = mongoose.model('Progress', ProgressSchema);
