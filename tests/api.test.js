const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
dotenv.config();

const app = require('../src/app');
const Progress = require('../src/models/Progress');
const PuzzleAttempt = require('../src/models/PuzzleAttempt');

const TEST_USER_EMAIL = `jest.learner.${Date.now()}@devcraft.io`;
let authToken = '';
let dbReady = false;

beforeAll(async () => {
  if (process.env.MONGO_URI) {
    try {
      await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
      dbReady = mongoose.connection.readyState === 1;
    } catch {
      dbReady = false;
    }
  }
}, 15000);

afterAll(async () => {
  if (dbReady) {
    await Progress.deleteMany({ userEmail: TEST_USER_EMAIL });
    await PuzzleAttempt.deleteMany({ userEmail: TEST_USER_EMAIL });
  }
  await mongoose.disconnect();
});

describe('DevCraft Theory Dojo API Suite', () => {
  describe('GET /api/health & /', () => {
    it('should return 200 OK and online status', async () => {
      const res = await request(app).get('/api/health');
      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('online');
      expect(res.body.service).toBe('devcraft-theory-dojo-backend');
    });

    it('should return root service info', async () => {
      const res = await request(app).get('/');
      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('Active');
    });
  });

  describe('POST /api/auth/session', () => {
    it('should return 400 for invalid email', async () => {
      const res = await request(app).post('/api/auth/session').send({ email: 'not-an-email' });
      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should issue a signed JWT for valid learner email', async () => {
      const res = await request(app)
        .post('/api/auth/session')
        .send({ email: TEST_USER_EMAIL, name: 'Test Learner' });
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.token).toBe('string');
      authToken = res.body.token;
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

    it('should reject empty answers with 400', async () => {
      const res = await request(app)
        .post('/api/puzzles/submit')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ lessonId: 4, answers: {} });
      expect(res.statusCode).toBe(400);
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

      // Attempt 1: partial answers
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
      const partialXp = partialRes.body.data.xpAwarded;
      expect(partialXp).toBeGreaterThan(0);

      // Attempt 2: all correct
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

      // Attempt 3: repeat full submission must award 0 extra XP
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

    it('should return 403 when querying another learner email', async () => {
      if (!dbReady) return;
      const res = await request(app)
        .get('/api/progress?userEmail=someone.else@devcraft.io')
        .set('Authorization', `Bearer ${authToken}`);
      expect(res.statusCode).toBe(403);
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
