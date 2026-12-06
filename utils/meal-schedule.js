const schedule = [
  { mealType: 'Breakfast', unlockMinute: 7 * 60 + 30, unlockLabel: '7:30 AM' },
  { mealType: 'Lunch', unlockMinute: 12 * 60 + 30, unlockLabel: '12:30 PM' },
  { mealType: 'Dinner', unlockMinute: 19 * 60 + 30, unlockLabel: '7:30 PM' }
];

function mealsUnlockedAt(currentTime) {
  const match = typeof currentTime === 'string'
    ? currentTime.match(/^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/)
    : null;
  if (!match) throw new Error('Database returned an invalid current time.');

  const currentMinute = Number(match[1]) * 60 + Number(match[2]);
  return schedule.filter((meal) => currentMinute >= meal.unlockMinute);
}

function unlockTimeFor(mealType) {
  return schedule.find((meal) => meal.mealType === mealType);
}

module.exports = { mealsUnlockedAt, unlockTimeFor };
