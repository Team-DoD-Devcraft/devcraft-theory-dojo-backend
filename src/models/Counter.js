const mongoose = require('mongoose');

const MAX_SAFE_COUNTER_ID = Number.MAX_SAFE_INTEGER;

const CounterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    versionKey: false,
  }
);

const Counter = mongoose.model('Counter', CounterSchema);

function assertSafeCounterFloor(value) {
  const numericValue = Number(value);
  if (!Number.isInteger(numericValue) || numericValue < 0) return 0;
  if (numericValue > MAX_SAFE_COUNTER_ID) {
    const err = new Error(`Counter floor exceeds maximum safe integer (${MAX_SAFE_COUNTER_ID}).`);
    err.statusCode = 409;
    throw err;
  }
  return numericValue;
}

async function upsertFloorWithRetry(key, floorValue) {
  const numericFloor = assertSafeCounterFloor(floorValue);
  if (numericFloor < 1) return;

  try {
    await Counter.findOneAndUpdate(
      { _id: key },
      { $max: { seq: numericFloor } },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err && err.code === 11000) {
      await Counter.updateOne({ _id: key }, { $max: { seq: numericFloor } });
      return;
    }
    throw err;
  }
}

async function incrementWithinSafeBound(key, allowUpsert) {
  const updated = await Counter.findOneAndUpdate(
    { _id: key, seq: { $lt: MAX_SAFE_COUNTER_ID } },
    { $inc: { seq: 1 } },
    { ...(allowUpsert ? { upsert: true } : {}), new: true }
  );

  if (!updated || !Number.isSafeInteger(updated.seq)) {
    const exhaustionErr = new Error(
      `Cannot allocate next ${key}: sequence exhausted safe integer bound.`
    );
    exhaustionErr.statusCode = 409;
    throw exhaustionErr;
  }

  return updated.seq;
}

async function allocateNextId(key, minFloor = 0) {
  const numericFloor = assertSafeCounterFloor(minFloor);
  if (numericFloor >= MAX_SAFE_COUNTER_ID) {
    const exhaustionErr = new Error(
      `Cannot allocate next ${key}: sequence exhausted safe integer bound.`
    );
    exhaustionErr.statusCode = 409;
    throw exhaustionErr;
  }

  await upsertFloorWithRetry(key, numericFloor);

  try {
    return await incrementWithinSafeBound(key, true);
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await Counter.findOne({ _id: key });
      if (existing && existing.seq >= MAX_SAFE_COUNTER_ID) {
        const exhaustionErr = new Error(
          `Cannot allocate next ${key}: sequence exhausted safe integer bound.`
        );
        exhaustionErr.statusCode = 409;
        throw exhaustionErr;
      }
      return incrementWithinSafeBound(key, false);
    }
    throw err;
  }
}

const ARCHIVE_SCHEMA_FENCE_KEY = 'schema:archive_active';

async function syncCounterFloor(key, value) {
  await upsertFloorWithRetry(key, value);
}

async function markArchiveFeatureActive() {
  await upsertFloorWithRetry(ARCHIVE_SCHEMA_FENCE_KEY, 1);
}

module.exports = {
  MAX_SAFE_COUNTER_ID,
  ARCHIVE_SCHEMA_FENCE_KEY,
  Counter,
  allocateNextId,
  syncCounterFloor,
  markArchiveFeatureActive,
};
