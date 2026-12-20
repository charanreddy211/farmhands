export function currentFarmDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function isSameDayAvailabilityOpen(now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now));
  return hour < 7;
}

export function isReviewReminderDue(endDate: string, now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now));
  const today = currentFarmDate(now);
  const end = endDate.slice(0, 10);
  const dueDate = new Date(`${end}T00:00:00.000Z`);
  dueDate.setUTCDate(dueDate.getUTCDate() + 1);
  const reminderDate = dueDate.toISOString().slice(0, 10);

  // Reviews open at 5 a.m. on the day after a booking ends. Once that day
  // has passed, the reminder remains due even if the current time is before 5.
  return today > reminderDate || (today === reminderDate && hour >= 5);
}

export function isAvailabilityDateCurrent(date: string, now = new Date()): boolean {
  const key = date.slice(0, 10);
  const today = currentFarmDate(now);
  const sameDayOpen = isSameDayAvailabilityOpen(now);
  return key > today || (key === today && sameDayOpen);
}

export function filterCurrentAvailabilityDates(dates: string[], now = new Date()): string[] {
  return dates.filter((date) => isAvailabilityDateCurrent(date, now));
}
