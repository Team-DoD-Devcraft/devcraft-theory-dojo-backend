function toCourseDto(courseDoc) {
  return {
    courseId: courseDoc.courseId,
    title: courseDoc.title,
    description: courseDoc.description || '',
    level: courseDoc.level,
    totalLessons: courseDoc.totalLessons || 0,
    category: courseDoc.category || 'Frontend Development',
  };
}

function toLessonDto(lessonDoc, nextLessonDoc = null) {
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
    kind: r.kind,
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
      captions: Array.isArray(lessonDoc.video.captions) ? lessonDoc.video.captions : [],
      markers: (lessonDoc.video.markers || []).map((m) => ({
        sec: m.sec,
        label: m.label,
        checkpoint: Boolean(m.checkpoint),
      })),
      // Explicitly omit answers and explanations from learner API responses
      checkpoints: (lessonDoc.video.checkpoints || []).map((cp) => ({
        sec: cp.sec,
        prompt: cp.prompt,
        label: cp.label || '',
        code: cp.code || '',
      })),
    };
  }

  const dto = {
    lessonId: lessonDoc.lessonId,
    courseId: lessonDoc.courseId,
    title: lessonDoc.title,
    level: lessonDoc.level,
    minutes: lessonDoc.minutes,
    order: lessonDoc.order,
    sections,
    keyTakeaway: lessonDoc.keyTakeaway || '',
    learningOutcomes: Array.isArray(lessonDoc.learningOutcomes) ? lessonDoc.learningOutcomes : [],
    resources,
    video,
  };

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

module.exports = {
  toCourseDto,
  toLessonDto,
  toPuzzleDto,
  toProgressDto,
};
