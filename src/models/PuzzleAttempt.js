const mongoose = require('mongoose');
const { getDefaultCourseId } = require('../config/env');

const QuestionReviewSchema = new mongoose.Schema(
  {
    puzzleId: { type: Number, required: true },
    topic: { type: String, default: '' },
    userAnswer: { type: String, default: '' },
    correctAnswer: { type: String, default: '' },
    explanation: { type: String, default: '' },
    isCorrect: { type: Boolean, required: true },
  },
  { _id: false }
);

const SolvedRewardSnapshotSchema = new mongoose.Schema(
  {
    puzzleId: { type: Number, required: true },
    xpReward: { type: Number, required: true },
  },
  { _id: false }
);

const PendingGrantSchema = new mongoose.Schema(
  {
    solvedRewards: [SolvedRewardSnapshotSchema],
  },
  { _id: false }
);

const PuzzleAttemptSchema = new mongoose.Schema(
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
    lessonId: {
      type: Number,
      required: true,
    },
    attempt: {
      type: Number,
      required: true,
      default: 1,
    },
    score: {
      type: Number,
      required: true,
    },
    total: {
      type: Number,
      required: true,
    },
    passed: {
      type: Boolean,
      required: true,
    },
    xpAwarded: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['pending', 'completed'],
      default: 'completed',
    },
    submissionKey: {
      type: String,
      trim: true,
    },
    pendingGrant: {
      type: PendingGrantSchema,
      default: undefined,
    },
    missedTopics: [{ type: String }],
    results: [QuestionReviewSchema],
  },
  {
    timestamps: true,
  }
);

PuzzleAttemptSchema.index({ userId: 1, createdAt: -1 });
PuzzleAttemptSchema.index({ userId: 1, courseId: 1, status: 1 });
PuzzleAttemptSchema.index({ userId: 1, courseId: 1, lessonId: 1, createdAt: -1 });
PuzzleAttemptSchema.index({ userId: 1, courseId: 1, lessonId: 1, attempt: 1 }, { unique: true });
PuzzleAttemptSchema.index(
  { userId: 1, submissionKey: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionKey: { $type: 'string' } },
  }
);

module.exports = mongoose.model('PuzzleAttempt', PuzzleAttemptSchema);
