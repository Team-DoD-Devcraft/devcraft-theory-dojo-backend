const mongoose = require('mongoose');

const NoteSectionSchema = new mongoose.Schema(
  {
    sectionId: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    label: { type: String, default: '' },
    code: { type: String, default: '' },
  },
  { _id: false }
);

const ResourceSchema = new mongoose.Schema(
  {
    resourceId: { type: String, required: true },
    label: { type: String, required: true },
    kind: { type: String, enum: ['code', 'transcript', 'pdf', 'link'], default: 'code' },
    url: { type: String, default: '' },
  },
  { _id: false }
);

const TranscriptSegmentSchema = new mongoose.Schema(
  {
    sec: { type: Number, required: true },
    text: { type: String, required: true },
  },
  { _id: false }
);

const VideoMarkerSchema = new mongoose.Schema(
  {
    sec: { type: Number, required: true },
    label: { type: String, required: true },
    description: { type: String, default: '' },
    checkpoint: { type: Boolean, default: false },
  },
  { _id: false }
);

const CheckpointQuestionSchema = new mongoose.Schema(
  {
    sec: { type: Number, required: true },
    prompt: { type: String, required: true },
    label: { type: String, default: '' },
    code: { type: String, required: true },
    answers: [{ type: String, required: true }],
    explanation: { type: String, default: '' },
  },
  { _id: false }
);

const LessonSchema = new mongoose.Schema(
  {
    lessonId: {
      type: Number,
      required: true,
      unique: true,
    },
    courseId: {
      type: String,
      required: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    level: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: 'Beginner',
    },
    minutes: {
      type: Number,
      required: true,
      default: 5,
    },
    order: {
      type: Number,
      required: true,
    },
    moduleId: {
      type: String,
      trim: true,
      default: '',
    },
    moduleTitle: {
      type: String,
      trim: true,
      default: '',
    },
    moduleOrder: {
      type: Number,
      default: 1,
    },
    glyph: {
      type: String,
      default: '</>',
    },
    tone: {
      type: String,
      enum: ['primary', 'tip', 'violet', 'success'],
      default: 'primary',
    },
    sections: [NoteSectionSchema],
    keyTakeaway: {
      type: String,
      default: '',
    },
    learningOutcomes: [{ type: String }],
    resources: [ResourceSchema],
    transcript: {
      text: {
        type: String,
        default: '',
      },
      segments: [TranscriptSegmentSchema],
    },
    video: {
      title: {
        type: String,
        default: '',
      },
      url: {
        type: String,
        default: '',
      },
      durationSeconds: {
        type: Number,
        default: 0,
      },
      startSec: {
        type: Number,
        default: 0,
      },
      caption: {
        type: String,
        default: '',
      },
      code: {
        type: String,
        default: '',
      },
      captions: [{ type: String }],
      provider: {
        type: String,
        enum: ['cloudinary', 's3', 'youtube', 'vimeo', 'cdn'],
        default: 'cdn',
      },
      thumbnailUrl: {
        type: String,
        default: '',
      },
      markers: [VideoMarkerSchema],
      checkpoints: [CheckpointQuestionSchema],
    },
    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'published',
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

LessonSchema.index({ courseId: 1, order: 1 });
LessonSchema.index({ courseId: 1, isArchived: 1, order: 1 });
LessonSchema.index({ courseId: 1, status: 1, isArchived: 1, order: 1, lessonId: 1 });

module.exports = mongoose.model('Lesson', LessonSchema);
