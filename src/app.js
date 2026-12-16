const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const { getEnvConfig } = require('./config/env');
const { apiRateLimiter } = require('./middleware/rateLimiters');
const requestLogger = require('./middleware/requestLogger');
const errorHandler = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const courseRoutes = require('./routes/courseRoutes');
const lessonRoutes = require('./routes/lessonRoutes');
const puzzleRoutes = require('./routes/puzzleRoutes');
const progressRoutes = require('./routes/progressRoutes');

const app = express();

if (getEnvConfig().isProduction) {
  app.set('trust proxy', 1);
}

// 1. Security Headers via Helmet
app.use(helmet());

// 2. Global Rate Limiter
app.use('/api', apiRateLimiter);

// 3. CORS Configuration (browser origin filter; never replaces JWT/permission checks)
app.use(
  cors({
    origin: (origin, cb) => {
      const { clientUrl, isProduction } = getEnvConfig();
      if (!origin || (clientUrl && origin === clientUrl)) {
        return cb(null, true);
      }
      if (!isProduction && origin.startsWith('http://localhost:')) {
        return cb(null, true);
      }
      return cb(new Error('Not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// 4. Body Parsers
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// 5. Structured Request-ID Logging
app.use(requestLogger);

// 6. Liveness & Readiness Probes
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'devcraft-theory-dojo-backend',
  });
});

app.get('/api/ready', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  if (!isDbConnected) {
    return res.status(503).json({
      status: 'not_ready',
    });
  }
  return res.status(200).json({
    status: 'ready',
  });
});

// 7. Core Domain Routes
app.use('/api/auth', authRoutes);
app.use('/api/admin/courses', courseRoutes.adminRouter);
app.use('/api/courses', courseRoutes);
app.use('/api/lessons', lessonRoutes);
app.use('/api/puzzles', puzzleRoutes);
app.use('/api/progress', progressRoutes);

// Root informational endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'DevCraft Theory Dojo Microservice API',
    status: 'Active',
    healthCheck: '/api/health',
    documentation: 'See README.md for endpoint specifications',
  });
});

// Global Error Handler
app.use(errorHandler);

module.exports = app;
