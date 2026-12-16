const Progress = require('../../src/models/Progress');
const Lesson = require('../../src/models/Lesson');
const {
  getOrCreateProgress,
  reconcileCurrentLessonByCurriculumOrder,
  awardBatchProgressAtomically,
} = require('../../src/services/progressService');

function makeLessonChain(items) {
  const query = {
    sort() {
      return query;
    },
    select() {
      return query;
    },
    then(resolve, reject) {
      return Promise.resolve(items).then(resolve, reject);
    },
  };
  return query;
}

describe('Atomic XP Deduplication & Curriculum-Order Progression (Unit)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should prevent duplicate XP when concurrent requests race on the same puzzle', async () => {
    let solvedInDb = false;

    jest.spyOn(Lesson, 'find').mockReturnValue(makeLessonChain([]));
    jest.spyOn(Progress, 'findOne').mockImplementation(async () => ({
      userId: 'user-1',
      userEmail: 'learner@devcraft.io',
      courseId: 'react-fundamentals',
      totalXp: solvedInDb ? 25 : 0,
      streakDays: 1,
      completedLessons: [],
      currentLessonId: 1,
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

  it('should advance currentLessonId from higher ID (3) to lower ID (2) when curriculum order requires it', async () => {
    const progressState = {
      userId: 'user-order',
      courseId: 'custom-course',
      completedLessons: [3],
      currentLessonId: 3,
      totalXp: 50,
    };

    jest.spyOn(Lesson, 'find').mockReturnValue(
      makeLessonChain([
        { lessonId: 3, order: 1, isArchived: false },
        { lessonId: 2, order: 2, isArchived: false },
      ])
    );
    jest.spyOn(Progress, 'findOne').mockImplementation(async () => progressState);
    const updateOneSpy = jest
      .spyOn(Progress, 'updateOne')
      .mockImplementation(async (_filter, update) => {
        if (update.$set?.currentLessonId !== undefined) {
          progressState.currentLessonId = update.$set.currentLessonId;
        }
        return { modifiedCount: 1 };
      });

    const reconciled = await reconcileCurrentLessonByCurriculumOrder('user-order', 'custom-course');
    expect(updateOneSpy).toHaveBeenCalledTimes(1);
    expect(reconciled.currentLessonId).toBe(2);
    expect(reconciled.totalXp).toBe(50);
  });

  it('should never auto-adopt legacy Progress records by unverified email equality', async () => {
    jest.spyOn(Lesson, 'findOne').mockReturnValue(makeLessonChain({ lessonId: 1 }));
    jest.spyOn(Progress, 'findOne').mockResolvedValue(null);
    const upsertSpy = jest
      .spyOn(Progress, 'findOneAndUpdate')
      .mockImplementation(async (filter) => ({
        userId: filter.userId,
        courseId: filter.courseId,
        totalXp: 0,
        completedLessons: [],
        solvedPuzzles: [],
      }));

    const doc = await getOrCreateProgress(
      { userId: 'canonical-sub-1', email: 'victim@devcraft.io' },
      'react-fundamentals'
    );

    expect(upsertSpy).toHaveBeenCalledTimes(1);
    expect(upsertSpy.mock.calls[0][0]).toEqual({
      userId: 'canonical-sub-1',
      courseId: 'react-fundamentals',
    });
    expect(doc.userId).toBe('canonical-sub-1');
  });
});
