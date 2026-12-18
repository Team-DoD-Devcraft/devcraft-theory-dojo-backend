const os = require('os');
const mongoose = require('mongoose');
const { getEnvConfig } = require('./env');

async function connectDB() {
  const { mongoUri, isProduction } = getEnvConfig();
  if (!mongoUri) {
    if (isProduction) {
      throw new Error('Cannot connect to MongoDB: MONGO_URI is missing.');
    }
    console.warn('[Database Warning] Skipping MongoDB connection because MONGO_URI is empty.');
    return null;
  }

  try {
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 5000,
      runtimeAdapters: { os },
    });
    console.log(`[Database] MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (error) {
    console.error(`[Database Error] Connection failed: ${error.message}`);
    if (isProduction) {
      throw error;
    }
    console.warn('[Database Warning] Verify Atlas Network Access and MONGO_URI in .env.');
    return null;
  }
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = { connectDB, disconnectDB };
