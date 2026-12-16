const crypto = require('crypto');
const dotenv = require('dotenv');
const { getEnvConfig } = require('../src/config/env');
const { signDevToken, verifyTokenWithPublicKey } = require('../src/utils/jwt');

const ALL_THEORY_DOJO_ADMIN_PERMISSIONS = [
  'course:read:admin',
  'course:create',
  'course:update',
  'course:archive',
  'lesson:read:admin',
  'lesson:create',
  'lesson:update',
  'lesson:archive',
  'puzzle:read:admin',
  'puzzle:create',
  'puzzle:update',
  'puzzle:archive',
];

function generateLocalDevAdminToken({
  sub = 'dev-admin-local',
  email = 'admin.local@devcraft.io',
  name = 'Local Dev Admin',
  permissions = ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
  expiresInSeconds = 60 * 60 * 4,
  requireServerVerifiableKey = false,
} = {}) {
  const config = getEnvConfig();
  if (config.isDeployedEnv || !config.enableDevSession) {
    throw new Error(
      `Local dev admin token helper is strictly disabled in "${config.nodeEnv}" or when ENABLE_DEV_SESSION=false.`
    );
  }

  const usesConfiguredKeyPair = Boolean(
    !config.jwksUri && config.jwtPrivateKey && config.jwtPublicKey
  );

  if (requireServerVerifiableKey) {
    if (config.jwksUri) {
      throw new Error(
        'JWKS_URI is set; the running server verifies tokens via JWKS rather than a local JWT_PUBLIC_KEY. Unset JWKS_URI for local dev CLI tokens or issue tokens from devcraft-auth-backend.'
      );
    }
    if (!config.jwtPrivateKey || !config.jwtPublicKey) {
      throw new Error(
        'JWT_PRIVATE_KEY and JWT_PUBLIC_KEY must both be configured in .env so a separately running local server can verify tokens minted by this CLI.'
      );
    }
  }

  const token = signDevToken(
    {
      sub,
      email,
      name,
      role: 'admin',
      permissions,
    },
    expiresInSeconds
  );

  if (requireServerVerifiableKey) {
    const publicKeyObj = crypto.createPublicKey(config.jwtPublicKey);
    const verified = verifyTokenWithPublicKey(token, publicKeyObj);
    if (!verified) {
      throw new Error(
        'Configured JWT_PRIVATE_KEY and JWT_PUBLIC_KEY do not form a matching RSA key pair.'
      );
    }
  }

  return {
    token,
    usesConfiguredKeyPair,
  };
}

if (require.main === module) {
  dotenv.config();
  try {
    const result = generateLocalDevAdminToken({ requireServerVerifiableKey: true });
    process.stdout.write(`${result.token}\n`);
  } catch (err) {
    console.error(`[Dev Token Error] ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  ALL_THEORY_DOJO_ADMIN_PERMISSIONS,
  generateLocalDevAdminToken,
};
