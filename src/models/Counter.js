const mongoose = require('mongoose');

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

async function upsertFloorWithRetry(key, floorValue) {
  const numericFloor = Number(floorValue);
  if (!Number.isInteger(numericFloor) || numericFloor < 1) return;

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

async function allocateNextId(key, minFloor = 0) {
  await upsertFloorWithRetry(key, minFloor);

  try {
    const updated = await Counter.findOneAndUpdate(
      { _id: key },
      { $inc: { seq: 1 } },
      { upsert: true, new: true }
    );
    return updated.seq;
  } catch (err) {
    if (err && err.code === 11000) {
      const retried = await Counter.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: 1 } },
        { new: true }
      );
      return retried.seq;
    }
    throw err;
  }
}

async function syncCounterFloor(key, value) {
  await upsertFloorWithRetry(key, value);
}

module.exports = {
  Counter,
  allocateNextId,
  syncCounterFloor,
};
