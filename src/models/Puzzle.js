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
      default: 'react-fundamentals',
    },
    lessonId: {
      type: Number,
      required: true,
      default: 4,
    },
    order: {
      type: Number,
      default: 1,
    },
    topic: {
      type: String,
      required: true,
    },
    prompt: {
      type: String,
      required: true,
    },
    instruction: {
      type: String,
      required: true,
    },
    fileName: {
      type: String,
      default: 'Component.js',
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
  },
  {
    timestamps: true,
  }
);

PuzzleSchema.index({ courseId: 1, lessonId: 1, order: 1 });

module.exports = mongoose.model('Puzzle', PuzzleSchema);
