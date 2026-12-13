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

function gradePuzzleBatch(puzzles = [], submittedAnswers = {}) {
  const results = puzzles.map((q) => {
    const submitted = submittedAnswers[q.puzzleId] ?? submittedAnswers[String(q.puzzleId)] ?? '';
    const userAnswer = typeof submitted === 'string' ? submitted : '';
    const isCorrect = isAnswerMatch(q.answers, userAnswer);

    return {
      puzzleId: q.puzzleId,
      topic: q.topic,
      userAnswer,
      correctAnswer: q.answers?.[0] || '',
      explanation: q.explanation || '',
      isCorrect,
      xpReward: q.xpReward || 25,
    };
  });

  const score = results.filter((r) => r.isCorrect).length;
  const total = puzzles.length;
  const passed = total > 0 && score === total;
  const missedTopics = results.filter((r) => !r.isCorrect).map((r) => r.topic);
  const solvedRewards = results
    .filter((r) => r.isCorrect)
    .map((r) => ({ puzzleId: r.puzzleId, xpReward: r.xpReward }));

  const reviewResults = results.map(({ xpReward: _xpReward, ...review }) => review);

  return {
    results: reviewResults,
    score,
    total,
    passed,
    missedTopics,
    solvedRewards,
  };
}

module.exports = { normalizeAnswer, isAnswerMatch, gradePuzzleBatch };
