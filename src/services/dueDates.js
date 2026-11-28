// Due dates for monthly stall rent.
// Rent is due on the DUE_DAY of the billing month. If that day is a Sunday,
// a Saturday or a Philippine public holiday, it moves to the next business day.

const pad = (n) => String(n).padStart(2, '0');

export const toIsoDate = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

export const isWeekend = (date) => {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
};

export const isBusinessDay = (date, holidays = new Set()) => !isWeekend(date) && !holidays.has(toIsoDate(date));

export const computeDueDate = (billingMonth, holidays = new Set(), dueDay = 5) => {
  const [year, month] = billingMonth.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, dueDay));
  let guard = 0;
  while (!isBusinessDay(date, holidays)) {
    date.setUTCDate(date.getUTCDate() + 1);
    guard += 1;
    if (guard > 31) throw new Error('Could not find a business day within a month');
  }
  return toIsoDate(date);
};

export const daysBetween = (fromIso, toIso) => {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.floor(ms / 86_400_000);
};

export const monthsBack = (fromMonth, count) => {
  const [y, m] = fromMonth.split('-').map(Number);
  const result = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    result.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  }
  return result;
};

// "Today" is always Philippine time (Asia/Manila), even when the host server runs on UTC.
export const TIME_ZONE = 'Asia/Manila';
export const todayIso = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
export const currentMonth = (now = new Date()) => todayIso(now).slice(0, 7);
