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
const { evaluatePreV11RollbackSafety } = require('../../scripts/checkRollbackSafety');
const {
  validateSubjectMappings,
  reconcileLearnerSubjectMapping,
} = require('../../scripts/reconcileLearnerSubjects');

function getByPath(obj, dottedKey) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (dottedKey in obj) return obj[dottedKey];
  return dottedKey.split('.').reduce((acc, part) => (acc != null ? acc[part] : undefined), obj);
}

function setByPath(obj, dottedKey, value) {
  const parts = dottedKey.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    if (!cur[part] || typeof cur[part] !== 'object') {
      cur[part] = {};
    }
    cur = cur[part];
  }
  cur[parts[parts.length - 1]] = value;
}

function matchesFilter(doc, filter = {}) {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$or') {
      if (!condition.some((subFilter) => matchesFilter(doc, subFilter))) {
        return false;
      }
      continue;
    }
    if (key === '$and') {
      if (!condition.every((subFilter) => matchesFilter(doc, subFilter))) {
        return false;
      }
      continue;
    }

    const val = getByPath(doc, key);
    if (Array.isArray(condition)) {
      if (
        !Array.isArray(val) ||
        val.length !== condition.length ||
        condition.some((elem, idx) => val[idx] !== elem)
      ) {
        return false;
      }
    } else if (condition instanceof Date) {
      const valTime = val instanceof Date ? val.getTime() : NaN;
      if (valTime !== condition.getTime()) return false;
    } else if (condition && typeof condition === 'object') {
      if ('$ne' in condition) {
        if (Array.isArray(val) ? val.includes(condition.$ne) : val === condition.$ne) return false;
      }
      if ('$in' in condition) {
        const hit = Array.isArray(val)
          ? val.some((item) => condition.$in.includes(item))
          : condition.$in.includes(val);
        if (!hit) return false;
      }
      if ('$nin' in condition) {
        const hit = Array.isArray(val)
          ? val.some((item) => condition.$nin.includes(item))
          : condition.$nin.includes(val);
        if (hit) return false;
      }
      if ('$gt' in condition && !(val > condition.$gt)) return false;
      if ('$lt' in condition && !(val < condition.$lt)) return false;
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

describe('Theory Dojo PR 1 — Content Lifecycle, DTO Security, Recovery & Rollback Guards (Supertest)', () => {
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

    jest
      .spyOn(Progress, 'find')
      .mockImplementation((filter = {}) =>
        makeChainableQuery(store.progresses.filter((p) => matchesFilter(p, filter)))
      );
    jest.spyOn(Progress, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.progresses.find((p) => matchesFilter(p, filter));
      return match ? { _id: match._id } : null;
    });
    jest.spyOn(Progress, 'findOne').mockImplementation(async (filter = {}) => {
      return store.progresses.find((p) => matchesFilter(p, filter)) || null;
    });
    jest.spyOn(Progress, 'create').mockImplementation(async (payload) => {
      const doc = attachSave({ _id: `prog-${store.progresses.length + 1}`, ...payload });
      store.progresses.push(doc);
      return doc;
    });
    jest.spyOn(Progress, 'deleteOne').mockImplementation(async (filter = {}) => {
      const idx = store.progresses.findIndex((p) => matchesFilter(p, filter));
      if (idx >= 0) store.progresses.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    });
    jest.spyOn(Progress, 'updateOne').mockImplementation(async (filter, update) => {
      const doc = store.progresses.find((p) => matchesFilter(p, filter));
      if (!doc) return { modifiedCount: 0 };
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          if (k.startsWith('weeklyActivity.')) {
            const parts = k.split('.');
            const idx = Number(parts[1]);
            if (Array.isArray(doc.weeklyActivity) && doc.weeklyActivity[idx]) {
              doc.weeklyActivity[idx].active = v;
            }
          } else {
            doc[k] = v;
          }
        }
      }
      return { modifiedCount: 1 };
    });
    jest
      .spyOn(Progress, 'findOneAndUpdate')
      .mockImplementation(async (filter, update, options = {}) => {
        let doc = store.progresses.find((p) => matchesFilter(p, filter));

        if (!doc) {
          if (!options.upsert) return null;
          doc = attachSave({
            _id: `prog-${store.progresses.length + 1}`,
            ...(update.$setOnInsert || {}),
          });
          store.progresses.push(doc);
        }

        if (update.$set) {
          for (const [k, v] of Object.entries(update.$set)) {
            setByPath(doc, k, v);
          }
        }
        if (update.$addToSet?.solvedPuzzles) {
          doc.solvedPuzzles.push(update.$addToSet.solvedPuzzles);
        }
        if (update.$addToSet?.completedLessons) {
          doc.completedLessons.push(update.$addToSet.completedLessons);
        }
        if (update.$inc?.totalXp) doc.totalXp += update.$inc.totalXp;
        if (update.$inc?.streakDays) doc.streakDays += update.$inc.streakDays;
        return doc;
      });

    jest
      .spyOn(PuzzleAttempt, 'countDocuments')
      .mockImplementation(
        async (filter = {}) => store.attempts.filter((a) => matchesFilter(a, filter)).length
      );
    jest.spyOn(PuzzleAttempt, 'create').mockImplementation(async (payload) => {
      if (
        payload.submissionKey &&
        store.attempts.some(
          (a) => a.userId === payload.userId && a.submissionKey === payload.submissionKey
        )
      ) {
        const dup = new Error('E11000 duplicate submissionKey');
        dup.code = 11000;
        throw dup;
      }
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
    jest.spyOn(PuzzleAttempt, 'findOne').mockImplementation((filter = {}) =>
      makeChainableQuery(
        store.attempts.filter((a) => matchesFilter(a, filter)),
        true
      )
    );
    jest.spyOn(PuzzleAttempt, 'findOneAndUpdate').mockImplementation(async (filter, update) => {
      const doc = store.attempts.find((a) => matchesFilter(a, filter));
      if (!doc) return null;
      if (update.$set) Object.assign(doc, update.$set);
      if (update.$unset) {
        for (const key of Object.keys(update.$unset)) {
          delete doc[key];
        }
      }
      return doc;
    });
    jest.spyOn(PuzzleAttempt, 'updateOne').mockImplementation(async (filter, update) => {
      const doc = store.attempts.find((a) => matchesFilter(a, filter));
      if (!doc) return { modifiedCount: 0 };
      if (update.$set) Object.assign(doc, update.$set);
      return { modifiedCount: 1 };
    });
    jest.spyOn(PuzzleAttempt, 'exists').mockImplementation(async (filter = {}) => {
      const match = store.attempts.find((a) => matchesFilter(a, filter));
      return match ? { _id: match._id } : null;
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('should disable POST /api/auth/session outside dev/test and forbid privilege injection', async () => {
    for (const envName of ['staging', 'production', 'preview']) {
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

  it('should mount Admin course catalog at GET /api/admin/courses without shadowing legacy GET /api/courses/admin', async () => {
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
      permissions: ['course:read:admin'],
    });
    const updateOnlyAdmin = mintToken({
      sub: 'editor-1',
      email: 'editor@devcraft.io',
      role: 'admin',
      permissions: ['course:update'],
    });
    const learnerToken = mintToken();

    // Seed a legacy stored course whose courseId is literally "admin"
    store.courses.push(
      attachSave({
        _id: 'legacy-admin-course',
        courseId: 'admin',
        title: 'Legacy System Administration Course',
        level: 'Intermediate',
        totalLessons: 0,
        category: 'DevOps',
        icon: 'Server',
        isArchived: false,
        archivedAt: null,
      })
    );

    // Public learner lookup for GET /api/courses/admin resolves the legacy course (no route collision!)
    const legacyDetail = await request(app).get('/api/courses/admin').expect(200);
    expect(legacyDetail.body.data.courseId).toBe('admin');
    expect(legacyDetail.body.data.title).toBe('Legacy System Administration Course');

    // Admin Studio course catalog lives cleanly at GET /api/admin/courses
    const adminCatalog = await request(app)
      .get('/api/admin/courses')
      .set('Authorization', `Bearer ${readOnlyAdmin}`)
      .expect(200);
    expect(adminCatalog.body.data).toHaveLength(1);
    expect(adminCatalog.body.data[0].isArchived).toBe(false);

    await request(app)
      .put('/api/courses/admin')
      .set('Authorization', `Bearer ${readOnlyAdmin}`)
      .send({ title: 'Unauthorized Edit' })
      .expect(403);

    await request(app)
      .put('/api/courses/admin')
      .set('Authorization', `Bearer ${updateOnlyAdmin}`)
      .send({ title: 'System Administration 101' })
      .expect(200);

    await request(app)
      .get('/api/admin/courses')
      .set('Authorization', `Bearer ${updateOnlyAdmin}`)
      .expect(403);

    await request(app)
      .get('/api/admin/courses')
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(403);

    await request(app)
      .delete('/api/courses/admin')
      .set('Authorization', `Bearer ${adminAll}`)
      .expect(404);
  });

  it('should redact answers and explanations on mutation responses unless caller also holds *:read:admin', async () => {
    const fullAdmin = mintToken({
      sub: 'admin-full',
      email: 'full@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const writeOnlyOperator = mintToken({
      sub: 'operator-write-only',
      email: 'writer@devcraft.io',
      role: 'admin',
      permissions: [
        'lesson:create',
        'lesson:update',
        'lesson:archive',
        'puzzle:create',
        'puzzle:update',
        'puzzle:archive',
      ],
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'ts-basics', title: 'TypeScript Basics' })
      .expect(201);

    // Client-supplied explicit lessonId is rejected with 400 (prevents shared Counter exhaustion)
    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .send({
        lessonId: 9007199254740991,
        courseId: 'ts-basics',
        title: 'Exhaust Attempt',
        minutes: 5,
        order: 1,
      })
      .expect(400);

    // Write-only operator creates a lesson -> response redacts checkpoint answers & explanation
    const createdByWriter = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .send({
        courseId: 'ts-basics',
        title: 'Type Annotations',
        minutes: 7,
        order: 1,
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
              explanation: 'Secret checkpoint explanation.',
            },
          ],
        },
      })
      .expect(201);
    const lessonId = createdByWriter.body.data.lessonId;
    expect(createdByWriter.body.data.video.checkpoints[0].answers).toBeUndefined();
    expect(createdByWriter.body.data.video.checkpoints[0].explanation).toBeUndefined();

    // Write-only operator updating title OR partial video.url preserves existing checkpoints & markers and still redacts answers
    const updatedByWriter = await request(app)
      .put(`/api/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .send({
        title: 'Type Annotations v2',
        video: { url: 'https://youtu.be/dQw4w9WgXcQ' },
      })
      .expect(200);
    expect(updatedByWriter.body.data.video.url).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(updatedByWriter.body.data.video.checkpoints).toHaveLength(1);
    expect(updatedByWriter.body.data.video.checkpoints[0].answers).toBeUndefined();
    expect(updatedByWriter.body.data.video.markers).toHaveLength(1);

    const archivedByWriter = await request(app)
      .patch(`/api/lessons/${lessonId}/archive`)
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .expect(200);
    expect(archivedByWriter.body.data.isArchived).toBe(true);
    expect(archivedByWriter.body.data.video.checkpoints[0].answers).toBeUndefined();

    // Restoring with fullAdmin (who HAS lesson:read:admin) returns checkpoint answers
    const restoredByFullAdmin = await request(app)
      .patch(`/api/lessons/${lessonId}/restore`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    expect(restoredByFullAdmin.body.data.video.checkpoints[0].answers).toEqual(['string']);

    // Same strict boundary on puzzle create / update / archive
    const puzzleByWriter = await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .send({
        courseId: 'ts-basics',
        lessonId,
        topic: 'Types',
        prompt: 'Fill type',
        instruction: 'Use string',
        code: 'let s: __BLANK__;',
        answers: ['string'],
        explanation: 'Top-secret puzzle explanation.',
      })
      .expect(201);
    const puzzleId = puzzleByWriter.body.data.puzzleId;
    expect(puzzleByWriter.body.data.answers).toBeUndefined();
    expect(puzzleByWriter.body.data.explanation).toBeUndefined();

    const puzzleUpdatedByWriter = await request(app)
      .put(`/api/puzzles/${puzzleId}`)
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .send({ hint: 'Lowercase primitive' })
      .expect(200);
    expect(puzzleUpdatedByWriter.body.data.answers).toBeUndefined();
    expect(puzzleUpdatedByWriter.body.data.explanation).toBeUndefined();

    const puzzleArchivedByWriter = await request(app)
      .patch(`/api/puzzles/${puzzleId}/archive`)
      .set('Authorization', `Bearer ${writeOnlyOperator}`)
      .expect(200);
    expect(puzzleArchivedByWriter.body.data.answers).toBeUndefined();

    const puzzleRestoredByFullAdmin = await request(app)
      .patch(`/api/puzzles/${puzzleId}/restore`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    expect(puzzleRestoredByFullAdmin.body.data.answers).toEqual(['string']);
  });

  it('should allocate concurrent IDs safely, enforce exact (courseId, lessonId) puzzle catalog pairs, and follow curriculum order', async () => {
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

    // Concurrent server-side Counter allocations produce unique sequential IDs
    const concurrentLessons = await Promise.all([
      request(app)
        .post('/api/lessons')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courseId: 'course-a', title: 'Later Order Lesson', minutes: 5, order: 2 }),
      request(app)
        .post('/api/lessons')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ courseId: 'course-a', title: 'First Order Lesson', minutes: 5, order: 1 }),
    ]);
    const ids = concurrentLessons.map((r) => r.body.data.lessonId).sort((a, b) => a - b);
    expect(ids).toEqual([1, 2]);
    // Notice: lessonId 2 has order 1, and lessonId 1 has order 2!
    const firstOrderLesson = concurrentLessons.find((r) => r.body.data.order === 1).body.data;
    const secondOrderLesson = concurrentLessons.find((r) => r.body.data.order === 2).body.data;

    // Completing the order=1 lesson (even if its lessonId=2 > 1) advances currentLessonId to order=2 (lessonId=1)!
    const completedFirst = await request(app)
      .post('/api/progress/complete-lesson')
      .set('Authorization', `Bearer ${learnerToken}`)
      .send({ courseId: 'course-a', lessonId: firstOrderLesson.lessonId })
      .expect(200);
    expect(completedFirst.body.data.currentLessonId).toBe(secondOrderLesson.lessonId);

    // Simulate a corrupted puzzle record referencing course-b with course-a's lessonId -> unscoped GET /api/puzzles must exclude it!
    store.puzzles.push(
      attachSave({
        _id: 'mismatched-p1',
        puzzleId: 777,
        courseId: 'course-b',
        lessonId: firstOrderLesson.lessonId,
        order: 1,
        topic: 'Mismatched',
        prompt: 'Should not appear',
        instruction: 'Excluded',
        fileName: 'Bad.js',
        code: '__BLANK__',
        answers: ['x'],
        isArchived: false,
      })
    );
    const unscopedCatalog = await request(app).get('/api/puzzles').expect(200);
    expect(unscopedCatalog.body.data).toHaveLength(0);

    // Safe-integer Counter exhaustion check
    await expect(allocateNextId('puzzleId', Number.MAX_SAFE_INTEGER)).rejects.toThrow(
      /exhausted safe integer bound/
    );
  });

  it('should recover interrupted pending submissions across an archive boundary, heal archived resume pointers, and block unverified email association', async () => {
    const adminToken = mintToken({
      sub: 'admin-1',
      email: 'admin@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const learnerToken = mintToken({
      sub: 'learner-uuid-100',
      email: 'shared@devcraft.io',
    });

    // Pre-existing unverified legacy records with the SAME email must NEVER be auto-adopted
    store.progresses.push(
      attachSave({
        _id: 'legacy-unverified-prog',
        userId: '',
        userEmail: 'shared@devcraft.io',
        courseId: 'ts-basics',
        completedLessons: [99],
        currentLessonId: 99,
        totalXp: 9999,
        solvedPuzzles: [999],
        streakDays: 30,
      })
    );
    store.attempts.push({
      _id: 'legacy-unverified-att',
      userEmail: 'shared@devcraft.io',
      courseId: 'ts-basics',
      lessonId: 1,
      attempt: 1,
      score: 1,
      total: 1,
      passed: true,
      status: 'completed',
      createdAt: new Date(),
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'TypeScript Basics' })
      .expect(201);

    const l1Res = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'Type Annotations', minutes: 6, order: 1 })
      .expect(201);
    const l2Res = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'Interfaces', minutes: 8, order: 2 })
      .expect(201);
    const l3Res = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ courseId: 'ts-basics', title: 'Generics', minutes: 10, order: 3 })
      .expect(201);

    const l1 = l1Res.body.data.lessonId;
    const l2 = l2Res.body.data.lessonId;
    const l3 = l3Res.body.data.lessonId;

    const p1Res = await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        courseId: 'ts-basics',
        lessonId: l1,
        order: 1,
        topic: 'Primitives',
        prompt: 'Annotate string',
        instruction: 'Use string',
        code: 'const x: __BLANK__ = "hi";',
        answers: ['string'],
        xpReward: 25,
      })
      .expect(201);
    const p1 = p1Res.body.data.puzzleId;

    // Verify learner starts clean (did NOT inherit the 9999 XP unverified email record!)
    const initialProg = await request(app)
      .get('/api/progress?courseId=ts-basics')
      .set('Authorization', `Bearer ${learnerToken}`)
      .expect(200);
    expect(initialProg.body.data.totalXp).toBe(0);
    expect(initialProg.body.data.lessons).toHaveLength(0);

    // Simulate partial commit: XP (25 + 50 = 75) + grant ownership were committed to Progress, while PuzzleAttempt remained status='pending' before crash
    const learnerProgDoc = store.progresses.find((p) => p.userId === 'learner-uuid-100');
    learnerProgDoc.solvedPuzzles = [p1];
    learnerProgDoc.completedLessons = [l1];
    learnerProgDoc.totalXp = 75;
    learnerProgDoc.currentLessonId = l2;
    learnerProgDoc.rewardGrants = {
      [`p_${p1}`]: 'pending-crash-1',
      [`l_${l1}`]: 'pending-crash-1',
    };

    store.attempts.push({
      _id: 'pending-crash-1',
      userId: 'learner-uuid-100',
      userEmail: 'shared@devcraft.io',
      courseId: 'ts-basics',
      lessonId: l1,
      attempt: 1,
      score: 1,
      total: 1,
      passed: true,
      xpAwarded: 0,
      status: 'pending',
      submissionKey: 'idem-key-001',
      pendingGrant: {
        solvedRewards: [{ puzzleId: p1, xpReward: 25 }],
      },
      missedTopics: [],
      results: [{ puzzleId: p1, topic: 'Primitives', isCorrect: true }],
      createdAt: new Date(),
    });

    // Now archive Lesson 1 AND archive Lesson 2 (the stored currentLessonId resume pointer!)
    await request(app)
      .patch(`/api/lessons/${l1}/archive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await request(app)
      .patch(`/api/lessons/${l2}/archive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    // Client replays submission with X-Idempotency-Key AFTER Lesson 1 was archived -> recovers attempt with exact xpAwarded=75 & zero double XP!
    const recoveredRes = await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learnerToken}`)
      .set('X-Idempotency-Key', 'idem-key-001')
      .send({ courseId: 'ts-basics', lessonId: l1, answers: { [p1]: 'string' } })
      .expect(200);
    expect(recoveredRes.body.replayed).toBe(true);
    expect(recoveredRes.body.data.xpAwarded).toBe(75);
    expect(recoveredRes.body.data.totalXp).toBe(75);
    // And resume pointer self-healed past archived l2 to active l3!
    expect(recoveredRes.body.data.currentLessonId).toBe(l3);

    // Rollback safety check reports false once archive fence is set
    const rollbackReport = await evaluatePreV11RollbackSafety();
    expect(rollbackReport.safeForArchiveUnawareRollback).toBe(false);
    expect(rollbackReport.archiveFenceSet).toBe(true);

    // ENABLE_CONTENT_ARCHIVING=false gates archive mutations with 503 during rolling upgrades
    process.env.ENABLE_CONTENT_ARCHIVING = 'false';
    await request(app)
      .patch(`/api/lessons/${l3}/archive`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(503);
  });

  it('should reconcile verified legacy subjects into canonical Auth subjects without trusting email equality', async () => {
    expect(() =>
      validateSubjectMappings([
        { legacyUserId: 'old-1', canonicalSub: 'new-1', matchByEmail: true },
      ])
    ).toThrow(/forbidden/);

    store.puzzles.push(
      attachSave({
        _id: 'p-101',
        puzzleId: 101,
        courseId: 'react-fundamentals',
        lessonId: 1,
        xpReward: 25,
      }),
      attachSave({
        _id: 'p-201',
        puzzleId: 201,
        courseId: 'react-fundamentals',
        lessonId: 2,
        xpReward: 30,
      })
    );

    store.progresses.push(
      attachSave({
        _id: 'prog-legacy',
        userId: 'legacy-dev-id',
        userEmail: 'alice@devcraft.io',
        courseId: 'react-fundamentals',
        completedLessons: [1],
        solvedPuzzles: [101],
        totalXp: 75,
        streakDays: 4,
        lastActiveDate: '2026-12-15',
        weeklyActivity: [
          { day: 'M', active: true },
          { day: 'T', active: true },
          { day: 'W', active: false },
          { day: 'T', active: false },
          { day: 'F', active: false },
          { day: 'S', active: false },
          { day: 'S', active: false },
        ],
      }),
      attachSave({
        _id: 'prog-canonical',
        userId: 'auth0-uuid-alice',
        userEmail: 'alice@devcraft.io',
        courseId: 'react-fundamentals',
        completedLessons: [1, 2],
        solvedPuzzles: [101, 201],
        totalXp: 155,
        streakDays: 2,
        lastActiveDate: '2026-12-10',
        weeklyActivity: [
          { day: 'M', active: false },
          { day: 'T', active: false },
          { day: 'W', active: true },
          { day: 'T', active: false },
          { day: 'F', active: false },
          { day: 'S', active: false },
          { day: 'S', active: false },
        ],
      })
    );
    store.attempts.push({
      _id: 'att-canonical-1',
      userId: 'auth0-uuid-alice',
      courseId: 'react-fundamentals',
      lessonId: 1,
      attempt: 1,
      submissionKey: 'shared-key',
    });
    store.attempts.push({
      _id: 'att-legacy-1',
      userId: 'legacy-dev-id',
      courseId: 'react-fundamentals',
      lessonId: 1,
      attempt: 1,
      submissionKey: 'shared-key',
    });

    // Preflight refuses migration BEFORE mutating Progress when a submissionKey would collide
    await expect(
      reconcileLearnerSubjectMapping({
        legacyUserId: 'legacy-dev-id',
        canonicalSub: 'auth0-uuid-alice',
        dryRun: false,
      })
    ).rejects.toThrow(/Submission key conflict/);

    // Clear collision to test full merge + activity preservation
    delete store.attempts[1].submissionKey;

    const dry = await reconcileLearnerSubjectMapping({
      legacyUserId: 'legacy-dev-id',
      canonicalSub: 'auth0-uuid-alice',
      dryRun: true,
    });
    expect(dry.progressMerged).toBe(0);

    const applied = await reconcileLearnerSubjectMapping({
      legacyUserId: 'legacy-dev-id',
      canonicalSub: 'auth0-uuid-alice',
      verifiedEmail: 'alice@devcraft.io',
      dryRun: false,
    });
    expect(applied.progressMerged).toBe(1);
    expect(applied.attemptsRebound).toBe(1);

    const canonicalProg = store.progresses.find((p) => p.userId === 'auth0-uuid-alice');
    expect(canonicalProg.totalXp).toBe(155); // Deduplicated: lessons (1,2)=100 + puzzles (101=25, 201=30)=55 -> 155!
    expect(canonicalProg.streakDays).toBe(4);
    expect(canonicalProg.lastActiveDate).toBe('2026-12-15');
    expect(canonicalProg.weeklyActivity.filter((d) => d.active)).toHaveLength(3);
    expect(store.progresses.find((p) => p.userId === 'legacy-dev-id')).toBeUndefined();
    expect(store.attempts.find((a) => a._id === 'att-legacy-1').attempt).toBe(2);
  });

  it('should allow X-Idempotency-Key in CORS preflight and deny disallowed origins without 500', async () => {
    const allowedPreflight = await request(app)
      .options('/api/puzzles/submit')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, Authorization, X-Idempotency-Key');

    expect([200, 204]).toContain(allowedPreflight.statusCode);
    expect(allowedPreflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(
      String(allowedPreflight.headers['access-control-allow-headers'] || '').toLowerCase()
    ).toContain('x-idempotency-key');

    const disallowed = await request(app)
      .get('/api/courses')
      .set('Origin', 'https://untrusted.example.com');

    expect(disallowed.statusCode).not.toBe(500);
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('should default Admin list endpoints to includeArchived=false and reject creating active children under archived parents', async () => {
    const fullAdmin = mintToken({
      sub: 'admin-archive-rules',
      email: 'admin-rules@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'active-course', title: 'Active Course' })
      .expect(201);

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'archived-course', title: 'Archived Course' })
      .expect(201);

    const activeLessonRes = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'active-course', title: 'Active Lesson', minutes: 5, order: 1 })
      .expect(201);

    const archivedLessonRes = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'active-course', title: 'Lesson To Archive', minutes: 5, order: 2 })
      .expect(201);

    await request(app)
      .patch(`/api/lessons/${archivedLessonRes.body.data.lessonId}/archive`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);

    await request(app)
      .patch('/api/courses/archived-course/archive')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);

    // Admin list defaults exclude archived records unless ?includeArchived=true
    const defaultCourses = await request(app)
      .get('/api/admin/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    expect(defaultCourses.body.data.map((c) => c.courseId)).toEqual(['active-course']);

    const withArchivedCourses = await request(app)
      .get('/api/admin/courses?includeArchived=true')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    expect(withArchivedCourses.body.data).toHaveLength(2);

    const defaultLessons = await request(app)
      .get('/api/lessons/admin?courseId=active-course')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    expect(defaultLessons.body.data.map((l) => l.lessonId)).toEqual([
      activeLessonRes.body.data.lessonId,
    ]);

    // Reject creating lessons under an archived course
    await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'archived-course', title: 'Blocked Child', minutes: 5, order: 1 })
      .expect(409);

    // Reject creating puzzles under an archived lesson
    await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        courseId: 'active-course',
        lessonId: archivedLessonRes.body.data.lessonId,
        topic: 'State',
        prompt: 'Fix',
        instruction: 'Fill blank',
        code: 'const a = __BLANK__;',
        answers: ['2'],
      })
      .expect(409);

    // Reject creating puzzles under an active lesson whose parent course was archived
    const archivedCourseLesson = attachSave({
      _id: 'l-under-arch-course',
      lessonId: 888,
      courseId: 'archived-course',
      title: 'Hidden Child Lesson',
      minutes: 5,
      order: 1,
      isArchived: false,
    });
    store.lessons.push(archivedCourseLesson);
    await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        courseId: 'archived-course',
        lessonId: 888,
        topic: 'State',
        prompt: 'Fix',
        instruction: 'Fill blank',
        code: 'const a = __BLANK__;',
        answers: ['2'],
      })
      .expect(409);
  });

  it('should detect concurrent streak/activity updates via CAS during subject migration', async () => {
    store.progresses.push(
      attachSave({
        _id: 'prog-leg-cas',
        userId: 'legacy-cas',
        courseId: 'react-fundamentals',
        completedLessons: [1],
        solvedPuzzles: [],
        totalXp: 50,
        streakDays: 1,
        lastActiveDate: '2026-12-10',
      }),
      attachSave({
        _id: 'prog-canon-cas',
        userId: 'sub-cas',
        courseId: 'react-fundamentals',
        completedLessons: [1],
        solvedPuzzles: [],
        totalXp: 50,
        streakDays: 2,
        lastActiveDate: '2026-12-11',
      })
    );

    const baseUpdateImpl = Progress.updateOne.getMockImplementation();
    Progress.updateOne.mockImplementation(async (filter, update) => {
      // Simulate a concurrent live update modifying streakDays between read and CAS write
      const doc = store.progresses.find((p) => p._id === 'prog-canon-cas');
      if (doc && doc.streakDays === 2) {
        doc.streakDays = 99;
      }
      return baseUpdateImpl(filter, update);
    });

    try {
      const applied = await reconcileLearnerSubjectMapping({
        legacyUserId: 'legacy-cas',
        canonicalSub: 'sub-cas',
        dryRun: false,
      });
      expect(applied.progressMerged).toBe(1);
      expect(store.progresses.find((p) => p.userId === 'sub-cas').streakDays).toBe(99);
    } finally {
      Progress.updateOne.mockImplementation(baseUpdateImpl);
    }
  });

  it('should preserve rewardGrants attribution across subject merge and prevent stale video/idempotency edge cases', async () => {
    const fullAdmin = mintToken({
      sub: 'admin-edge',
      email: 'admin-edge@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });
    const learner = mintToken({
      sub: 'learner-k2-test',
      email: 'k2@devcraft.io',
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'edge-course', title: 'Edge Course' })
      .expect(201);

    // 1. Legacy lesson carrying stored _id inside nested video markers/checkpoints accepts partial video PUT
    store.lessons.push(
      attachSave({
        _id: 'legacy-subdoc-lesson',
        lessonId: 777,
        courseId: 'edge-course',
        title: 'Legacy Video Lesson',
        minutes: 5,
        order: 1,
        isArchived: false,
        updatedAt: new Date('2026-12-01T00:00:00Z'),
        video: {
          title: 'Intro',
          url: '',
          durationSeconds: 60,
          startSec: 0,
          caption: 'Old',
          markers: [{ _id: 'sub-m1', sec: 10, label: 'Hook', checkpoint: true }],
          checkpoints: [
            { _id: 'sub-c1', sec: 10, prompt: 'Pick?', code: 'const a = 1;', answers: ['1'] },
          ],
        },
      })
    );

    const updated = await request(app)
      .put('/api/lessons/777')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ video: { caption: 'Clean Caption' } })
      .expect(200);
    expect(updated.body.data.video.caption).toBe('Clean Caption');

    // Concurrent video update conflict returns 409 instead of silently overwriting
    const baseFindAndUpdate = Lesson.findOneAndUpdate.getMockImplementation();
    Lesson.findOneAndUpdate.mockImplementationOnce(async (filter, update, opts) => {
      const target = store.lessons.find((l) => l.lessonId === 777);
      if (target) target.updatedAt = new Date(Date.now() + 1000);
      return baseFindAndUpdate(filter, update, opts);
    });
    await request(app)
      .put('/api/lessons/777')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ video: { caption: 'Lost Update' } })
      .expect(409);

    // 2. Unused fresh key K2 against an archived lesson returns 404 (not pending K1's result)
    await request(app)
      .patch('/api/lessons/777/archive')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .expect(200);
    store.attempts.push({
      _id: 'pend-k1',
      userId: 'learner-k2-test',
      courseId: 'edge-course',
      lessonId: 777,
      attempt: 1,
      score: 1,
      total: 1,
      passed: true,
      xpAwarded: 0,
      status: 'pending',
      submissionKey: 'key-1',
      pendingGrant: { solvedRewards: [] },
      missedTopics: [],
      results: [],
      createdAt: new Date(),
    });
    await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learner}`)
      .set('X-Idempotency-Key', 'key-2-fresh')
      .send({ courseId: 'edge-course', lessonId: 777, answers: { 1: 'ans' } })
      .expect(404);

    // 3. Migration merges legacy rewardGrants (p_* & l_*) into canonical progress
    store.progresses.push(
      attachSave({
        _id: 'prog-leg-grants',
        userId: 'leg-grants',
        courseId: 'edge-course',
        completedLessons: [777],
        solvedPuzzles: [101],
        totalXp: 75,
        rewardGrants: new Map([
          ['p_101', 'pend-leg-1'],
          ['l_777', 'pend-leg-1'],
        ]),
      }),
      attachSave({
        _id: 'prog-canon-grants',
        userId: 'sub-grants',
        courseId: 'edge-course',
        completedLessons: [],
        solvedPuzzles: [],
        totalXp: 0,
        rewardGrants: new Map([['p_202', 'canon-keep']]),
      })
    );
    await reconcileLearnerSubjectMapping({
      legacyUserId: 'leg-grants',
      canonicalSub: 'sub-grants',
      dryRun: false,
    });
    const mergedCanon = store.progresses.find((p) => p.userId === 'sub-grants');
    expect(mergedCanon.rewardGrants.p_101).toBe('pend-leg-1');
    expect(mergedCanon.rewardGrants.l_777).toBe('pend-leg-1');
    expect(mergedCanon.rewardGrants.p_202).toBe('canon-keep');
  });

  it('should sync checkpoint markers cleanly on partial video.checkpoints updates while rejecting mismatched explicit markers', async () => {
    const fullAdmin = mintToken({
      sub: 'admin-cp-sync',
      email: 'admin-cp@devcraft.io',
      role: 'admin',
      permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
    });

    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ courseId: 'cp-sync-course', title: 'Checkpoint Sync Course' })
      .expect(201);

    const created = await request(app)
      .post('/api/lessons')
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        courseId: 'cp-sync-course',
        title: 'Checkpoint Sync Lesson',
        minutes: 6,
        order: 1,
        video: {
          title: 'Intro Video',
          url: 'https://youtu.be/dQw4w9WgXcQ',
          durationSeconds: 30,
          provider: 'youtube',
          markers: [
            { sec: 5, label: 'Initial CP', checkpoint: true },
            { sec: 12, label: 'Chapter Two', checkpoint: false },
          ],
          checkpoints: [
            {
              sec: 5,
              prompt: 'First Q',
              label: 'Initial CP',
              code: 'const x = __BLANK__;',
              answers: ['1'],
            },
          ],
        },
      })
      .expect(201);

    const lessonId = created.body.data.lessonId;

    // 1. Replace checkpoint (5s -> 12s existing non-checkpoint marker) without passing markers
    const movedToExistingMarker = await request(app)
      .put(`/api/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        video: {
          checkpoints: [
            {
              sec: 12,
              prompt: 'Moved to chapter 2',
              label: 'Chapter Two CP',
              code: 'const y = __BLANK__;',
              answers: ['2'],
            },
          ],
        },
      })
      .expect(200);

    expect(movedToExistingMarker.body.data.video.checkpoints).toHaveLength(1);
    expect(movedToExistingMarker.body.data.video.checkpoints[0].sec).toBe(12);
    expect(movedToExistingMarker.body.data.video.markers).toEqual([
      { sec: 12, label: 'Chapter Two', description: '', checkpoint: true },
    ]);

    // 2. Move checkpoint to new timestamp (12s -> 20s) without passing markers
    const movedToNewSec = await request(app)
      .put(`/api/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        video: {
          checkpoints: [
            {
              sec: 20,
              prompt: 'Moved to 20s',
              label: 'Late CP',
              code: 'const z = __BLANK__;',
              answers: ['3'],
            },
          ],
        },
      })
      .expect(200);

    expect(movedToNewSec.body.data.video.markers).toEqual([
      { sec: 20, label: 'Late CP', description: '', checkpoint: true },
    ]);

    // 3. Clear checkpoints cleanly without passing markers
    const cleared = await request(app)
      .put(`/api/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({ video: { checkpoints: [] } })
      .expect(200);

    expect(cleared.body.data.video.checkpoints).toEqual([]);
    expect(cleared.body.data.video.markers).toEqual([]);

    // 4. Explicit mismatched markers alongside checkpoints must still be rejected with 400
    await request(app)
      .put(`/api/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${fullAdmin}`)
      .send({
        video: {
          markers: [{ sec: 5, label: 'Orphan', checkpoint: true }],
          checkpoints: [
            {
              sec: 15,
              prompt: 'Mismatch',
              code: 'const m = __BLANK__;',
              answers: ['4'],
            },
          ],
        },
      })
      .expect(400);
  });
});
