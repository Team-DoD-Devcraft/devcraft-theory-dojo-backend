const dotenv = require('dotenv');
dotenv.config();

const { validateEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const Progress = require('./models/Progress');
const PuzzleAttempt = require('./models/PuzzleAttempt');
const app = require('./app');

async function startServer() {
  const config = validateEnv();
  const conn = await connectDB();
  if (conn) {
    await Promise.all([Progress.init(), PuzzleAttempt.init()]);
  }

  const server = app.listen(config.port, () => {
    console.log('===============================================');
    console.log(`Theory Dojo API running on port ${config.port}`);
    console.log(`Health: http://localhost:${config.port}/api/health`);
    console.log(`Ready:  http://localhost:${config.port}/api/ready`);
    console.log('===============================================');
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] ${signal} received. Closing HTTP server...`);

    const forceTimer = setTimeout(() => {
      console.error('[Server] Forced exit after shutdown timeout.');
      process.exit(1);
    }, 10000);
    forceTimer.unref();

    server.close(async () => {
      try {
        await disconnectDB();
        clearTimeout(forceTimer);
        console.log('[Server] Shutdown complete.');
        process.exit(0);
      } catch (err) {
        console.error('[Server] Error during database disconnect:', err.message);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((error) => {
  console.error('[Startup Fatal]', error.message);
  process.exit(1);
});
