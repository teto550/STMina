// How many times a student attended, and when the last time was.
//
// The real source is the `attendance` collection (one document per student per day). Each student also keeps two numbers:
// - `attendanceCount`: the total shown in the lists (so the lists need no attendance read). It is a counter, so it can drift
//   (before 2026-12-13 removing a tick always did -1, even when there was nothing to remove: that is how some kids got a
//   negative count).
// - `attendanceCarry`: attendance whose days were removed on purpose (the year promotion deletes the old days but keeps the
//   number). Older files do not have it yet: then it is whatever the counter holds above the real records.
// The total is always "distinct days in the records + carry", and the student file writes it back when the counter differs.

export type AttendanceStudent = {
  attendanceCount?: unknown;
  attendanceCarry?: unknown;
};

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);

/** The number shown in a list: the stored counter, never below zero. */
export function shownAttendanceCount(s: AttendanceStudent | null | undefined): number {
  return Math.max(0, num(s?.attendanceCount));
}

/** Distinct attendance days, newest first (two servants ticking the same kid on the same day make two documents). */
export function distinctDatesDesc(dates: readonly string[]): string[] {
  return [...new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().reverse();
}

/**
 * Attendance kept without its days (after a year promotion).
 * `recordCount` is the number of attendance documents found (duplicates included, because the old counter counted each one).
 */
export function carryOf(s: AttendanceStudent | null | undefined, recordCount: number): number {
  if (s && s.attendanceCarry !== undefined && s.attendanceCarry !== null) {
    return Math.max(0, num(s.attendanceCarry));
  }
  return Math.max(0, num(s?.attendanceCount) - recordCount);
}

export type AttendanceTotal = {
  /** distinct days, newest first */
  dates: string[];
  carry: number;
  total: number;
  /** true when the stored counter or carry should be written back */
  needsFix: boolean;
};

export function attendanceTotal(s: AttendanceStudent | null | undefined, records: readonly string[]): AttendanceTotal {
  const dates = distinctDatesDesc(records);
  const carry = carryOf(s, records.length);
  const total = dates.length + carry;
  const storedCarry = s?.attendanceCarry;
  const needsFix = num(s?.attendanceCount) !== total || typeof s?.attendanceCount !== 'number'
    || typeof storedCarry !== 'number' || storedCarry !== carry;
  return { dates, carry, total, needsFix };
}

// ===== weeks =====
// The attendance week runs Saturday morning -> Friday night (the same week the attendance list uses).

const DAY_MS = 86400000;

/** noon UTC of a YYYY-MM-DD day, so no time zone or DST change moves it to another day */
const dayMs = (key: string): number => Date.parse(`${key}T12:00:00Z`);

/** The Saturday that starts the attendance week of `key` (YYYY-MM-DD). */
export function weekStartKey(key: string): string {
  const t = dayMs(key);
  const back = (new Date(t).getUTCDay() + 1) % 7; // Saturday 0, Sunday 1, ... Friday 6
  return new Date(t - back * DAY_MS).toISOString().slice(0, 10);
}

/** How many attendance weeks lie between the week of `date` and the week of `today` (0 = the same week). */
export function weeksAgo(date: string, today: string): number {
  return Math.round((dayMs(weekStartKey(today)) - dayMs(weekStartKey(date))) / (7 * DAY_MS));
}

function weeksPhrase(n: number): string {
  if (n === 2) {
    return 'من أسبوعين';
  }
  if (n >= 3 && n <= 10) {
    return `من ${n} أسابيع`;
  }
  return `من ${n} أسبوع`;
}

/** The words next to the last attendance day: "حضر النهارده", "حضر آخر مرة (الأسبوع اللي فات)", "من 3 أسابيع"... */
export function lastAttendancePhrase(date: string, today: string): string {
  if (date === today) {
    return 'حضر النهارده';
  }
  const n = weeksAgo(date, today);
  if (n <= 0) {
    return 'حضر الأسبوع ده';
  }
  if (n === 1) {
    return 'حضر آخر مرة (الأسبوع اللي فات)';
  }
  return weeksPhrase(n);
}

/** "الجمعة 5 ديسمبر 2026" */
export function attendanceDayLabel(date: string, opts: { withYear?: boolean } = {}): string {
  return new Date(dayMs(date)).toLocaleDateString('ar-EG', {
    weekday: 'long', day: 'numeric', month: 'long', ...(opts.withYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
  });
}
