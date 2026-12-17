const crypto = require('crypto');
const { validateEnv } = require('../../src/config/env');
const {
  JwksUnavailableError,
  signDevToken,
  verifyToken,
  verifyTokenWithPublicKey,
  clearJwksCache,
} = require('../../src/utils/jwt');
const { requireAuth, requirePermission } = require('../../src/middleware/auth');
const Lesson = require('../../src/models/Lesson');
const { generateLocalDevAdminToken } = require('../../scripts/printDevAdminToken');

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

  it('should enforce startup validation and disable dev token minting outside development and test', () => {
    for (const deployedEnv of ['staging', 'production', 'preview']) {
      process.env.NODE_ENV = deployedEnv;
      delete process.env.MONGO_URI;
      delete process.env.CLIENT_URL;
      delete process.env.JWKS_URI;
      delete process.env.JWT_PUBLIC_KEY;

      expect(() => validateEnv()).toThrow(/Environment validation failed/);
      expect(() => signDevToken({ sub: 'u-1', email: 'a@b.com' })).toThrow(/disabled/);
      expect(() => generateLocalDevAdminToken()).toThrow(/disabled/);
    }
  });

  it('should require a matching configured local RSA keypair for CLI server-verifiable dev admin tokens', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_PRIVATE_KEY;
    delete process.env.JWT_PUBLIC_KEY;
    delete process.env.JWKS_URI;

    expect(() => generateLocalDevAdminToken({ requireServerVerifiableKey: true })).toThrow(
      /JWT_PRIVATE_KEY and JWT_PUBLIC_KEY/
    );

    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
    process.env.JWT_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });

    const minted = generateLocalDevAdminToken({ requireServerVerifiableKey: true });
    expect(minted.usesConfiguredKeyPair).toBe(true);
    expect(verifyTokenWithPublicKey(minted.token, publicKey)?.role).toBe('admin');

    process.env.JWKS_URI = 'https://auth.devcraft.example.com/.well-known/jwks.json';
    expect(() => generateLocalDevAdminToken({ requireServerVerifiableKey: true })).toThrow(
      /JWKS_URI/
    );
  });

  it('should reject tokens missing immutable sub claim in staging and production', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url({ alg: 'RS256', typ: 'JWT', kid: 'prod-key-1' });
    const payloadWithoutSub = base64Url({
      email: 'mutable.email@devcraft.io',
      iss: 'devcraft-auth',
      aud: 'devcraft-services',
      iat: now,
      exp: now + 300,
    });
    const sig = crypto
      .sign('RSA-SHA256', Buffer.from(`${header}.${payloadWithoutSub}`), privateKey)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
    const tokenWithoutSub = `${header}.${payloadWithoutSub}.${sig}`;

    for (const deployedEnv of ['staging', 'production']) {
      process.env.NODE_ENV = deployedEnv;
      process.env.JWT_PUBLIC_KEY = publicPem;

      const req = { headers: { authorization: `Bearer ${tokenWithoutSub}` } };
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      const next = jest.fn();

      await requireAuth(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('should omit redundant Mongoose subdocument _id fields on Lesson embedded arrays', () => {
    const doc = new Lesson({
      lessonId: 100,
      courseId: 'react-fundamentals',
      title: 'Clean Embedded Arrays',
      minutes: 5,
      order: 1,
      sections: [{ sectionId: 's1', title: 'Sec 1', body: 'Body' }],
      resources: [{ resourceId: 'r1', label: 'Starter', kind: 'code', url: '' }],
      video: {
        markers: [{ sec: 5, label: 'Marker', checkpoint: true }],
        checkpoints: [{ sec: 5, prompt: 'Q?', code: '__BLANK__', answers: ['ans'] }],
      },
    });
    const plain = doc.toObject();
    expect(plain._id).toBeDefined();
    expect(plain.sections[0]._id).toBeUndefined();
    expect(plain.resources[0]._id).toBeUndefined();
    expect(plain.video.markers[0]._id).toBeUndefined();
    expect(plain.video.checkpoints[0]._id).toBeUndefined();
  });

  it('should throw JwksUnavailableError and return 503 when JWKS endpoint fails', async () => {
    const token = signDevToken({
      sub: 'user-jwks-outage',
      email: 'jwks@devcraft.io',
      role: 'learner',
      permissions: [],
    });

    process.env.JWKS_URI = 'https://auth.devcraft.example.com/.well-known/jwks.json';
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 });

    await expect(verifyToken(token)).rejects.toBeInstanceOf(JwksUnavailableError);

    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
});
