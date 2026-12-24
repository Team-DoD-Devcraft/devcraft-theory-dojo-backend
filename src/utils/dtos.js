const { hasPermission } = require('../middleware/auth');

function parsePagination(query = {}) {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 50;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

function formatPaginatedResponse(data, page, limit, total) {
  return {
    success: true,
    count: data.length,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
    data,
  };
}

function toCourseDto(courseDoc, activeTotalLessons) {
  return {
    courseId: courseDoc.courseId,
    title: courseDoc.title,
    description: courseDoc.description || '',
    level: courseDoc.level,
    totalLessons:
      typeof activeTotalLessons === 'number' ? activeTotalLessons : courseDoc.totalLessons || 0,
    category: courseDoc.category || 'Frontend Development',
    icon: courseDoc.icon || 'CodeXml',
    status: courseDoc.status || 'published',
  };
}

function toAdminCourseDto(courseDoc, activeTotalLessons) {
  return {
    ...toCourseDto(courseDoc, activeTotalLessons),
    isArchived: Boolean(courseDoc.isArchived),
    archivedAt: courseDoc.archivedAt || null,
    createdAt: courseDoc.createdAt || null,
    updatedAt: courseDoc.updatedAt || null,
  };
}

function toLessonSummaryDto(lessonDoc) {
  return {
    lessonId: lessonDoc.lessonId,
    courseId: lessonDoc.courseId,
    moduleId: lessonDoc.moduleId || '',
    moduleTitle: lessonDoc.moduleTitle || '',
    moduleOrder: lessonDoc.moduleOrder ?? 1,
    title: lessonDoc.title,
    level: lessonDoc.level,
    minutes: lessonDoc.minutes,
    order: lessonDoc.order,
    glyph: lessonDoc.glyph || '</>',
    tone: lessonDoc.tone || 'primary',
    status: lessonDoc.status || 'published',
  };
}

function buildLessonBaseDto(lessonDoc, { includeSecrets = false } = {}) {
  const sections = (lessonDoc.sections || []).map((s) => ({
    sectionId: s.sectionId,
    title: s.title,
    body: s.body,
    label: s.label || '',
    code: s.code || '',
  }));

  const resources = (lessonDoc.resources || []).map((r) => ({
    resourceId: r.resourceId,
    label: r.label,
    kind: r.kind || 'code',
    url: r.url || '',
  }));

  let video;
  if (lessonDoc.video) {
    video = {
      title: lessonDoc.video.title || '',
      url: lessonDoc.video.url || '',
      durationSeconds: lessonDoc.video.durationSeconds || 0,
      startSec: lessonDoc.video.startSec || 0,
      caption: lessonDoc.video.caption || '',
      code: lessonDoc.video.code || '',
      captions: Array.isArray(lessonDoc.video.captions) ? [...lessonDoc.video.captions] : [],
      provider: lessonDoc.video.provider || 'cdn',
      thumbnailUrl: lessonDoc.video.thumbnailUrl || '',
      markers: (lessonDoc.video.markers || []).map((m) => ({
        sec: m.sec,
        label: m.label,
        description: m.description || '',
        checkpoint: Boolean(m.checkpoint),
      })),
      checkpoints: (lessonDoc.video.checkpoints || []).map((cp) => {
        const baseCheckpoint = {
          sec: cp.sec,
          prompt: cp.prompt,
          label: cp.label || '',
          code: cp.code || '',
        };
        if (includeSecrets) {
          return {
            ...baseCheckpoint,
            answers: Array.isArray(cp.answers) ? [...cp.answers] : [],
            explanation: cp.explanation || '',
          };
        }
        return baseCheckpoint;
      }),
    };
  }

  const transcript = lessonDoc.transcript
    ? {
        text: lessonDoc.transcript.text || '',
        segments: Array.isArray(lessonDoc.transcript.segments)
          ? lessonDoc.transcript.segments.map((seg) => ({
              sec: seg.sec,
              text: seg.text,
            }))
          : [],
      }
    : undefined;

  return {
    lessonId: lessonDoc.lessonId,
    courseId: lessonDoc.courseId,
    moduleId: lessonDoc.moduleId || '',
    moduleTitle: lessonDoc.moduleTitle || '',
    moduleOrder: lessonDoc.moduleOrder ?? 1,
    title: lessonDoc.title,
    level: lessonDoc.level,
    minutes: lessonDoc.minutes,
    order: lessonDoc.order,
    glyph: lessonDoc.glyph || '</>',
    tone: lessonDoc.tone || 'primary',
    status: lessonDoc.status || 'published',
    sections,
    keyTakeaway: lessonDoc.keyTakeaway || '',
    learningOutcomes: Array.isArray(lessonDoc.learningOutcomes)
      ? [...lessonDoc.learningOutcomes]
      : [],
    resources,
    ...(transcript ? { transcript } : {}),
    video,
  };
}

function toLessonDto(lessonDoc, nextLessonDoc = null) {
  const dto = buildLessonBaseDto(lessonDoc, { includeSecrets: false });

  if (nextLessonDoc !== undefined && nextLessonDoc !== null) {
    dto.nextLesson = {
      lessonId: nextLessonDoc.lessonId,
      title: nextLessonDoc.title,
      minutes: nextLessonDoc.minutes,
      order: nextLessonDoc.order,
    };
  } else if (nextLessonDoc === null) {
    dto.nextLesson = null;
  }

  return dto;
}

function toAdminLessonDto(lessonDoc) {
  return {
    ...buildLessonBaseDto(lessonDoc, { includeSecrets: true }),
    isArchived: Boolean(lessonDoc.isArchived),
    archivedAt: lessonDoc.archivedAt || null,
    createdAt: lessonDoc.createdAt || null,
    updatedAt: lessonDoc.updatedAt || null,
  };
}

function toLessonMutationDto(lessonDoc, user) {
  const canReadSecrets = hasPermission(user, 'lesson:read:admin');
  return {
    ...buildLessonBaseDto(lessonDoc, { includeSecrets: canReadSecrets }),
    isArchived: Boolean(lessonDoc.isArchived),
    archivedAt: lessonDoc.archivedAt || null,
    createdAt: lessonDoc.createdAt || null,
    updatedAt: lessonDoc.updatedAt || null,
  };
}

function toPuzzleDto(puzzleDoc) {
  // Explicitly omit answers and explanation from pre-submission learner responses
  return {
    puzzleId: puzzleDoc.puzzleId,
    courseId: puzzleDoc.courseId,
    lessonId: puzzleDoc.lessonId,
    order: puzzleDoc.order,
    topic: puzzleDoc.topic,
    prompt: puzzleDoc.prompt,
    instruction: puzzleDoc.instruction,
    fileName: puzzleDoc.fileName,
    code: puzzleDoc.code,
    hint: puzzleDoc.hint || '',
    xpReward: puzzleDoc.xpReward || 25,
  };
}

function toAdminPuzzleDto(puzzleDoc) {
  return {
    ...toPuzzleDto(puzzleDoc),
    answers: Array.isArray(puzzleDoc.answers) ? [...puzzleDoc.answers] : [],
    explanation: puzzleDoc.explanation || '',
    isArchived: Boolean(puzzleDoc.isArchived),
    archivedAt: puzzleDoc.archivedAt || null,
    createdAt: puzzleDoc.createdAt || null,
    updatedAt: puzzleDoc.updatedAt || null,
  };
}

function toPuzzleMutationDto(puzzleDoc, user) {
  const base = {
    ...toPuzzleDto(puzzleDoc),
    isArchived: Boolean(puzzleDoc.isArchived),
    archivedAt: puzzleDoc.archivedAt || null,
    createdAt: puzzleDoc.createdAt || null,
    updatedAt: puzzleDoc.updatedAt || null,
  };

  if (hasPermission(user, 'puzzle:read:admin')) {
    return {
      ...base,
      answers: Array.isArray(puzzleDoc.answers) ? [...puzzleDoc.answers] : [],
      explanation: puzzleDoc.explanation || '',
    };
  }

  return base;
}

function toProgressDto({ progress, courseId, defaultWeek, insight, progressLessons }) {
  return {
    userId: progress.userId,
    userEmail: progress.userEmail,
    courseId,
    completedLessons: progress.completedLessons || [],
    currentLessonId: progress.currentLessonId || 1,
    totalXp: progress.totalXp || 0,
    solvedPuzzles: progress.solvedPuzzles || [],
    stats: {
      lessonsCompleted: (progress.completedLessons || []).length,
      streakDays: progress.streakDays || 0,
      week:
        Array.isArray(progress.weeklyActivity) && progress.weeklyActivity.length === 7
          ? progress.weeklyActivity
          : defaultWeek(),
    },
    insight,
    lessons: progressLessons,
  };
}

function toAttemptReviewDto(attemptDoc, courseDoc, lessonDoc) {
  return {
    attemptId: String(attemptDoc._id),
    courseId: attemptDoc.courseId,
    courseTitle: courseDoc?.title || attemptDoc.courseId,
    lessonId: attemptDoc.lessonId,
    lessonTitle: lessonDoc?.title || `Lesson ${attemptDoc.lessonId}`,
    attempt: attemptDoc.attempt,
    score: attemptDoc.score,
    total: attemptDoc.total,
    passed: Boolean(attemptDoc.passed),
    xpAwarded: attemptDoc.xpAwarded || 0,
    missedTopics: Array.isArray(attemptDoc.missedTopics) ? [...attemptDoc.missedTopics] : [],
    results: Array.isArray(attemptDoc.results)
      ? attemptDoc.results.map((item) => ({
          puzzleId: item.puzzleId,
          topic: item.topic || '',
          userAnswer: item.userAnswer || '',
          correctAnswer: item.correctAnswer || '',
          explanation: item.explanation || '',
          isCorrect: Boolean(item.isCorrect),
        }))
      : [],
    archived: Boolean(courseDoc?.isArchived || lessonDoc?.isArchived),
    createdAt: attemptDoc.createdAt || null,
  };
}

module.exports = {
  parsePagination,
  formatPaginatedResponse,
  toCourseDto,
  toAdminCourseDto,
  toLessonSummaryDto,
  toLessonDto,
  toAdminLessonDto,
  toLessonMutationDto,
  toPuzzleDto,
  toAdminPuzzleDto,
  toPuzzleMutationDto,
  toProgressDto,
  toAttemptReviewDto,
};
