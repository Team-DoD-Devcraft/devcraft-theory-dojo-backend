const express = require('express');
const { signToken } = require('../utils/jwt');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// @desc    Issue signed session JWT for learner identity
// @route   POST /api/auth/session
router.post('/session', (req, res) => {
  const { email, name } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({
      success: false,
      message: 'A valid email is required to establish a session.',
    });
  }

  const cleanName = typeof name === 'string' && name.trim() ? name.trim() : cleanEmail.split('@')[0];
  const token = signToken({ email: cleanEmail, name: cleanName });

  return res.status(200).json({
    success: true,
    token,
    user: {
      email: cleanEmail,
      name: cleanName,
    },
  });
});

// @desc    Return current authenticated learner
// @route   GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({
    success: true,
    user: req.user,
  });
});

module.exports = router;
