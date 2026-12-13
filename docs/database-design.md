# Theory Dojo Database Design

## Isolated Database

- **MongoDB Database:** `devcraft_theory_dojo`
- **Access Rule:** Use a dedicated least-privilege database user (`theory_dojo_user`) scoped strictly to `readWrite` on `devcraft_theory_dojo`.

## Collections & Indexes

| Model | Collection | Key Fields & Relationships | Indexes |
| :--- | :--- | :--- | :--- |
| `Course` | `courses` | `courseId`, `title`, `description`, `level`, `totalLessons`, `category` | Unique `courseId` |
| `Lesson` | `lessons` | `lessonId`, `courseId`, `title`, `level`, `minutes`, `order`, `sections`, `resources`, `video` | Unique `lessonId`, `{ courseId: 1, order: 1 }` |
| `Puzzle` | `puzzles` | `puzzleId`, `courseId`, `lessonId`, `order`, `topic`, `prompt`, `code`, `answers`, `xpReward` | Unique `puzzleId`, `{ courseId: 1, lessonId: 1, order: 1 }` |
| `Progress` | `progresses` | `userId`, `userEmail`, `courseId`, `completedLessons`, `currentLessonId`, `streakDays`, `totalXp`, `solvedPuzzles`, `weeklyActivity`, `lastActiveDate` | Unique `{ userId: 1, courseId: 1 }`, `{ userEmail: 1, courseId: 1 }` |
| `PuzzleAttempt` | `puzzleattempts` | `userId`, `userEmail`, `courseId`, `lessonId`, `attempt`, `score`, `total`, `passed`, `xpAwarded`, `missedTopics`, `results` | `{ userId: 1, createdAt: -1 }`, `{ userId: 1, courseId: 1, lessonId: 1, createdAt: -1 }` |

## Integrity Guarantees

- **Atomic XP Protection:** `awardBatchProgressAtomically` and `completeLessonAtomically` use conditional MongoDB `findOneAndUpdate` guards (`$ne`) so concurrent requests cannot double-award XP for the same puzzle or lesson.
- **Timestamps & Versioning:** All schemas keep `createdAt` / `updatedAt` (`timestamps: true`) and Mongoose `__v`; `Progress` enables `optimisticConcurrency: true`.
- **UTC Streak Policy:** `streakDays` and `weeklyActivity` calculate calendar days in UTC.
