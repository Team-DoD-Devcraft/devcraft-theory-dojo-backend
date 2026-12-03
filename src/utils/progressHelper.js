const Progress = require('../models/Progress');

const DAY_INDEX_MAP = [6, 0, 1, 2, 3, 4, 5]; // Map JS getDay() (0=Sun..6=Sat) to M..S (0..6)

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function getYesterdayDateString() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function defaultWeek() {
  return [
    { day: 'M', active: false },
    { day: 'T', active: false },
    { day: 'W', active: false },
    { day: 'T', active: false },
    { day: 'F', active: false },
    { day: 'S', active: false },
    { day: 'S', active: false },
  ];
}

async function getOrCreateProgress(userEmail, courseId = 'react-fundamentals') {
  const email = userEmail.toLowerCase();
  let progress = await Progress.findOne({ userEmail: email, courseId });
  if (!progress) {
    progress = await Progress.create({
      userEmail: email,
      courseId,
      completedLessons: [],
      currentLessonId: 1,
      streakDays: 0,
      totalXp: 0,
      solvedPuzzles: [],
      weeklyActivity: defaultWeek(),
      lastActiveDate: '',
    });
  }
  return progress;
}

function applyDailyActivity(progress) {
  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();
  const dayIdx = DAY_INDEX_MAP[new Date().getUTCDay()];

  if (!Array.isArray(progress.weeklyActivity) || progress.weeklyActivity.length !== 7) {
    progress.weeklyActivity = defaultWeek();
  }
  progress.weeklyActivity[dayIdx].active = true;

  if (progress.lastActiveDate !== today) {
    progress.streakDays = progress.lastActiveDate === yesterday ? (progress.streakDays || 0) + 1 : 1;
    progress.lastActiveDate = today;
  }
}

module.exports = { getOrCreateProgress, applyDailyActivity, defaultWeek };
