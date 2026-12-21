const express = require('express');
const { getEnvConfig } = require('../config/env');
const { signDevToken } = require('../utils/jwt');
const { requireAuth } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

const router = express.Router();

function requireDevSessionEnabled(_req, res, next) {
  const { enableDevSession } = getEnvConfig();
  if (!enableDevSession) {
    return res.status(404).json({
      success: false,
      message:
        'Session helper is disabled in staging and production. Authenticate via devcraft-auth-backend.',
    });
  }
  return next();
}

// @desc    Development-only helper to issue RS256 learner session token until central Auth service is connected
// @route   POST /api/auth/session
router.post(
  '/session',
  requireDevSessionEnabled,
  validate({ body: schemas.sessionBody }),
  (req, res) => {
    const cleanEmail = req.body.email.toLowerCase();
    const cleanName = req.body.name || cleanEmail.split('@')[0];
    const token = signDevToken({
      sub: cleanEmail,
      email: cleanEmail,
      name: cleanName,
      role: 'learner',
      permissions: [],
    });

    return res.status(200).json({
      success: true,
      token,
      user: {
        userId: cleanEmail,
        email: cleanEmail,
        name: cleanName,
        role: 'learner',
        permissions: [],
      },
    });
  }
);

// @desc    Return current authenticated learner
// @route   GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({
    success: true,
    user: req.user,
  });
});

module.exports = router;
