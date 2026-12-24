const mongoose = require('mongoose');

const CourseSchema = new mongoose.Schema(
  {
    courseId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    level: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: 'Beginner',
    },
    totalLessons: {
      type: Number,
      default: 0,
    },
    category: {
      type: String,
      default: 'Frontend Development',
      trim: true,
    },
    icon: {
      type: String,
      default: 'CodeXml',
      trim: true,
    },
    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'published',
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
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

CourseSchema.index({ isArchived: 1, status: 1, createdAt: 1 });

module.exports = mongoose.model('Course', CourseSchema);
