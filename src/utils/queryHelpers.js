/**
 * Execute a Mongoose query with `.lean()` when running against real Mongoose,
 * while remaining compatible with lightweight chainable test mocks.
 */
function asLean(query) {
  return query && typeof query.lean === 'function' ? query.lean() : query;
}

function formatAttemptDate(dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

module.exports = { asLean, formatAttemptDate };
