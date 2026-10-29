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

const VideoMarkerSchema = new mongoose.Schema({
  time: { type: Number, required: true }, // timestamp in seconds
  label: { type: String, required: true }, // e.g. "What are props?"
  description: { type: String, default: '' },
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
    // Enterprise Video Metadata (Cloudinary / S3 / CDN stream)
    video: {
      url: {
        type: String,
        default: 'https://res.cloudinary.com/devcraft-cdn/video/upload/v1/react-components-props.mp4',
      },
      durationSeconds: {
        type: Number,
        default: 480,
      },
      provider: {
        type: String,
        enum: ['cloudinary', 's3', 'youtube', 'vimeo', 'cdn'],
        default: 'cloudinary',
      },
      thumbnailUrl: {
        type: String,
        default: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?q=80&w=600&auto=format&fit=crop',
      },
      markers: [VideoMarkerSchema],
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Lesson', LessonSchema);
