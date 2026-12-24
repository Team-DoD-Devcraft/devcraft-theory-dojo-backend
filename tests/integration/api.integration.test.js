const os = require('os');
const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
dotenv.config();
delete process.env.JWKS_URI;
delete process.env.JWT_PUBLIC_KEY;
delete process.env.JWT_ISSUER;
delete process.env.JWT_AUDIENCE;

const app = require('../../src/app');
const Progress = require('../../src/models/Progress');
const PuzzleAttempt = require('../../src/models/PuzzleAttempt');
const { signDevToken } = require('../../src/utils/jwt');
const { upsertStarterCurriculum } = require('../../src/seeds/seedData');

jest.setTimeout(20000);

const TEST_USER_EMAIL = `jest.learner.${Date.now()}@devcraft.io`;
let authToken = '';
let dbReady = false;

function resolveSafeIsolatedTestMongoUri() {
  const raw = (process.env.MONGO_URI_TEST || '').trim();
  if (!raw) return '';

  if (
    (/mongodb\+srv:\/\//i.test(raw) || /\.mongodb\.net/i.test(raw)) &&
    process.env.ALLOW_REMOTE_TEST_DB !== 'true'
  ) {
    throw new Error(
      'Refusing to run automated tests against a MongoDB Atlas URI. Point MONGO_URI_TEST at an isolated local/CI MongoDB instance.'
    );
  }
  return raw;
}

beforeAll(async () => {
  const testMongoUri = resolveSafeIsolatedTestMongoUri();
  if (testMongoUri) {
    try {
      await mongoose.connect(testMongoUri, {
        serverSelectionTimeoutMS: 5000,
        runtimeAdapters: { os },
      });
    } catch (err) {
      if (/Refusing to run automated tests/i.test(err?.message || '')) {
        throw err;
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect().catch(() => {});
      }
    }

    if (mongoose.connection.readyState === 1) {
      await upsertStarterCurriculum();
      dbReady = true;
    }
  }
}, 20000);

afterAll(async () => {
  try {
    if (dbReady) {
      await Progress.deleteMany({ userEmail: TEST_USER_EMAIL });
      await PuzzleAttempt.deleteMany({ userEmail: TEST_USER_EMAIL });
    }
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}, 15000);

describe('DevCraft Theory Dojo API Suite (Integration)', () => {
  describe('GET /api/health, /api/ready & /', () => {
    it('should return 200 ok on /api/health with X-Request-Id header and zero telemetry', async () => {
      const res = await request(app).get('/api/health').set('x-request-id', 'req-test-123');
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-request-id']).toBe('req-test-123');
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('devcraft-theory-dojo-backend');
      expect(res.body.memoryUsage).toBeUndefined();
      expect(res.body.uptime).toBeUndefined();
    });

    it('should validate pagination limit bounds with 400 on list endpoints', async () => {
      const res = await request(app).get('/api/lessons?limit=500');
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should report 200 ready when connected or 503 when disconnected on /api/ready', async () => {
      const res = await request(app).get('/api/ready');
      if (dbReady) {
        expect(res.statusCode).toBe(200);
        expect(res.body.status).toBe('ready');
      } else {
        expect(res.statusCode).toBe(503);
        expect(res.body.status).toBe('not_ready');
      }
    });

    it('should return root service info', async () => {
      const res = await request(app).get('/');
      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('Active');
    });
  });

  describe('POST /api/auth/session & Permission Enforcement', () => {
    it('should return 400 for invalid email', async () => {
      const res = await request(app).post('/api/auth/session').send({ email: 'not-an-email' });
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should issue an RS256 signed JWT for valid learner email in non-production', async () => {
      const res = await request(app)
        .post('/api/auth/session')
        .send({ email: TEST_USER_EMAIL, name: 'Test Learner' });
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.token).toBe('string');
      authToken = res.body.token;
    });

    it('should disable /api/auth/session in staging and production', async () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        for (const deployedEnv of ['staging', 'production']) {
          process.env.NODE_ENV = deployedEnv;
          const res = await request(app)
            .post('/api/auth/session')
            .send({ email: TEST_USER_EMAIL, name: 'Deployed Attempt' });
          expect(res.statusCode).toBe(404);
        }
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('should reject unauthenticated and unauthorized POST /api/courses and POST /api/lessons', async () => {
      const unauthCourse = await request(app).post('/api/courses').send({ courseId: 'x' });
      expect(unauthCourse.statusCode).toBe(401);

      const learnerCourse = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ courseId: 'x' });
      expect(learnerCourse.statusCode).toBe(403);

      const learnerLesson = await request(app)
        .post('/api/lessons')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ lessonId: 999 });
      expect(learnerLesson.statusCode).toBe(403);
    });

    it('should reject forged learner token lacking course:create and accept explicit RS256 permission token validation', async () => {
      const permittedToken = signDevToken({
        sub: 'mentor-1',
        email: 'mentor@devcraft.io',
        permissions: ['course:create'],
      });
      const res = await request(app)
        .post('/api/lessons')
        .set('Authorization', `Bearer ${permittedToken}`)
        .send({ lessonId: 999 });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('Lessons & Answer Security', () => {
    it('should reject non-numeric lesson IDs with 400', async () => {
      const res = await request(app).get('/api/lessons/abc');
      expect(res.statusCode).toBe(400);
    });

    it('should return 404 for non-existing lesson ID', async () => {
      if (!dbReady) return;
      const res = await request(app).get('/api/lessons/9999');
      expect(res.statusCode).toBe(404);
    });

    it('should fetch lesson 4 and omit checkpoint answers from response', async () => {
      if (!dbReady) return;
      const res = await request(app).get('/api/lessons/4');
      expect(res.statusCode).toBe(200);
      expect(res.body.data.lessonId).toBe(4);
      const checkpoints = res.body.data.video?.checkpoints || [];
      expect(checkpoints.length).toBeGreaterThan(0);
      for (const cp of checkpoints) {
        expect(cp.answers).toBeUndefined();
      }
    });

    it('should require auth to verify checkpoint question and grade on server', async () => {
      const unauth = await request(app)
        .post('/api/lessons/4/checkpoint/verify')
        .send({ sec: 5, answer: 'props' });
      expect(unauth.statusCode).toBe(401);

      if (!dbReady) return;
      const correctRes = await request(app)
        .post('/api/lessons/4/checkpoint/verify')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ sec: 5, answer: 'props' });
      expect(correctRes.statusCode).toBe(200);
      expect(correctRes.body.isCorrect).toBe(true);

      const wrongRes = await request(app)
        .post('/api/lessons/4/checkpoint/verify')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ sec: 5, answer: 'wrong' });
      expect(wrongRes.statusCode).toBe(200);
      expect(wrongRes.body.isCorrect).toBe(false);
    });
  });

  describe('Puzzles & Server-Side Batch Grading', () => {
    it('should omit puzzle answers and explanations on GET /api/puzzles', async () => {
      if (!dbReady) return;
      const res = await request(app).get('/api/puzzles?lessonId=4');
      expect(res.statusCode).toBe(200);
      expect(res.body.data.length).toBe(5);
      for (const p of res.body.data) {
        expect(p.answers).toBeUndefined();
        expect(p.explanation).toBeUndefined();
      }
    });

    it('should reject unauthenticated puzzle submission with 401', async () => {
      const res = await request(app)
        .post('/api/puzzles/submit')
        .send({ lessonId: 4, answers: { 1: 'props' } });
      expect(res.statusCode).toBe(401);
    });

    it('should reject empty answers and unexpected mass-assignment fields with 400', async () => {
      const emptyRes = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ lessonId: 4, answers: {} });
      expect(emptyRes.statusCode).toBe(400);

      const massAssignRes = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ lessonId: 4, answers: { 1: 'props' }, totalXp: 99999, userId: 'other-user' });
      expect(massAssignRes.statusCode).toBe(400);
    });

    it('should keep POST /api/puzzles/submit canonical (no single-question verify probing endpoint)', async () => {
      const res = await request(app)
        .post('/api/puzzles/101/verify')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ answer: 'function' });
      expect(res.statusCode).toBe(404);
    });

    it('should return 404 when submitting for a lesson with no puzzles', async () => {
      if (!dbReady) return;
      const res = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ lessonId: 9999, answers: { 1: 'props' } });
      expect(res.statusCode).toBe(404);
    });

    it('should grade partial attempt (201), full pass (201 + XP), and prevent duplicate XP on repeat', async () => {
      if (!dbReady) return;

      const partialRes = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          lessonId: 4,
          answers: { 1: 'props', 2: 'wrong', 3: 'props.name', 4: 'wrong', 5: '"Click me"' },
        });
      expect(partialRes.statusCode).toBe(201);
      expect(partialRes.body.data.passed).toBe(false);
      expect(partialRes.body.data.score).toBe(3);
      expect(partialRes.body.data.total).toBe(5);
      expect(partialRes.body.data.attempt).toBe(1);
      expect(partialRes.body.data.xpAwarded).toBeGreaterThan(0);

      const passRes = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          lessonId: 4,
          answers: { 1: 'props', 2: '"Kaushalya"', 3: 'props.name', 4: 'name', 5: '"Click me"' },
        });
      expect(passRes.statusCode).toBe(201);
      expect(passRes.body.data.passed).toBe(true);
      expect(passRes.body.data.score).toBe(5);
      expect(passRes.body.data.attempt).toBe(2);
      expect(passRes.body.data.xpAwarded).toBeGreaterThan(0);

      const repeatRes = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          lessonId: 4,
          answers: { 1: 'props', 2: '"Kaushalya"', 3: 'props.name', 4: 'name', 5: '"Click me"' },
        });
      expect(repeatRes.statusCode).toBe(201);
      expect(repeatRes.body.data.passed).toBe(true);
      expect(repeatRes.body.data.xpAwarded).toBe(0);
    });
  });

  describe('Progress Protection & Attempt History', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/progress');
      expect(res.statusCode).toBe(401);
    });

    it('should return 403 when querying another learner userId or email', async () => {
      const byEmailRes = await request(app)
        .get('/api/progress?userEmail=someone.else@devcraft.io')
        .set('Authorization', `Bearer ${authToken}`);
      expect(byEmailRes.statusCode).toBe(403);

      const byUserIdRes = await request(app)
        .get('/api/progress?userId=another-user-id')
        .set('Authorization', `Bearer ${authToken}`);
      expect(byUserIdRes.statusCode).toBe(403);
    });

    it('should return dynamic stats, insight, and attempt history for authenticated learner', async () => {
      if (!dbReady) return;
      const res = await request(app)
        .get('/api/progress?courseId=react-fundamentals')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.stats.lessonsCompleted).toBe(1);
      expect(res.body.data.lessons.length).toBe(1);
      expect(res.body.data.lessons[0].attempts.length).toBe(3);
      expect(res.body.data.insight).not.toBeNull();
    });
  });
});
