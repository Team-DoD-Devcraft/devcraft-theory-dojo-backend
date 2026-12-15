const { getEnvConfig } = require('../config/env');
const { verifyToken } = require('../utils/jwt');

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Provide a valid Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  const decoded = await verifyToken(token);
  if (!decoded || !decoded.email) {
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

  const cleanEmail = String(decoded.email).trim().toLowerCase();
  const permissions = Array.isArray(decoded.permissions)
    ? decoded.permissions.map((perm) => String(perm).trim()).filter(Boolean)
    : [];

  req.user = {
    userId: stableUserId,
    email: cleanEmail,
    name: decoded.name || 'Learner',
    role: decoded.role || 'learner',
    permissions,
  };
  return next();
}

function requirePermission(...requiredPermissions) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    const userPermissions = new Set(req.user.permissions || []);
    const hasAccess =
      userPermissions.has('*') ||
      requiredPermissions.every((permission) => userPermissions.has(permission));

    if (!hasAccess) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: missing required permission (${requiredPermissions.join(', ')})`,
      });
    }

    return next();
  };
}

module.exports = { requireAuth, requirePermission };
