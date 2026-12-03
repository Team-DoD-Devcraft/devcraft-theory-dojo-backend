function normalizeAnswer(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/'/g, '"').replace(/\s+/g, ' ');
}

function isAnswerMatch(acceptedAnswers = [], submittedValue = '') {
  const normalized = normalizeAnswer(submittedValue);
  if (!normalized) return false;
  return acceptedAnswers.some(
    (ans) => normalizeAnswer(ans).toLowerCase() === normalized.toLowerCase()
  );
}

module.exports = { normalizeAnswer, isAnswerMatch };
