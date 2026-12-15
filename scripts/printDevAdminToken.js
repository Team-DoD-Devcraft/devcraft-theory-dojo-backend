const dotenv = require('dotenv');
const { getEnvConfig } = require('../src/config/env');
const { signDevToken } = require('../src/utils/jwt');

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
} = {}) {
  const config = getEnvConfig();
  if (config.isDeployedEnv || !config.enableDevSession) {
    throw new Error(
      `Local dev admin token helper is strictly disabled in "${config.nodeEnv}" or when ENABLE_DEV_SESSION=false.`
    );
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

  return {
    token,
    usesConfiguredKeyPair: Boolean(config.jwtPrivateKey && config.jwtPublicKey),
  };
}

if (require.main === module) {
  dotenv.config();
  try {
    const result = generateLocalDevAdminToken();
    if (!result.usesConfiguredKeyPair) {
      console.warn(
        '[Notice] JWT_PRIVATE_KEY / JWT_PUBLIC_KEY are not set in .env; set a local RSA keypair in .env so tokens minted across separate CLI and dev-server processes share the same public key.'
      );
    }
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
