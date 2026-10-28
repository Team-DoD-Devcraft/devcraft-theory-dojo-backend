const mongoose = require('mongoose');

const NoteSectionSchema = new mongoose.Schema({
  sectionId: { type: String, required: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  label: { type: String, default: '' },
  code: { type: String, default: '' },
});

const ResourceSchema = new mongoose.Schema({
  resourceId: { type: String, required: true },
  label: { type: String, required: true },
  kind: { type: String, enum: ['code', 'transcript', 'slides', 'link'], default: 'code' },
  url: { type: String, default: '' },
});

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
      ref: 'Course',
    },
    title: {
      type: String,
      required: true,
      trim: true,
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
    sections: [NoteSectionSchema],
    resources: [ResourceSchema],
    videoUrl: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Lesson', LessonSchema);
