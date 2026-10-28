const mongoose = require('mongoose');

const PuzzleSubmissionSchema = new mongoose.Schema({
  puzzleId: { type: Number, required: true },
  submittedAnswer: { type: String, required: true },
  isCorrect: { type: Boolean, required: true },
  attemptCount: { type: Number, default: 1 },
  submittedAt: { type: Date, default: Date.now },
});

const ProgressSchema = new mongoose.Schema(
  {
    userEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: 'kaushalya@devcraft.io',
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
      default: 1,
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
    submissions: [PuzzleSubmissionSchema],
  },
  {
    timestamps: true,
  }
);

ProgressSchema.index({ userEmail: 1, courseId: 1 }, { unique: true });

module.exports = mongoose.model('Progress', ProgressSchema);
