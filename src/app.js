const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const errorHandler = require('./middleware/errorHandler');

const courseRoutes = require('./routes/courseRoutes');
const lessonRoutes = require('./routes/lessonRoutes');
const puzzleRoutes = require('./routes/puzzleRoutes');
const progressRoutes = require('./routes/progressRoutes');

const app = express();

// Middleware
app.use(
  cors({
    origin: '*', // For university testing, allow local react apps
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json());
app.use(morgan('dev'));

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'devcraft-theory-dojo-backend',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/courses', courseRoutes);
app.use('/api/lessons', lessonRoutes);
app.use('/api/puzzles', puzzleRoutes);
app.use('/api/progress', progressRoutes);

// Root route
app.get('/', (req, res) => {
  res.json({
    message: 'DevCraft Theory Dojo API Service is running.',
    docs: '/api/health',
  });
});

// Global Error Handler Middleware
app.use(errorHandler);

module.exports = app;
