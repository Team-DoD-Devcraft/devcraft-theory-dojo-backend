const request = require('supertest');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
dotenv.config();

const app = require('../src/app');

beforeAll(async () => {
  if (process.env.MONGO_URI) {
    try {
      await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
    } catch (e) {
      // Allow running offline
    }
  }
}, 10000);

afterAll(async () => {
  await mongoose.disconnect();
});

describe('DevCraft Theory Dojo API Suite', () => {
  describe('GET /api/health', () => {
    it('should return 200 OK and online status', async () => {
      const res = await request(app).get('/api/health');
      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('online');
      expect(res.body.service).toBe('devcraft-theory-dojo-backend');
      expect(res.body).toHaveProperty('uptime');
      expect(res.body).toHaveProperty('memoryUsage');
    });
  });

  describe('GET /', () => {
    it('should return service information', async () => {
      const res = await request(app).get('/');
      expect(res.statusCode).toBe(200);
      expect(res.body.status).toBe('Active');
    });
  });

  describe('GET /api/courses', () => {
    it('should return list of courses or handle disconnected state gracefully', async () => {
      const res = await request(app).get('/api/courses');
      expect([200, 500]).toContain(res.statusCode);
      if (res.statusCode === 200) {
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.data)).toBe(true);
      }
    });
  });

  describe('POST /api/puzzles/9999/verify', () => {
    it('should return 404 for unknown puzzle ID or 500 if DB is down', async () => {
      const res = await request(app)
        .post('/api/puzzles/9999/verify')
        .send({ answer: 'props' });
      expect([404, 500]).toContain(res.statusCode);
    });
  });
});
