const request = require('supertest');
const app = require('../../src/app');
const Course = require('../../src/models/Course');
const Lesson = require('../../src/models/Lesson');
const Puzzle = require('../../src/models/Puzzle');
const Progress = require('../../src/models/Progress');
const PuzzleAttempt = require('../../src/models/PuzzleAttempt');
const { Counter, allocateNextId } = require('../../src/models/Counter');
const { signDevToken } = require('../../src/utils/jwt');
const { ALL_THEORY_DOJO_ADMIN_PERMISSIONS } = require('../../scripts/printDevAdminToken');

function matchesFilter(doc, filter = {}) {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$or') {
      if (!condition.some((subFilter) => matchesFilter(doc, subFilter))) {
        return false;
      }
      continue;
    }

    const val = doc[key];
    if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
      if ('$ne' in condition && val === condition.$ne) return false;
      if ('$in' in condition && !condition.$in.includes(val)) return false;
      if ('$nin' in condition && condition.$nin.includes(val)) return false;
      if ('$gt' in condition && !(val > condition.$gt)) return false;
      if ('$exists' in condition && (val !== undefined) !== condition.$exists) return false;
    } else if (val !== condition) {
      return false;
    }
  }
  return true;
}

function makeChainableQuery(items, isSingle = false) {
  let list = [...items];

  const query = {
    sort(spec = {}) {
      const entries = Object.entries(spec);
      list.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field];
          const bv = b[field];
          if (av < bv) return -1 * dir;
          if (av > bv) return 1 * dir;
        }
        return 0;
      });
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
    then(resolve, reject) {
      const result = isSingle ? list[0] || null : list;
      return Promise.resolve(result).then(resolve, reject);
    },
  };

  return query;
}

function attachSave(record) {
  if (!record.save) {
    Object.defineProperty(record, 'save', {
      value: async function save() {
        record.updatedAt = new Date();
        return record;
      },
      enumerable: false,
      configurable: true,
    });
  }
  return record;
}

describe('Theory Dojo PR 1 — Content Lifecycle, Admin CRUD, Permissions & Counters (Supertest)', () => {
  const originalEnv = { ...process.env };
  let store;

  function mintToken({
    sub = 'user-learner-1',
    email = 'learner@devcraft.io',
    role = 'learner',
    permissions = [],
  } = {}) {
    return signDevToken({ sub, email, name: 'Test User', role, permissions });
  }

  beforeEach(() => {
    store = {
      courses: [],
      lessons: [],
      puzzles: [],
      counters: new Map(),
      progresses: [],
      attempts: [],
    };

    jest.spyOn(Counter, 'findOne').mockImplementation(async (filter = {}) => {
      const id = filter._id;
      if (!store.counters.has(id)) return null;
      return { _id: id, seq: store.counters.get(id) };
    });

    jest.spyOn(Counter, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const id = filter._id;
      const current = store.counters.get(id) || 0;
      if (filter.seq?.$lt !== undefined && current >= filter.seq.$lt) {
        return null;
      }
      let next = current;
      if (update.$max && typeof update.$max.seq === 'number') {
        next = Math.max(current, update.$max.seq);
      }
      if (update.$inc && typeof update.$inc.seq === 'number') {
        next = current + update.$inc.seq;
      }
      store.counters.set(id, next);
      return { _id: id, seq: next };
    });

    jest.spyOn(Counter, 'updateOne').mockImplementation(async (filter, update) => {
      const id = filter._id;
      const current = store.counters.get(id) || 0;
      if (update.$max && typeof update.$max.seq === 'number') {
        store.counters.set(id, Math.max(current, update.$max.seq));
      }
      return { modifiedCount: 1 };
    });

    jest
      .spyOn(Course, 'find')
      .mockImplementation((filter = {}) =>
        makeChainableQuery(store.courses.filter((c) => matchesFilter(c, filter)))
      );
    jest
      .spyOn(Course, 'countDocuments')
      .mockImplementation(
        async (filter = {}) => store.courses.filter((c) => matchesFilter(c, filter)).length
      );
    jest.spyOn(Course, 'findOne').mockImplementation((filter = {}) =>
      makeChainableQuery(
        store.courses.filter((c) => matchesFilter(c, filter)),
        true
      )
    );
    jest.spyOn(Course, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.courses.find((c) => matchesFilter(c, filter));
      return match ? { _id: match._id } : null;
    });
    jest.spyOn(Course, 'create').mockImplementation(async (payload) => {
      if (store.courses.some((c) => c.courseId === payload.courseId)) {
        const dup = new Error(
          'E11000 duplicate key error collection: devcraft_theory_dojo.courses index: courseId_1'
        );
        dup.code = 11000;
        throw dup;
      }
      const doc = attachSave({
        _id: `course-${store.courses.length + 1}`,
        description: '',
        level: 'Beginner',
        totalLessons: 0,
        category: 'Frontend Development',
        icon: 'CodeXml',
        isArchived: false,
        archivedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      });
      store.courses.push(doc);
      return doc;
    });
    jest.spyOn(Course, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const doc = store.courses.find((c) => matchesFilter(c, filter));
      if (!doc) return null;
      if (update.$set) Object.assign(doc, update.$set, { updatedAt: new Date() });
      return doc;
    });

    jest.spyOn(Lesson, 'aggregate').mockImplementation(async (pipeline) => {
      const matchStage = pipeline.find((s) => s.$match)?.$match || {};
      const matched = store.lessons.filter((l) => matchesFilter(l, matchStage));
      const counts = new Map();
      for (const l of matched) {
        counts.set(l.courseId, (counts.get(l.courseId) || 0) + 1);
      }
      return Array.from(counts.entries()).map(([courseId, count]) => ({ _id: courseId, count }));
    });
    jest
      .spyOn(Lesson, 'find')
      .mockImplementation((filter = {}) =>
        makeChainableQuery(store.lessons.filter((l) => matchesFilter(l, filter)))
      );
    jest
      .spyOn(Lesson, 'countDocuments')
      .mockImplementation(
        async (filter = {}) => store.lessons.filter((l) => matchesFilter(l, filter)).length
      );
    jest.spyOn(Lesson, 'findOne').mockImplementation((filter = {}) =>
      makeChainableQuery(
        store.lessons.filter((l) => matchesFilter(l, filter)),
        true
      )
    );
    jest.spyOn(Lesson, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.lessons.find((l) => matchesFilter(l, filter));
      return match ? { _id: match._id } : null;
    });
    jest.spyOn(Lesson, 'create').mockImplementation(async (payload) => {
      if (store.lessons.some((l) => l.lessonId === payload.lessonId)) {
        const dup = new Error(
          'E11000 duplicate key error collection: devcraft_theory_dojo.lessons index: lessonId_1'
        );
        dup.code = 11000;
        throw dup;
      }
      const doc = attachSave({
        _id: `lesson-${store.lessons.length + 1}`,
        level: 'Beginner',
        glyph: '</>',
        tone: 'primary',
        sections: [],
        keyTakeaway: '',
        learningOutcomes: [],
        resources: [],
        isArchived: false,
        archivedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      });
      store.lessons.push(doc);
      return doc;
    });
    jest.spyOn(Lesson, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const doc = store.lessons.find((l) => matchesFilter(l, filter));
      if (!doc) return null;
      if (update.$set) Object.assign(doc, update.$set, { updatedAt: new Date() });
      return doc;
    });

    jest
      .spyOn(Puzzle, 'find')
      .mockImplementation((filter = {}) =>
        makeChainableQuery(store.puzzles.filter((p) => matchesFilter(p, filter)))
      );
    jest
      .spyOn(Puzzle, 'countDocuments')
      .mockImplementation(
        async (filter = {}) => store.puzzles.filter((p) => matchesFilter(p, filter)).length
      );
    jest.spyOn(Puzzle, 'findOne').mockImplementation((filter = {}) =>
      makeChainableQuery(
        store.puzzles.filter((p) => matchesFilter(p, filter)),
        true
      )
    );
    jest.spyOn(Puzzle, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.puzzles.find((p) => matchesFilter(p, filter));
      return match ? { _id: match._id } : null;
    });
    jest.spyOn(Puzzle, 'create').mockImplementation(async (payload) => {
      if (store.puzzles.some((p) => p.puzzleId === payload.puzzleId)) {
        const dup = new Error(
          'E11000 duplicate key error collection: devcraft_theory_dojo.puzzles index: puzzleId_1'
        );
        dup.code = 11000;
        throw dup;
      }
      const doc = attachSave({
        _id: `puzzle-${store.puzzles.length + 1}`,
        isArchived: false,
        archivedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      });
      store.puzzles.push(doc);
      return doc;
    });
    jest.spyOn(Puzzle, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const doc = store.puzzles.find((p) => matchesFilter(p, filter));
      if (!doc) return null;
      if (update.$set) Object.assign(doc, update.$set, { updatedAt: new Date() });
      return doc;
    });

    jest.spyOn(Progress, 'findOne').mockImplementation(async (filter = {}) => {
      return store.progresses.find((p) => matchesFilter(p, filter)) || null;
    });
    jest.spyOn(Progress, 'create').mockImplementation(async (payload) => {
      const doc = attachSave({ ...payload });
      store.progresses.push(doc);
      return doc;
    });
    jest.spyOn(Progress, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    jest
      .spyOn(Progress, 'findOneAndUpdate')
      .mockImplementation(async (filter, update, options = {}) => {
        let doc = store.progresses.find((p) => {
          if (filter.solvedPuzzles?.$ne) {
            return (
              p.userId === filter.userId &&
              p.courseId === filter.courseId &&
              !p.solvedPuzzles.includes(filter.solvedPuzzles.$ne)
            );
          }
          if (filter.completedLessons?.$ne) {
            return (
              p.userId === filter.userId &&
              p.courseId === filter.courseId &&
              !p.completedLessons.includes(filter.completedLessons.$ne)
            );
          }
          return matchesFilter(p, filter);
        });

        if (!doc) {
          if (!options.upsert) return null;
          doc = attachSave({
            ...(update.$setOnInsert || {}),
          });
          store.progresses.push(doc);
        }

        if (update.$set) Object.assign(doc, update.$set);
        if (update.$addToSet?.solvedPuzzles) {
          doc.solvedPuzzles.push(update.$addToSet.solvedPuzzles);
        }
        if (update.$addToSet?.completedLessons) {
          doc.completedLessons.push(update.$addToSet.completedLessons);
        }
        if (update.$inc?.totalXp) doc.totalXp += update.$inc.totalXp;
        if (update.$inc?.streakDays) doc.streakDays += update.$inc.streakDays;
        if (update.$max?.currentLessonId) {
          doc.currentLessonId = Math.max(doc.currentLessonId || 1, update.$max.currentLessonId);
        }
        return doc;
      });

    jest
      .spyOn(PuzzleAttempt, 'countDocuments')
      .mockImplementation(
        async (filter = {}) => store.attempts.filter((a) => matchesFilter(a, filter)).length
      );
    jest.spyOn(PuzzleAttempt, 'create').mockImplementation(async (payload) => {
      const doc = {
        _id: `attempt-${store.attempts.length + 1}`,
        createdAt: new Date(),
        ...payload,
      };
      store.attempts.push(doc);
      return doc;
    });
    jest
      .spyOn(PuzzleAttempt, 'find')
      .mockImplementation((filter = {}) =>
        makeChainableQuery(store.attempts.filter((a) => matchesFilter(a, filter)))
      );
    jest.spyOn(PuzzleAttempt, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.attempts.find((a) => matchesFilter(a, filter));
      return match ? { _id: match._id } : null;
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('should disable POST /api/auth/session in both staging and production and forbid privilege injection', async () => {
    for (const envName of ['staging', 'production']) {
      process.env.NODE_ENV = envName;
      const res = await request(app).post('/api/auth/session').send({ email: 'any@devcraft.io' });
      expect(res.statusCode).toBe(404);
    }

    process.env.NODE_ENV = 'test';
    const escalateAttempt = await request(app)
      .post('/api/auth/session')
      .send({ email: 'learner@devcraft.io', role: 'admin', permissions: ['course:create'] });
    expect(escalateAttempt.statusCode).toBe(400);
  });

  it('should enforce separated read, create, update, and archive permissions across Admin endpoints', async () => {
    const adminAll = mintToken({
      sub: 'admin-root',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const readOnlyAdmin = mintToken({
      sub: 'auditor-1',
      email: 'auditor@devcraft.io',
      role: 'admin',
      permissions: ['course:read:admin', 'lesson:read:admin', 'puzzle:read:admin'],
    });
    const updateOnlyAdmin = mintToken({
      sub: 'editor-1',
      email: 'editor@devcraft.io',
      role: 'admin',
      permissions: ['course:update', 'lesson:update', 'puzzle:update'],
    });
    const learnerToken = mintToken();

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminAll}`)
      .send({ courseId: 'ts-basics', title: 'TypeScript Basics' })
      .expect(201);

    // Read-only admin can view /admin catalog, but cannot create, update, or archive
    await request(app)
      .get('/api/courses/admin')
      .set('Authorization', `Bearer ${readOnlyAdmin}`)
      .expect(200);
    await request(app)
      .put('/api/courses/ts-basics')
      .set('Authorization', `Bearer ${readOnlyAdmin}`)
      .send({ title: 'Unauthorized Edit' })
      .expect(403);
    await request(app)
      .patch('/api/courses/ts-basics/archive')
      .set('Authorization', `Bearer ${readOnlyAdmin}`)
      .expect(403);

    // Update-only admin can PUT, but cannot read /admin DTOs or archive
    await request(app)
      .put('/api/courses/ts-basics')
      .set('Authorization', `Bearer ${updateOnlyAdmin}`)
      .send({ title: 'TypeScript Fundamentals' })
      .expect(200);
    await request(app)
      .get('/api/courses/admin')
      .set('Authorization', `Bearer ${updateOnlyAdmin}`)
      .expect(403);
    await request(app)
      .patch('/api/courses/ts-basics/archive')
      .set('Authorization', `Bearer ${updateOnlyAdmin}`)
      .expect(403);

    // Learner gets 403 on admin routes, and hard DELETE endpoints do not exist
    await request(app)
      .get('/api/courses/admin')
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(403);
    await request(app)
      .delete('/api/courses/ts-basics')
      .set('Authorization', `Bearer ${adminAll}`)
      .expect(404);
  });

  it('should auto-allocate sequential IDs via Counter, retry E11000 counter collisions, and map duplicate courseId to 409 without schema leaks', async () => {
    const adminToken = mintToken({
      sub: 'admin-1',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'TypeScript Basics' })
      .expect(201);

    const dupCourseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'Duplicate' });
    expect(dupCourseRes.statusCode).toBe(409);
    expect(dupCourseRes.body.message).toBe('Resource with this identifier already exists.');
    expect(dupCourseRes.body.message).not.toMatch(/devcraft_theory_dojo/);

    // Seed an existing lesson with lessonId 8 to verify floor sync + auto-allocation -> 9
    store.lessons.push(
      attachSave({
        _id: 'seed-l8',
        lessonId: 8,
        courseId: 'ts-basics',
        title: 'Existing Lesson 8',
        level: 'Beginner',
        minutes: 5,
        order: 1,
        sections: [],
        resources: [],
        isArchived: false,
        archivedAt: null,
      })
    );

    const createdLesson = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: 'ts-basics',
        title: 'Type Annotations',
        minutes: 7,
        order: 2,
        resources: [
          {
            resourceId: 'ts-handbook',
            label: 'TS Handbook',
            kind: 'transcript',
            url: 'https://www.typescriptlang.org/docs/',
          },
        ],
        video: {
          title: 'Intro to Types',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          durationSeconds: 45,
          provider: 'youtube',
          checkpoints: [
            {
              sec: 12,
              prompt: 'Annotate string variable',
              code: 'const name: __BLANK__ = "Ada";',
              answers: ['string'],
              explanation: 'Use lowercase string primitive type in TypeScript.',
            },
          ],
        },
      });
    expect(createdLesson.statusCode).toBe(201);
    expect(createdLesson.body.data.lessonId).toBe(9);
    expect(createdLesson.body.data.video.markers).toEqual([
      { sec: 12, label: 'Checkpoint', description: '', checkpoint: true },
    ]);
    // Admin response preserves checkpoint answers & explanation
    expect(createdLesson.body.data.video.checkpoints[0].answers).toEqual(['string']);

    // Learner response strips checkpoint answers & explanation while keeping resource URL
    const learnerLesson = await request(app).get('/api/lessons/9').expect(200);
    expect(learnerLesson.body.data.resources[0].url).toBe('https://www.typescriptlang.org/docs/');
    expect(learnerLesson.body.data.video.checkpoints[0].answers).toBeUndefined();
    expect(learnerLesson.body.data.video.checkpoints[0].explanation).toBeUndefined();

    // Puzzle creation verifies parent lesson belongs to courseId and auto-allocates puzzleId
    await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: 'non-existent-course',
        lessonId: 9,
        topic: 'Types',
        prompt: 'Fill type',
        instruction: 'Use string',
        code: 'let s: __BLANK__;',
        answers: ['string'],
      })
      .expect(404);

    const createdPuzzle = await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: 'ts-basics',
        lessonId: 9,
        topic: 'Types',
        prompt: 'Fill type',
        instruction: 'Use string',
        code: 'let s: __BLANK__;',
        answers: ['string'],
        explanation: 'Primitive string type.',
      });
    expect(createdPuzzle.statusCode).toBe(201);
    expect(createdPuzzle.body.data.puzzleId).toBe(1);
    expect(createdPuzzle.body.data.answers).toEqual(['string']);

    const learnerPuzzle = await request(app).get('/api/puzzles/1').expect(200);
    expect(learnerPuzzle.body.data.answers).toBeUndefined();
    expect(learnerPuzzle.body.data.explanation).toBeUndefined();

    // Verify Counter E11000 upsert race retry path
    let threwOnce = false;
    Counter.findOneAndUpdate.mockImplementationOnce(async () => {
      if (!threwOnce) {
        threwOnce = true;
        const err = new Error('E11000 duplicate counter upsert');
        err.code = 11000;
        throw err;
      }
      return { _id: 'puzzleId', seq: 2 };
    });
    const nextAllocated = await allocateNextId('puzzleId', 1);
    expect(nextAllocated).toBe(2);

    // Verify Counter safe integer upper-bound guard
    await expect(allocateNextId('puzzleId', Number.MAX_SAFE_INTEGER)).rejects.toThrow(
      /exhausted safe integer bound/
    );
  });

  it('should block cross-course lesson moves when dependent puzzles exist and advance currentLessonId by active order', async () => {
    const adminToken = mintToken({
      sub: 'admin-1',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const learnerToken = mintToken({
      sub: 'learner-order-1',
      email: 'order@devcraft.io',
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'course-a', title: 'Course A' })
      .expect(201);
    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'course-b', title: 'Course B' })
      .expect(201);

    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: 1, courseId: 'course-a', title: 'Lesson 1', minutes: 5, order: 1 })
      .expect(201);
    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: 2, courseId: 'course-a', title: 'Lesson 2', minutes: 5, order: 2 })
      .expect(201);
    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: 3, courseId: 'course-a', title: 'Lesson 3', minutes: 5, order: 3 })
      .expect(201);

    await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        puzzleId: 500,
        courseId: 'course-a',
        lessonId: 2,
        topic: 'Scope',
        prompt: 'Declare const',
        instruction: 'Use const',
        code: '__BLANK__ x = 1;',
        answers: ['const'],
      })
      .expect(201);

    // Moving Lesson 2 to course-b is rejected with 409 because Puzzle 500 depends on it
    await request(app)
      .put('/api/lessons/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'course-b' })
      .expect(409);

    // Title-only update on Lesson 2 still succeeds cleanly
    await request(app)
      .put('/api/lessons/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Lesson 2 Updated' })
      .expect(200);

    // Archive Lesson 1 (active count becomes 2), then complete Lesson 2 -> nextLessonId must be 3 (not 2!)
    await request(app)
      .patch('/api/lessons/1/archive')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const completed = await request(app)
      .post('/api/progress/complete-lesson')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: 'course-a', lessonId: 2 })
      .expect(200);
    expect(completed.body.data.currentLessonId).toBe(3);
  });

  it('should enforce non-destructive parent-child archive & restore semantics while preserving historical learner progress', async () => {
    const adminToken = mintToken({
      sub: 'admin-1',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const learnerToken = mintToken({
      sub: 'learner-immutable-uuid-1',
      email: 'student@devcraft.io',
    });

    // 1. Create Course + Lesson 10 (published) + Lesson 11 (draft, will be individually archived)
    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'TypeScript Basics' })
      .expect(201);

    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        lessonId: 10,
        courseId: 'ts-basics',
        title: 'Type Annotations',
        minutes: 6,
        order: 1,
      })
      .expect(201);

    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: 11, courseId: 'ts-basics', title: 'Draft Generics', minutes: 9, order: 2 })
      .expect(201);

    await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        puzzleId: 901,
        courseId: 'ts-basics',
        lessonId: 10,
        order: 1,
        topic: 'Primitives',
        prompt: 'Annotate string',
        instruction: 'Use string',
        code: 'const x: __BLANK__ = "hi";',
        answers: ['string'],
        xpReward: 25,
      })
      .expect(201);

    // Learner solves Puzzle 901 before archiving -> earns XP & historical attempt
    const submitBeforeArchive = await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: 'ts-basics', lessonId: 10, answers: { 901: 'string' } });
    expect(submitBeforeArchive.statusCode).toBe(201);
    expect(submitBeforeArchive.body.data.passed).toBe(true);
    expect(submitBeforeArchive.body.data.totalXp).toBeGreaterThan(0);

    // 2. Archive draft Lesson 11 individually -> Course active totalLessons drops from 2 to 1
    await request(app)
      .patch('/api/lessons/11/archive')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const courseBeforeArchive = await request(app).get('/api/courses/ts-basics').expect(200);
    expect(courseBeforeArchive.body.data.totalLessons).toBe(1);
    await request(app).get('/api/lessons/11').expect(404);

    // 3. Archive parent Course ts-basics -> hides Course, Lesson 10, and Puzzle 901 & blocks new submissions
    await request(app)
      .patch('/api/courses/ts-basics/archive')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Non-destructive check: Lesson 10's own isArchived flag was NOT overwritten
    expect(store.lessons.find((l) => l.lessonId === 10).isArchived).toBe(false);
    expect(store.lessons.find((l) => l.lessonId === 11).isArchived).toBe(true);

    const learnerCatalog = await request(app).get('/api/courses').expect(200);
    expect(learnerCatalog.body.data).toHaveLength(0);
    await request(app).get('/api/courses/ts-basics').expect(404);

    const learnerLessons = await request(app).get('/api/lessons?courseId=ts-basics').expect(200);
    expect(learnerLessons.body.data).toHaveLength(0);
    await request(app).get('/api/lessons/10').expect(404);
    await request(app).get('/api/puzzles/901').expect(404);

    await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: 'ts-basics', lessonId: 10, answers: { 901: 'string' } })
      .expect(404);

    await request(app)
      .post('/api/progress/complete-lesson')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: 'ts-basics', lessonId: 10 })
      .expect(404);

    // Historical progress STILL resolves archived Course and Lesson titles & keeps earned XP
    const progressWhileArchived = await request(app)
      .get('/api/progress?courseId=ts-basics')
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(200);
    expect(progressWhileArchived.body.data.totalXp).toBe(submitBeforeArchive.body.data.totalXp);
    expect(progressWhileArchived.body.data.completedLessons).toContain(10);
    expect(progressWhileArchived.body.data.lessons[0].title).toBe('Type Annotations');
    expect(progressWhileArchived.body.data.lessons[0].course).toBe('TypeScript Basics');

    // 4. Restore Course ts-basics -> Lesson 10 & Puzzle 901 automatically return, while draft Lesson 11 stays archived!
    await request(app)
      .patch('/api/courses/ts-basics/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const restoredCourse = await request(app).get('/api/courses/ts-basics').expect(200);
    expect(restoredCourse.body.data.totalLessons).toBe(1);
    await request(app).get('/api/lessons/10').expect(200);
    await request(app).get('/api/puzzles/901').expect(200);
    await request(app).get('/api/lessons/11').expect(404);
  });
});
