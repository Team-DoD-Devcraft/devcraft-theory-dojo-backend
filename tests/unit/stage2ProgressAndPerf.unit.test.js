const request = require('supertest');
const app = require('../../src/app');
const Course = require('../../src/models/Course');
const Lesson = require('../../src/models/Lesson');
const Progress = require('../../src/models/Progress');
const PuzzleAttempt = require('../../src/models/PuzzleAttempt');
const { getEnvConfig, getDefaultCourseId } = require('../../src/config/env');
const { schemas } = require('../../src/middleware/validate');
const { signDevToken } = require('../../src/utils/jwt');
const { ALL_THEORY_DOJO_ADMIN_PERMISSIONS } = require('../../scripts/printDevAdminToken');

function makeChain(items, single = false) {
  let list = [...items];
  const query = {
    sort() {
      return query;
    },
    skip(n) {
      list = list.slice(n);
      return query;
    },
    limit(n) {
      list = list.slice(0, n);
      return query;
    },
    select() {
      return query;
    },
    lean() {
      return query;
    },
    then(resolve, reject) {
      const val = single ? list[0] || null : list;
      return Promise.resolve(val).then(resolve, reject);
    },
  };
  return query;
}

describe('Theory Dojo Stage 2 — Unified History, Answer Review, Transcripts, Drafts & Summary Perf', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  it('should support configurable DEFAULT_COURSE_ID and DB_MAX_POOL_SIZE', () => {
    process.env.DEFAULT_COURSE_ID = 'mern-stack-mastery';
    process.env.DB_MAX_POOL_SIZE = '12';
    const cfg = getEnvConfig();
    expect(getDefaultCourseId()).toBe('mern-stack-mastery');
    expect(cfg.defaultCourseId).toBe('mern-stack-mastery');
    expect(cfg.dbMaxPoolSize).toBe(12);
  });

  it('should validate transcript segments and pdf/link resources while blocking unsafe URLs', () => {
    const validLesson = schemas.createLessonBody.safeParse({
      courseId: 'mern-stack-mastery',
      title: 'MongoDB Aggregation',
      level: 'Advanced',
      minutes: 8,
      order: 6,
      moduleId: 'mongodb',
      moduleTitle: 'Module 1: MongoDB',
      moduleOrder: 1,
      status: 'draft',
      resources: [
        {
          resourceId: 'notes-pdf-1',
          label: 'Cheat Sheet PDF',
          kind: 'pdf',
          url: 'https://cdn.devcraft.io/docs/mongo-agg.pdf',
        },
        {
          resourceId: 'docs-link-1',
          label: 'Official Docs',
          kind: 'link',
          url: 'https://www.mongodb.com/docs/manual/aggregation/',
        },
      ],
      transcript: {
        text: 'Aggregation pipelines transform documents across stages.',
        segments: [{ sec: 0, text: 'Stage 1 uses $match to filter early.' }],
      },
    });
    expect(validLesson.success).toBe(true);

    const badResource = schemas.createLessonBody.safeParse({
      courseId: 'mern-stack-mastery',
      title: 'Bad PDF Link',
      minutes: 5,
      order: 7,
      resources: [
        {
          resourceId: 'bad-pdf',
          label: 'Evil',
          kind: 'pdf',
          url: 'javascript:alert(1)',
        },
      ],
    });
    expect(badResource.success).toBe(false);
  });

  it('should serve lightweight summary lessons on ?view=summary and hide draft lessons from learners', async () => {
    const lessons = [
      {
        lessonId: 1,
        courseId: 'react-fundamentals',
        moduleId: 'react',
        moduleTitle: 'React Core',
        moduleOrder: 1,
        title: 'Published Lesson',
        level: 'Beginner',
        minutes: 3,
        order: 1,
        glyph: '</>',
        tone: 'primary',
        status: 'published',
        isArchived: false,
        sections: [{ sectionId: 's1', title: 'Heavy Section', body: 'Long body text' }],
        video: { title: 'Video', url: 'https://cdn.devcraft.io/v1.mp4', markers: [] },
      },
      {
        lessonId: 2,
        courseId: 'react-fundamentals',
        title: 'Draft Lesson',
        level: 'Intermediate',
        minutes: 5,
        order: 2,
        status: 'draft',
        isArchived: false,
        sections: [],
      },
    ];

    jest.spyOn(Course, 'exists').mockResolvedValue({ _id: 'c1' });
    jest.spyOn(Lesson, 'find').mockImplementation((filter = {}) => {
      const filtered = lessons.filter((l) => {
        if (filter.status?.$ne === 'draft' && l.status === 'draft') return false;
        if (filter.isArchived?.$ne === true && l.isArchived) return false;
        return true;
      });
      return makeChain(filtered);
    });
    jest.spyOn(Lesson, 'countDocuments').mockImplementation(async (filter = {}) => {
      return lessons.filter((l) => !(filter.status?.$ne === 'draft' && l.status === 'draft'))
        .length;
    });
    jest.spyOn(Lesson, 'findOne').mockImplementation((filter = {}) => {
      const hit = lessons.find(
        (l) =>
          l.lessonId === filter.lessonId &&
          !(filter.status?.$ne === 'draft' && l.status === 'draft')
      );
      return makeChain(hit ? [hit] : [], true);
    });

    const summaryRes = await request(app)
      .get('/api/lessons?courseId=react-fundamentals&view=summary')
      .expect(200);

    expect(summaryRes.body.data).toHaveLength(1);
    expect(summaryRes.body.data[0].title).toBe('Published Lesson');
    expect(summaryRes.body.data[0].sections).toBeUndefined();
    expect(summaryRes.body.data[0].video).toBeUndefined();

    // Draft lesson returns 404 to learners, 200 to admin
    await request(app).get('/api/lessons/2').expect(404);

    const adminToken = signDevToken({
      sub: 'admin-stage2',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const adminList = await request(app)
      .get('/api/lessons/admin?courseId=react-fundamentals')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminList.body.data).toHaveLength(2);
  });

  it('should deduplicate unified progress history (notes-only + puzzle attempts) and enforce owner-only attempt review', async () => {
    const ownerToken = signDevToken({
      sub: 'learner-owner-1',
      email: 'owner@devcraft.io',
      role: 'learner',
    });
    const otherToken = signDevToken({
      sub: 'learner-other-2',
      email: 'other@devcraft.io',
      role: 'learner',
    });

    const attemptObjectId = '507f1f77bcf86cd799439011';
    const attemptsData = [
      {
        _id: attemptObjectId,
        userId: 'learner-owner-1',
        courseId: 'react-fundamentals',
        lessonId: 1,
        attempt: 1,
        score: 1,
        total: 1,
        passed: true,
        xpAwarded: 75,
        status: 'completed',
        missedTopics: [],
        results: [
          {
            puzzleId: 101,
            topic: 'Components',
            userAnswer: 'function',
            correctAnswer: 'function',
            explanation: 'Components can be functions.',
            isCorrect: true,
          },
        ],
        createdAt: new Date('2026-12-20T10:00:00Z'),
      },
    ];
    const progressDoc = {
      userId: 'learner-owner-1',
      userEmail: 'owner@devcraft.io',
      courseId: 'react-fundamentals',
      completedLessons: [1, 2], // Lesson 1 has puzzle attempt + completion; Lesson 2 is notes/video-only completion
      currentLessonId: 3,
      streakDays: 2,
      totalXp: 125,
      solvedPuzzles: [101],
      weeklyActivity: [
        { day: 'M', active: true },
        { day: 'T', active: false },
        { day: 'W', active: false },
        { day: 'T', active: false },
        { day: 'F', active: false },
        { day: 'S', active: false },
        { day: 'S', active: false },
      ],
    };

    const lessonsData = [
      { lessonId: 1, title: 'Intro', order: 1, glyph: '<>', tone: 'success', isArchived: false },
      { lessonId: 2, title: 'JSX Notes', order: 2, glyph: '<>', tone: 'tip', isArchived: true },
      {
        lessonId: 3,
        title: 'Components',
        order: 3,
        glyph: 'JS',
        tone: 'violet',
        isArchived: false,
      },
    ];

    jest.spyOn(PuzzleAttempt, 'find').mockImplementation((filter = {}) => {
      if (filter.status === 'pending') return makeChain([]);
      return makeChain(attemptsData.filter((a) => a.userId === filter.userId));
    });
    jest.spyOn(Progress, 'findOne').mockResolvedValue(progressDoc);
    jest
      .spyOn(Course, 'findOne')
      .mockReturnValue(
        makeChain(
          [{ courseId: 'react-fundamentals', title: 'React Fundamentals', isArchived: false }],
          true
        )
      );
    jest.spyOn(Lesson, 'find').mockReturnValue(makeChain(lessonsData));

    const progressRes = await request(app)
      .get('/api/progress?courseId=react-fundamentals')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const history = progressRes.body.data.lessons;
    expect(history).toHaveLength(2);
    expect(history[0].id).toBe('1');
    expect(history[0].completed).toBe(true);
    expect(history[0].completionSource).toBe('both');
    expect(history[0].attempts[0].attemptId).toBe(attemptObjectId);
    expect(history[0].attempts[0].xpAwarded).toBe(75);

    expect(history[1].id).toBe('2');
    expect(history[1].completed).toBe(true);
    expect(history[1].completionSource).toBe('lesson');
    expect(history[1].archived).toBe(true);
    expect(history[1].attempts).toEqual([]);

    // Owner-checked attempt answer review
    jest.spyOn(PuzzleAttempt, 'findOne').mockImplementation((filter = {}) =>
      makeChain(
        attemptsData.filter((a) => String(a._id) === String(filter._id)),
        true
      )
    );
    jest.spyOn(Lesson, 'findOne').mockReturnValue(makeChain([lessonsData[0]], true));

    const reviewRes = await request(app)
      .get(`/api/progress/attempts/${attemptObjectId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(reviewRes.body.data.attemptId).toBe(attemptObjectId);
    expect(reviewRes.body.data.results[0].correctAnswer).toBe('function');

    await request(app)
      .get(`/api/progress/attempts/${attemptObjectId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);

    await request(app)
      .get('/api/progress/attempts/not-an-object-id')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);
  });

  test('catalogCache caches reads when enabled and clears cleanly on invalidation', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const {
        getOrSetCatalogCache,
        invalidateCatalogCache,
      } = require('../../src/utils/catalogCache');
      invalidateCatalogCache();
      let loads = 0;
      const loader = async () => {
        loads += 1;
        return { item: loads };
      };

      const first = await getOrSetCatalogCache('test:key', loader, 10000);
      const second = await getOrSetCatalogCache('test:key', loader, 10000);
      expect(first).toEqual({ item: 1 });
      expect(second).toEqual({ item: 1 });
      expect(loads).toBe(1);

      invalidateCatalogCache();
      const third = await getOrSetCatalogCache('test:key', loader, 10000);
      expect(third).toEqual({ item: 2 });
      expect(loads).toBe(2);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
