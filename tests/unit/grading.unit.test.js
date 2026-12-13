const {
  normalizeAnswer,
  isAnswerMatch,
  gradePuzzleBatch,
} = require('../../src/services/gradingService');
const { toLessonDto, toPuzzleDto } = require('../../src/utils/dtos');

describe('Grading Service & Response DTOs (Unit)', () => {
  it('should trim whitespace, collapse spaces, and normalize single quotes', () => {
    expect(normalizeAnswer("  'Click   me'  ")).toBe('"Click me"');
    expect(normalizeAnswer(null)).toBe('');
  });

  it('should match accepted answers case-insensitively after normalization', () => {
    expect(isAnswerMatch(['props', 'Props'], '  props  ')).toBe(true);
    expect(isAnswerMatch(['"Click me"'], "'click  me'")).toBe(true);
    expect(isAnswerMatch(['function'], '')).toBe(false);
    expect(isAnswerMatch(['function'], 'const')).toBe(false);
  });

  it('should grade puzzle batch accurately and compute solved rewards without exposing answers', () => {
    const puzzles = [
      {
        puzzleId: 1,
        topic: 'Props',
        answers: ['props'],
        explanation: 'Secret expl 1',
        xpReward: 25,
      },
      {
        puzzleId: 2,
        topic: 'JSX',
        answers: ['return'],
        explanation: 'Secret expl 2',
        xpReward: 30,
      },
    ];
    const graded = gradePuzzleBatch(puzzles, { 1: 'props', 2: 'wrong' });

    expect(graded.score).toBe(1);
    expect(graded.total).toBe(2);
    expect(graded.passed).toBe(false);
    expect(graded.missedTopics).toEqual(['JSX']);
    expect(graded.solvedRewards).toEqual([{ puzzleId: 1, xpReward: 25 }]);
  });

  it('should strip answers and explanations via explicit Lesson and Puzzle DTOs', () => {
    const puzzleDto = toPuzzleDto({
      _id: 'secret-mongo-id',
      __v: 0,
      puzzleId: 101,
      courseId: 'react-fundamentals',
      lessonId: 1,
      order: 1,
      topic: 'Components',
      prompt: 'Define function',
      instruction: 'Fill blank',
      fileName: 'App.jsx',
      code: '__BLANK__ App() {}',
      answers: ['function'],
      explanation: 'Functions define components',
      hint: 'Use function keyword',
      xpReward: 25,
    });
    expect(puzzleDto.answers).toBeUndefined();
    expect(puzzleDto.explanation).toBeUndefined();
    expect(puzzleDto._id).toBeUndefined();
    expect(puzzleDto.puzzleId).toBe(101);

    const lessonDto = toLessonDto({
      lessonId: 1,
      courseId: 'react-fundamentals',
      title: 'Intro',
      level: 'Beginner',
      minutes: 2,
      order: 1,
      video: {
        checkpoints: [
          {
            sec: 5,
            prompt: 'Q?',
            label: 'App.jsx',
            code: '...',
            answers: ['x'],
            explanation: 'hidden',
          },
        ],
      },
    });
    expect(lessonDto.video.checkpoints[0].answers).toBeUndefined();
    expect(lessonDto.video.checkpoints[0].explanation).toBeUndefined();
  });
});
