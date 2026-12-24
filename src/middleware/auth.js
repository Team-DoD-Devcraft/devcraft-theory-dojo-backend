const { getEnvConfig } = require('../config/env');
const { JwksUnavailableError, verifyToken } = require('../utils/jwt');

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Provide a valid Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  let decoded;
  try {
    decoded = await verifyToken(token);
  } catch (err) {
    if (err instanceof JwksUnavailableError) {
      return res.status(503).json({
        success: false,
        message: 'Authentication service is temporarily unavailable.',
      });
    }
    throw err;
  }
  if (!decoded) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token.',
    });
  }

  const { isDeployedEnv } = getEnvConfig();
  const rawSub = typeof decoded.sub === 'string' ? decoded.sub.trim() : '';
  const rawLegacyUserId = typeof decoded.userId === 'string' ? decoded.userId.trim() : '';

  if (isDeployedEnv && !rawSub) {
    return res.status(401).json({
      success: false,
      message: 'Invalid authentication token: immutable subject (sub) claim is required.',
    });
  }

  const stableUserId = rawSub || rawLegacyUserId;
  if (!stableUserId) {
    return res.status(401).json({
      success: false,
      message: 'Invalid authentication token: missing stable user identifier.',
    });
  }

  const cleanEmail = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  const permissions = Array.isArray(decoded.permissions)
    ? decoded.permissions.map((perm) => String(perm).trim()).filter(Boolean)
    : [];
  const tokenRole =
    decoded.role ||
    (Array.isArray(decoded.roles) && decoded.roles.length > 0 ? decoded.roles[0] : '') ||
    'learner';

  req.user = {
    userId: stableUserId,
    email: cleanEmail,
    name: decoded.name || 'Learner',
    role: tokenRole,
    permissions,
  };
  return next();
}

function hasPermission(user, ...requiredPermissions) {
  if (!user) return false;
  const userPermissions = new Set(user.permissions || []);
  return (
    userPermissions.has('*') ||
    requiredPermissions.every((permission) => userPermissions.has(permission))
  );
}

function requirePermission(...requiredPermissions) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    if (!hasPermission(req.user, ...requiredPermissions)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: missing required permission (${requiredPermissions.join(', ')})`,
      });
    }

    return next();
  };
}

function requireArchivingEnabled(_req, res, next) {
  const { enableContentArchiving } = getEnvConfig();
  if (!enableContentArchiving) {
    return res.status(503).json({
      success: false,
      message:
        'Content archive mutations are temporarily disabled until all archive-unaware reader instances are drained.',
    });
  }
  return next();
}

module.exports = { requireAuth, requirePermission, hasPermission, requireArchivingEnabled };
