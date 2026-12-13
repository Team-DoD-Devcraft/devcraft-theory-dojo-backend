function parsePort(rawPort, fallback = 5001) {
  if (rawPort === undefined || rawPort === '') return fallback;
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT configuration: "${rawPort}"`);
  }
  return parsed;
}

function getEnvConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = parsePort(process.env.PORT, 5001);
  const mongoUri = (process.env.MONGO_URI || '').trim();
  const clientUrl = (
    process.env.CLIENT_URL || (nodeEnv === 'production' ? '' : 'http://localhost:5173')
  ).trim();
  const jwtIssuer = (process.env.JWT_ISSUER || 'devcraft-auth').trim();
  const jwtAudience = (process.env.JWT_AUDIENCE || 'devcraft-services').trim();
  const jwksUri = (process.env.JWKS_URI || '').trim();
  const jwtPublicKey = (process.env.JWT_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();
  const jwtPrivateKey = (process.env.JWT_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const enableDevSession = nodeEnv !== 'production' && process.env.ENABLE_DEV_SESSION !== 'false';

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port,
    mongoUri,
    clientUrl,
    jwtIssuer,
    jwtAudience,
    jwksUri,
    jwtPublicKey,
    jwtPrivateKey,
    enableDevSession,
  };
}

function validateEnv() {
  const config = getEnvConfig();
  const errors = [];

  if (config.isProduction) {
    if (!config.mongoUri) {
      errors.push('MONGO_URI is required in production.');
    }
    if (!config.clientUrl) {
      errors.push('CLIENT_URL is required in production.');
    }
    if (!config.jwksUri && !config.jwtPublicKey) {
      errors.push(
        'Either JWKS_URI or JWT_PUBLIC_KEY is required in production for asymmetric JWT verification.'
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

module.exports = { getEnvConfig, validateEnv };
