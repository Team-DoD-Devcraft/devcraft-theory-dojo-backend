const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const errorHandler = require('./middleware/errorHandler');

const courseRoutes = require('./routes/courseRoutes');
const lessonRoutes = require('./routes/lessonRoutes');
const puzzleRoutes = require('./routes/puzzleRoutes');
const progressRoutes = require('./routes/progressRoutes');

const app = express();

// 1. Security Headers via Helmet
app.use(helmet());

// 2. Global Rate Limiter (Prevents DDoS and API abuse)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes window
  max: 200, // Limit each IP to 200 requests per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again after 15 minutes.',
  },
});
app.use('/api', limiter);

// 3. CORS Configuration
app.use(
  cors({
    origin: '*', // Allows local frontend apps in dev/staging
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// 4. Body Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 5. HTTP Logging (disabled during automated tests)
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// 6. Enterprise Health & Telemetry Endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'devcraft-theory-dojo-backend',
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    uptime: `${Math.floor(process.uptime())} seconds`,
    memoryUsage: `${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`,
    timestamp: new Date().toISOString(),
  });
});

// 7. Core Domain Routes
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
