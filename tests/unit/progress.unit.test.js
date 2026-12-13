const Progress = require('../../src/models/Progress');
const { awardBatchProgressAtomically } = require('../../src/services/progressService');

describe('Atomic XP Deduplication Service (Unit)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should prevent duplicate XP when concurrent requests race on the same puzzle', async () => {
    let solvedInDb = false;

    jest.spyOn(Progress, 'findOne').mockImplementation(async () => ({
      userId: 'user-1',
      userEmail: 'learner@devcraft.io',
      courseId: 'react-fundamentals',
      totalXp: solvedInDb ? 25 : 0,
      streakDays: 1,
      solvedPuzzles: solvedInDb ? [101] : [],
      save: jest.fn(),
    }));
    jest.spyOn(Progress, 'updateOne').mockResolvedValue({ modifiedCount: 1 });

    const findOneAndUpdateSpy = jest
      .spyOn(Progress, 'findOneAndUpdate')
      .mockImplementation(async (filter) => {
        if (filter.solvedPuzzles?.$ne === 101) {
          if (solvedInDb) return null;
          solvedInDb = true;
          return { userId: 'user-1', totalXp: 25, solvedPuzzles: [101] };
        }
        return { userId: 'user-1', totalXp: solvedInDb ? 25 : 0, streakDays: 1 };
      });

    const [firstResult, secondResult] = await Promise.all([
      awardBatchProgressAtomically({
        user: { userId: 'user-1', email: 'learner@devcraft.io' },
        courseId: 'react-fundamentals',
        lessonId: 1,
        solvedRewards: [{ puzzleId: 101, xpReward: 25 }],
        lessonCompleted: false,
      }),
      awardBatchProgressAtomically({
        user: { userId: 'user-1', email: 'learner@devcraft.io' },
        courseId: 'react-fundamentals',
        lessonId: 1,
        solvedRewards: [{ puzzleId: 101, xpReward: 25 }],
        lessonCompleted: false,
      }),
    ]);

    expect(firstResult.xpAwarded + secondResult.xpAwarded).toBe(25);
    expect([firstResult.xpAwarded, secondResult.xpAwarded].sort((a, b) => a - b)).toEqual([0, 25]);
    expect(findOneAndUpdateSpy).toHaveBeenCalledWith(
      { userId: 'user-1', courseId: 'react-fundamentals', solvedPuzzles: { $ne: 101 } },
      { $addToSet: { solvedPuzzles: 101 }, $inc: { totalXp: 25 } },
      { new: true }
    );
  });
});
