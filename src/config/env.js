const DEFAULT_VIDEO_HOSTS = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
  'res.cloudinary.com',
  'commondatastorage.googleapis.com',
];

function parsePort(rawPort, fallback = 5001) {
  if (rawPort === undefined || rawPort === '') return fallback;
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT configuration: "${rawPort}"`);
  }
  return parsed;
}

function parsePoolSize(rawPoolSize, fallback = 10) {
  if (rawPoolSize === undefined || rawPoolSize === '') return fallback;
  const parsed = Number(rawPoolSize);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error(`Invalid DB_MAX_POOL_SIZE configuration: "${rawPoolSize}"`);
  }
  return parsed;
}

function getDefaultCourseId() {
  return (process.env.DEFAULT_COURSE_ID || 'react-fundamentals').trim();
}

function parseAllowedVideoHosts(rawHosts) {
  const extra = (rawHosts || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_VIDEO_HOSTS, ...extra]));
}

function getEnvConfig() {
  const nodeEnv = (process.env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';
  const isStaging = nodeEnv === 'staging';
  const isDevOrTest = nodeEnv === 'development' || nodeEnv === 'test';
  const isDeployedEnv = !isDevOrTest;
  const port = parsePort(process.env.PORT, 5001);
  const mongoUri = (process.env.MONGO_URI || '').trim();
  const clientUrl = (
    process.env.CLIENT_URL || (isDeployedEnv ? '' : 'http://localhost:5173')
  ).trim();
  const jwtIssuer = (process.env.JWT_ISSUER || 'devcraft-auth').trim();
  const jwtAudience = (process.env.JWT_AUDIENCE || 'devcraft-services').trim();
  const jwksUri = (process.env.JWKS_URI || '').trim();
  const jwtPublicKey = (process.env.JWT_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();
  const jwtPrivateKey = (process.env.JWT_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const enableDevSession = isDevOrTest && process.env.ENABLE_DEV_SESSION !== 'false';
  const enableContentArchiving = process.env.ENABLE_CONTENT_ARCHIVING !== 'false';
  const allowedVideoHosts = parseAllowedVideoHosts(process.env.ALLOWED_VIDEO_HOSTS);
  const defaultCourseId = getDefaultCourseId();
  const dbMaxPoolSize = parsePoolSize(process.env.DB_MAX_POOL_SIZE, 10);

  return {
    nodeEnv,
    isProduction,
    isStaging,
    isDevOrTest,
    isDeployedEnv,
    port,
    mongoUri,
    clientUrl,
    jwtIssuer,
    jwtAudience,
    jwksUri,
    jwtPublicKey,
    jwtPrivateKey,
    enableDevSession,
    enableContentArchiving,
    allowedVideoHosts,
    defaultCourseId,
    dbMaxPoolSize,
  };
}

function validateEnv() {
  const config = getEnvConfig();
  const errors = [];

  if (config.isDeployedEnv) {
    if (!config.mongoUri) {
      errors.push(`MONGO_URI is required in ${config.nodeEnv}.`);
    }
    if (!config.clientUrl) {
      errors.push(`CLIENT_URL is required in ${config.nodeEnv}.`);
    }
    if (!config.jwksUri && !config.jwtPublicKey) {
      errors.push(
        `Either JWKS_URI or JWT_PUBLIC_KEY is required in ${config.nodeEnv} for asymmetric JWT verification.`
      );
    }
  } else if (!config.mongoUri) {
    console.warn(
      '[Config Warning] MONGO_URI is not set. Database readiness checks will report unavailable.'
    );
  }

  if (errors.length > 0) {
    throw new Error(`Environment validation failed:\n- ${errors.join('\n- ')}`);
  }

  return config;
}

module.exports = { DEFAULT_VIDEO_HOSTS, getDefaultCourseId, getEnvConfig, validateEnv };
