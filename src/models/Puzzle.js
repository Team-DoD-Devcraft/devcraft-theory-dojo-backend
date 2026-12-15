const mongoose = require('mongoose');

const PuzzleSchema = new mongoose.Schema(
  {
    puzzleId: {
      type: Number,
      required: true,
      unique: true,
    },
    courseId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    lessonId: {
      type: Number,
      required: true,
    },
    order: {
      type: Number,
      default: 1,
    },
    topic: {
      type: String,
      required: true,
      trim: true,
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
    },
    instruction: {
      type: String,
      required: true,
      trim: true,
    },
    fileName: {
      type: String,
      default: 'Component.js',
      trim: true,
    },
    code: {
      type: String,
      required: true,
    },
    answers: [
      {
        type: String,
        required: true,
      },
    ],
    hint: {
      type: String,
      default: '',
    },
    explanation: {
      type: String,
      default: '',
    },
    xpReward: {
      type: Number,
      default: 25,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

PuzzleSchema.index({ courseId: 1, lessonId: 1, order: 1 });
PuzzleSchema.index({ courseId: 1, lessonId: 1, isArchived: 1, order: 1 });

module.exports = mongoose.model('Puzzle', PuzzleSchema);
