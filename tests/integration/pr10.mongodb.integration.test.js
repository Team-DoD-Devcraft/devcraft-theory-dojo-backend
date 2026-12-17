const os = require('os');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../src/app');
const Course = require('../../src/models/Course');
const Lesson = require('../../src/models/Lesson');
const Puzzle = require('../../src/models/Puzzle');
const Progress = require('../../src/models/Progress');
const PuzzleAttempt = require('../../src/models/PuzzleAttempt');
const { Counter } = require('../../src/models/Counter');
const { signDevToken } = require('../../src/utils/jwt');
const { ALL_THEORY_DOJO_ADMIN_PERMISSIONS } = require('../../scripts/printDevAdminToken');
const { evaluatePreV11RollbackSafety } = require('../../scripts/checkRollbackSafety');

jest.setTimeout(30000);

function resolveIsolatedMongoUri() {
  const raw = (process.env.MONGO_URI_TEST || '').trim();
  if (!raw) return '';
  if (
    (/mongodb\+srv:\/\//i.test(raw) || /\.mongodb\.net/i.test(raw)) &&
    process.env.ALLOW_REMOTE_TEST_DB !== 'true'
  ) {
    throw new Error(
      'Refusing to run PR 10 integration tests against MongoDB Atlas. Use an isolated local/CI MongoDB instance.'
    );
  }
  return raw;
}

const isolatedUri = resolveIsolatedMongoUri();
const describeIfMongo = isolatedUri ? describe : describe.skip;

describe('Isolated Test URI Safety Guard', () => {
  const prevEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('should strictly refuse mongodb+srv:// Atlas URIs in MONGO_URI_TEST', () => {
    process.env.MONGO_URI_TEST = 'mongodb+srv://cluster0.example.mongodb.net/prod';
    delete process.env.ALLOW_REMOTE_TEST_DB;
    expect(() => resolveIsolatedMongoUri()).toThrow(/Refusing to run/);
  });
});

describeIfMongo('PR 10 Real Isolated MongoDB Integration Suite', () => {
  const RUN_PREFIX = `pr10-int-${Date.now()}`;
  const COURSE_ID = `${RUN_PREFIX}-course`;

  const fullAdminToken = signDevToken({
    sub: `${RUN_PREFIX}-admin`,
    email: `${RUN_PREFIX}-admin@devcraft.io`,
    role: 'admin',
    permissions: ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
  });

  const writeOnlyAdminToken = signDevToken({
    sub: `${RUN_PREFIX}-writer`,
    email: `${RUN_PREFIX}-writer@devcraft.io`,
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

  const learnerAToken = signDevToken({
    sub: `${RUN_PREFIX}-learner-a`,
    email: `${RUN_PREFIX}-shared@devcraft.io`,
    role: 'learner',
    permissions: [],
  });

  const learnerBToken = signDevToken({
    sub: `${RUN_PREFIX}-learner-b`,
    email: `${RUN_PREFIX}-shared@devcraft.io`,
    role: 'learner',
    permissions: [],
  });

  let createdLessonIds = [];
  let createdPuzzleIds = [];

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(isolatedUri, {
        serverSelectionTimeoutMS: 5000,
        runtimeAdapters: { os },
      });
    }
    await Promise.all([
      Course.init(),
      Lesson.init(),
      Puzzle.init(),
      Progress.init(),
      PuzzleAttempt.init(),
      Counter.init(),
    ]);
  });

  afterAll(async () => {
    try {
      if (mongoose.connection.readyState === 1) {
        await Promise.all([
          Course.deleteMany({ courseId: COURSE_ID }),
          Lesson.deleteMany({ courseId: COURSE_ID }),
          Puzzle.deleteMany({ courseId: COURSE_ID }),
          Progress.deleteMany({ courseId: COURSE_ID }),
          PuzzleAttempt.deleteMany({ courseId: COURSE_ID }),
          Counter.deleteMany({ _id: { $regex: `^attempt:${RUN_PREFIX}` } }),
        ]);
      }
    } finally {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    }
  });

  it('1. Concurrent Counter allocation + write-only mutation DTO redaction against real MongoDB', async () => {
    await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${fullAdminToken}`)
      .send({ courseId: COURSE_ID, title: 'Isolated Integration Course' })
      .expect(201);

    // 8 concurrent lesson creates -> 8 unique IDs and zero E11000 errors; write-only token redacts checkpoint secrets
    const lessonResponses = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(app)
          .post('/api/lessons')
          .set('Authorization', `Bearer ${writeOnlyAdminToken}`)
          .send({
            courseId: COURSE_ID,
            title: `Concurrent Lesson ${idx + 1}`,
            minutes: 5,
            order: 8 - idx, // Reverse order relative to creation to test curriculum order vs numeric IDs!
            video: {
              title: 'Sample Video',
              url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
              durationSeconds: 15,
              checkpoints: [
                {
                  sec: 5,
                  prompt: 'Keyword?',
                  code: '__BLANK__ fn() {}',
                  answers: ['function'],
                  explanation: 'Hidden from write-only caller',
                },
              ],
            },
          })
      )
    );

    for (const res of lessonResponses) {
      expect(res.statusCode).toBe(201);
      expect(res.body.data.video.checkpoints[0].answers).toBeUndefined();
      expect(res.body.data.video.checkpoints[0].explanation).toBeUndefined();
    }

    createdLessonIds = lessonResponses.map((r) => r.body.data.lessonId);
    expect(new Set(createdLessonIds).size).toBe(8);

    const firstByOrderDoc = await Lesson.findOne({ courseId: COURSE_ID, order: 1 });
    const puzzleResponses = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        request(app)
          .post('/api/puzzles')
          .set('Authorization', `Bearer ${writeOnlyAdminToken}`)
          .send({
            courseId: COURSE_ID,
            lessonId: firstByOrderDoc.lessonId,
            order: idx + 1,
            topic: `Topic ${idx + 1}`,
            prompt: `Prompt ${idx + 1}`,
            instruction: 'Use const',
            code: '__BLANK__ x = 1;',
            answers: ['const'],
            explanation: 'Hidden puzzle explanation',
            xpReward: 20,
          })
      )
    );

    for (const res of puzzleResponses) {
      expect(res.statusCode).toBe(201);
      expect(res.body.data.answers).toBeUndefined();
      expect(res.body.data.explanation).toBeUndefined();
    }
    createdPuzzleIds = puzzleResponses.map((r) => r.body.data.puzzleId);
    expect(new Set(createdPuzzleIds).size).toBe(6);
  });

  it('2. Concurrent puzzle submissions, XP idempotency, curriculum-order advancement, and cross-user / same-email isolation', async () => {
    const firstByOrder = await Lesson.findOne({ courseId: COURSE_ID, order: 1 });
    const secondByOrder = await Lesson.findOne({ courseId: COURSE_ID, order: 2 });
    const answerMap = Object.fromEntries(createdPuzzleIds.map((pid) => [pid, 'const']));

    // 5 concurrent identical submissions -> XP (6 * 20 + 50 = 170) awarded ONCE; 5 distinct attempt numbers 1..5
    const concurrentSubmits = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/api/puzzles/submit')
          .set('Authorization', `Bearer ${learnerAToken}`)
          .send({
            courseId: COURSE_ID,
            lessonId: firstByOrder.lessonId,
            answers: answerMap,
          })
      )
    );

    for (const res of concurrentSubmits) {
      expect(res.statusCode).toBe(201);
    }
    const totalAwardedSum = concurrentSubmits.reduce((s, r) => s + r.body.data.xpAwarded, 0);
    expect(totalAwardedSum).toBe(170);

    const attemptNumbers = concurrentSubmits.map((r) => r.body.data.attempt).sort((a, b) => a - b);
    expect(attemptNumbers).toEqual([1, 2, 3, 4, 5]);

    const progA = await request(app)
      .get(`/api/progress?courseId=${COURSE_ID}`)
      .set('Authorization', `Bearer ${learnerAToken}`)
      .expect(200);
    expect(progA.body.data.totalXp).toBe(170);
    expect(progA.body.data.currentLessonId).toBe(secondByOrder.lessonId);

    // Cross-user BOLA returns 403, and Learner B (who shares the SAME email string!) sees 0 XP and 0 attempts!
    await request(app)
      .get(`/api/progress?courseId=${COURSE_ID}&userId=${RUN_PREFIX}-learner-a`)
      .set('Authorization', `Bearer ${learnerBToken}`)
      .expect(403);

    const progB = await request(app)
      .get(`/api/progress?courseId=${COURSE_ID}`)
      .set('Authorization', `Bearer ${learnerBToken}`)
      .expect(200);
    expect(progB.body.data.totalXp).toBe(0);
    expect(progB.body.data.lessons).toHaveLength(0);
  });

  it('3. Archive/restore hierarchy, resume pointer healing, and rollback fence on real MongoDB', async () => {
    const secondByOrder = await Lesson.findOne({ courseId: COURSE_ID, order: 2 });
    const thirdByOrder = await Lesson.findOne({ courseId: COURSE_ID, order: 3 });

    // Archive Lesson order=2 (which is currently Learner A's stored currentLessonId!)
    await request(app)
      .patch(`/api/lessons/${secondByOrder.lessonId}/archive`)
      .set('Authorization', `Bearer ${fullAdminToken}`)
      .expect(200);

    // Learner A's progress self-heals currentLessonId to active order=3 without altering totalXp
    const healedProg = await request(app)
      .get(`/api/progress?courseId=${COURSE_ID}`)
      .set('Authorization', `Bearer ${learnerAToken}`)
      .expect(200);
    expect(healedProg.body.data.currentLessonId).toBe(thirdByOrder.lessonId);
    expect(healedProg.body.data.totalXp).toBe(170);

    // Archive parent course -> learner catalog hides course/lessons/puzzles and blocks submissions
    await request(app)
      .patch(`/api/courses/${COURSE_ID}/archive`)
      .set('Authorization', `Bearer ${fullAdminToken}`)
      .expect(200);

    await request(app).get(`/api/courses/${COURSE_ID}`).expect(404);
    await request(app).get(`/api/lessons/${thirdByOrder.lessonId}`).expect(404);

    const rollbackSafety = await evaluatePreV11RollbackSafety();
    expect(rollbackSafety.safeForArchiveUnawareRollback).toBe(false);
    expect(rollbackSafety.archiveFenceSet).toBe(true);

    // Restore parent course -> active order=3 returns while individually archived order=2 stays 404
    await request(app)
      .patch(`/api/courses/${COURSE_ID}/restore`)
      .set('Authorization', `Bearer ${fullAdminToken}`)
      .expect(200);
    await request(app).get(`/api/lessons/${thirdByOrder.lessonId}`).expect(200);
    await request(app).get(`/api/lessons/${secondByOrder.lessonId}`).expect(404);
  });

  it('4. Two-phase pending attempt crash recovery via X-Idempotency-Key across archive boundary on real MongoDB', async () => {
    const thirdByOrder = await Lesson.findOne({ courseId: COURSE_ID, order: 3 });

    const puzzleRes = await request(app)
      .post('/api/puzzles')
      .set('Authorization', `Bearer ${writeOnlyAdminToken}`)
      .send({
        courseId: COURSE_ID,
        lessonId: thirdByOrder.lessonId,
        order: 1,
        topic: 'Crash Recovery',
        prompt: 'Fill return',
        instruction: 'Use return',
        code: '__BLANK__ 42;',
        answers: ['return'],
        xpReward: 30,
      })
      .expect(201);
    const pCrashId = puzzleRes.body.data.puzzleId;

    // Seed an interrupted pending attempt whose Progress rewardGrants already committed XP (30 + 50 = 80)
    const pendingAttempt = await PuzzleAttempt.create({
      userId: `${RUN_PREFIX}-learner-b`,
      userEmail: `${RUN_PREFIX}-shared@devcraft.io`,
      courseId: COURSE_ID,
      lessonId: thirdByOrder.lessonId,
      attempt: 1,
      score: 1,
      total: 1,
      passed: true,
      xpAwarded: 0,
      status: 'pending',
      submissionKey: `${RUN_PREFIX}-idem-crash`,
      pendingGrant: {
        solvedRewards: [{ puzzleId: pCrashId, xpReward: 30 }],
      },
      missedTopics: [],
      results: [{ puzzleId: pCrashId, topic: 'Crash Recovery', isCorrect: true }],
    });

    await Progress.findOneAndUpdate(
      { userId: `${RUN_PREFIX}-learner-b`, courseId: COURSE_ID },
      {
        $addToSet: {
          solvedPuzzles: pCrashId,
          completedLessons: thirdByOrder.lessonId,
        },
        $inc: { totalXp: 80 },
        $set: {
          [`rewardGrants.p_${pCrashId}`]: String(pendingAttempt._id),
          [`rewardGrants.l_${thirdByOrder.lessonId}`]: String(pendingAttempt._id),
        },
      },
      { upsert: true, new: true }
    );

    // Archive lesson before client retries
    await request(app)
      .patch(`/api/lessons/${thirdByOrder.lessonId}/archive`)
      .set('Authorization', `Bearer ${fullAdminToken}`)
      .expect(200);

    // Replay with X-Idempotency-Key finalizes pending attempt with exact xpAwarded=80 and zero double XP
    const recovered = await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learnerBToken}`)
      .set('X-Idempotency-Key', `${RUN_PREFIX}-idem-crash`)
      .send({
        courseId: COURSE_ID,
        lessonId: thirdByOrder.lessonId,
        answers: { [pCrashId]: 'return' },
      })
      .expect(200);

    expect(recovered.body.replayed).toBe(true);
    expect(recovered.body.data.xpAwarded).toBe(80);
    expect(recovered.body.data.totalXp).toBe(80);

    // Second replay stays idempotent and returns completed attempt
    const secondReplay = await request(app)
      .post('/api/puzzles/submit')
      .set('Authorization', `Bearer ${learnerBToken}`)
      .set('X-Idempotency-Key', `${RUN_PREFIX}-idem-crash`)
      .send({
        courseId: COURSE_ID,
        lessonId: thirdByOrder.lessonId,
        answers: { [pCrashId]: 'return' },
      })
      .expect(200);
    expect(secondReplay.body.data.xpAwarded).toBe(80);
    expect(secondReplay.body.data.totalXp).toBe(80);
  });
});
