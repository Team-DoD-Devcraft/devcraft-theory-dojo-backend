const crypto = require('crypto');
const { getEnvConfig } = require('../config/env');

class JwksUnavailableError extends Error {
  constructor(message = 'Authentication provider JWKS endpoint unavailable') {
    super(message);
    this.name = 'JwksUnavailableError';
  }
}

const SUPPORTED_ALGORITHMS = {
  RS256: { digest: 'RSA-SHA256', dsaEncoding: undefined },
  ES256: { digest: 'SHA256', dsaEncoding: 'ieee-p1363' },
};

const DEV_KEY_ID = 'devcraft-dev-rsa-1';
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;

let devKeyPair = null;
let jwksCache = { uri: '', expiresAt: 0, keysByKid: new Map(), fallbackKey: null };

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecodeToBuffer(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function getDevKeyPair() {
  const { isDeployedEnv, jwtPrivateKey, jwtPublicKey } = getEnvConfig();
  if (isDeployedEnv) {
    throw new Error('Development RSA keypair is disabled in staging and production.');
  }

  if (jwtPrivateKey && jwtPublicKey) {
    return {
      privateKey: crypto.createPrivateKey(jwtPrivateKey),
      publicKey: crypto.createPublicKey(jwtPublicKey),
    };
  }

  if (!devKeyPair) {
    devKeyPair = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
  }

  return {
    privateKey: crypto.createPrivateKey(devKeyPair.privateKey),
    publicKey: crypto.createPublicKey(devKeyPair.publicKey),
  };
}

function clearJwksCache() {
  jwksCache = { uri: '', expiresAt: 0, keysByKid: new Map(), fallbackKey: null };
}

async function fetchJwksKeys(jwksUri) {
  let response;
  try {
    response = await fetch(jwksUri, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    throw new JwksUnavailableError(
      `Failed to reach JWKS endpoint: ${err?.message || 'network error'}`
    );
  }
  if (!response.ok) {
    throw new JwksUnavailableError(`Failed to fetch JWKS (${response.status})`);
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new JwksUnavailableError('JWKS endpoint returned malformed JSON');
  }
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  const keysByKid = new Map();
  let fallbackKey = null;

  for (const jwk of keys) {
    if (jwk.use && jwk.use !== 'sig') continue;
    const keyObj = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    if (jwk.kid) {
      keysByKid.set(jwk.kid, keyObj);
    }
    if (!fallbackKey) {
      fallbackKey = keyObj;
    }
  }

  jwksCache = {
    uri: jwksUri,
    expiresAt: Date.now() + JWKS_CACHE_TTL_MS,
    keysByKid,
    fallbackKey,
  };
}

async function resolvePublicKey(kid) {
  const { jwksUri, jwtPublicKey, enableDevSession } = getEnvConfig();

  if (jwksUri) {
    const cacheValid =
      jwksCache.uri === jwksUri &&
      Date.now() < jwksCache.expiresAt &&
      (!kid || jwksCache.keysByKid.has(kid));

    if (!cacheValid) {
      await fetchJwksKeys(jwksUri);
    }

    if (kid && jwksCache.keysByKid.has(kid)) {
      return jwksCache.keysByKid.get(kid);
    }
    return kid ? null : jwksCache.fallbackKey;
  }

  if (jwtPublicKey) {
    return crypto.createPublicKey(jwtPublicKey);
  }

  if (enableDevSession) {
    return getDevKeyPair().publicKey;
  }

  return null;
}

function validateClaims(payload, expectedIssuer, expectedAudience) {
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= now) {
    return false;
  }
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || payload.nbf > now)) {
    return false;
  }
  if (payload.iss !== expectedIssuer) {
    return false;
  }

  const aud = payload.aud;
  const audMatches = Array.isArray(aud) ? aud.includes(expectedAudience) : aud === expectedAudience;
  return audMatches;
}

function verifyTokenWithPublicKey(token, publicKey, overrides = {}) {
  if (!token || typeof token !== 'string' || !publicKey) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecodeToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecodeToBuffer(payloadB64).toString('utf8'));
  } catch {
    return null;
  }

  const algSpec = SUPPORTED_ALGORITHMS[header?.alg];
  if (!algSpec) {
    return null;
  }

  const keyInput = algSpec.dsaEncoding
    ? { key: publicKey, dsaEncoding: algSpec.dsaEncoding }
    : publicKey;

  let signatureValid;
  try {
    signatureValid = crypto.verify(
      algSpec.digest,
      Buffer.from(`${headerB64}.${payloadB64}`),
      keyInput,
      base64UrlDecodeToBuffer(sigB64)
    );
  } catch {
    return null;
  }

  if (!signatureValid) return null;

  const config = getEnvConfig();
  const expectedIssuer = overrides.issuer || config.jwtIssuer;
  const expectedAudience = overrides.audience || config.jwtAudience;

  if (!validateClaims(payload, expectedIssuer, expectedAudience)) {
    return null;
  }

  return payload;
}

async function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  try {
    header = JSON.parse(base64UrlDecodeToBuffer(parts[0]).toString('utf8'));
  } catch {
    return null;
  }

  if (!SUPPORTED_ALGORITHMS[header?.alg]) {
    return null;
  }

  try {
    const publicKey = await resolvePublicKey(header.kid);
    return verifyTokenWithPublicKey(token, publicKey);
  } catch (err) {
    if (err instanceof JwksUnavailableError) {
      if (getEnvConfig().nodeEnv !== 'test') {
        console.error(
          JSON.stringify({
            level: 'error',
            timestamp: new Date().toISOString(),
            message: err.message,
          })
        );
      }
      throw err;
    }
    return null;
  }
}

function signDevToken(payload, expiresInSeconds = 60 * 60 * 24) {
  const { enableDevSession, jwtIssuer, jwtAudience } = getEnvConfig();
  if (!enableDevSession) {
    throw new Error('Development token signing is disabled in this environment.');
  }

  const { privateKey } = getDevKeyPair();
  const now = Math.floor(Date.now() / 1000);

  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: DEV_KEY_ID }));
  const payloadB64 = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iss: payload.iss || jwtIssuer,
      aud: payload.aud || jwtAudience,
      iat: now,
      exp: now + expiresInSeconds,
    })
  );

  const signature = crypto.sign(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    privateKey
  );
  return `${headerB64}.${payloadB64}.${base64UrlEncode(signature)}`;
}

module.exports = {
  JwksUnavailableError,
  signDevToken,
  verifyToken,
  verifyTokenWithPublicKey,
  clearJwksCache,
};
