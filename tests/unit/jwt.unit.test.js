const crypto = require('crypto');
const { validateEnv } = require('../../src/config/env');
const {
  signDevToken,
  verifyToken,
  verifyTokenWithPublicKey,
  clearJwksCache,
} = require('../../src/utils/jwt');
const { requirePermission } = require('../../src/middleware/auth');

function base64Url(obj) {
  return Buffer.from(JSON.stringify(obj))
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

describe('JWT Asymmetric Verification & Env Validation (Unit)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    clearJwksCache();
    jest.restoreAllMocks();
  });

  it('should fail startup validation in production when MONGO_URI or public key/JWKS is missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.MONGO_URI;
    delete process.env.CLIENT_URL;
    delete process.env.JWKS_URI;
    delete process.env.JWT_PUBLIC_KEY;

    expect(() => validateEnv()).toThrow(/Environment validation failed/);
  });

  it('should pass startup validation in production with required config', () => {
    process.env.NODE_ENV = 'production';
    process.env.MONGO_URI = 'mongodb://localhost:27017/devcraft_theory_dojo';
    process.env.CLIENT_URL = 'https://devcraft.example.com';
    process.env.JWKS_URI = 'https://auth.devcraft.example.com/.well-known/jwks.json';

    const config = validateEnv();
    expect(config.isProduction).toBe(true);
    expect(config.port).toBe(5001);
  });

  it('should sign and verify an RS256 token with valid iss, aud, and exp', async () => {
    const token = signDevToken({
      sub: 'user-123',
      email: 'learner@devcraft.io',
      name: 'Learner',
      permissions: ['course:create'],
    });

    const decoded = await verifyToken(token);
    expect(decoded).not.toBeNull();
    expect(decoded.email).toBe('learner@devcraft.io');
    expect(decoded.iss).toBe('devcraft-auth');
    expect(decoded.aud).toBe('devcraft-services');
    expect(decoded.permissions).toEqual(['course:create']);
  });

  it('should reject tokens signed with unsupported alg (HS256 / none) or wrong issuer/audience', async () => {
    const unsigned = `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url({
      email: 'attacker@devcraft.io',
      iss: 'devcraft-auth',
      aud: 'devcraft-services',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.`;
    expect(await verifyToken(unsigned)).toBeNull();

    const wrongIssuer = signDevToken({ email: 'a@b.com', iss: 'rogue-issuer' });
    expect(await verifyToken(wrongIssuer)).toBeNull();

    const wrongAudience = signDevToken({ email: 'a@b.com', aud: 'other-app' });
    expect(await verifyToken(wrongAudience)).toBeNull();

    const expired = signDevToken({ email: 'a@b.com' }, -10);
    expect(await verifyToken(expired)).toBeNull();
  });

  it('should verify RS256 token via external PEM public key and JWK endpoint', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url({ alg: 'RS256', typ: 'JWT', kid: 'auth-key-1' });
    const payload = base64Url({
      sub: 'u-1',
      email: 'jwks@devcraft.io',
      iss: 'devcraft-auth',
      aud: 'devcraft-services',
      iat: now,
      exp: now + 300,
    });
    const sig = crypto
      .sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    const token = `${header}.${payload}.${sig}`;
    const direct = verifyTokenWithPublicKey(token, publicKey);
    expect(direct?.email).toBe('jwks@devcraft.io');

    const jwk = publicKey.export({ format: 'jwk' });
    process.env.JWKS_URI = 'http://auth-service:5000/.well-known/jwks.json';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ keys: [{ ...jwk, kid: 'auth-key-1', use: 'sig', alg: 'RS256' }] }),
    });

    const verifiedViaJwks = await verifyToken(token);
    expect(verifiedViaJwks?.email).toBe('jwks@devcraft.io');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('should enforce granular permissions via requirePermission middleware', () => {
    const middleware = requirePermission('course:create');
    const next = jest.fn();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    middleware({ user: { permissions: [] } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    middleware({ user: { permissions: ['course:create'] } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
