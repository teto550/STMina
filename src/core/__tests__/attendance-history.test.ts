import {
  attendanceDayLabel,
  attendanceTotal,
  carryOf,
  distinctDatesDesc,
  lastAttendancePhrase,
  shownAttendanceCount,
  weekStartKey,
  weeksAgo,
} from '@/core/attendance-history';

describe('shownAttendanceCount', () => {
  it('never shows a count below zero', () => {
    expect(shownAttendanceCount({ attendanceCount: -3 })).toBe(0);
    expect(shownAttendanceCount({ attendanceCount: 7 })).toBe(7);
    expect(shownAttendanceCount({})).toBe(0);
    expect(shownAttendanceCount(null)).toBe(0);
    expect(shownAttendanceCount({ attendanceCount: '5' })).toBe(0);
  });
});

describe('distinctDatesDesc', () => {
  it('drops duplicates and bad values, newest first', () => {
    expect(distinctDatesDesc(['2026-11-27', '2026-12-04', '2026-11-27', '', 'x'])).toEqual(['2026-12-04', '2026-11-27']);
  });
});

describe('carryOf / attendanceTotal', () => {
  it('a negative counter is replaced by the real days', () => {
    const t = attendanceTotal({ attendanceCount: -2 }, ['2026-12-04', '2026-11-27']);
    expect(t).toEqual({ dates: ['2026-12-04', '2026-11-27'], carry: 0, total: 2, needsFix: true });
  });

  it('a negative counter with no days becomes zero', () => {
    expect(attendanceTotal({ attendanceCount: -1 }, [])).toMatchObject({ total: 0, carry: 0, needsFix: true });
  });

  it('an old file keeps what the counter holds above the records (attendance before the year promotion)', () => {
    expect(carryOf({ attendanceCount: 12 }, 5)).toBe(7);
    expect(attendanceTotal({ attendanceCount: 12 }, ['2026-12-04', '2026-11-27', '2026-11-20', '2026-11-13', '2026-11-06']))
      .toMatchObject({ total: 12, carry: 7, needsFix: true }); // the carry gets written once
  });

  it('two documents for the same day count once', () => {
    const t = attendanceTotal({ attendanceCount: 2, attendanceCarry: 0 }, ['2026-12-04', '2026-12-04']);
    expect(t).toMatchObject({ total: 1, needsFix: true });
  });

  it('a stored carry wins over the counter', () => {
    expect(carryOf({ attendanceCount: 50, attendanceCarry: 3 }, 1)).toBe(3);
    expect(attendanceTotal({ attendanceCount: 4, attendanceCarry: 3 }, ['2026-12-04'])).toMatchObject({ total: 4, needsFix: false });
  });
});

describe('weeks (Saturday -> Friday)', () => {
  it('starts the week on Saturday', () => {
    expect(weekStartKey('2026-12-12')).toBe('2026-12-12'); // Saturday
    expect(weekStartKey('2026-12-18')).toBe('2026-12-12'); // Friday
    expect(weekStartKey('2026-12-13')).toBe('2026-12-12'); // Sunday
  });

  it('counts whole attendance weeks', () => {
    expect(weeksAgo('2026-12-11', '2026-12-13')).toBe(1); // last Friday, today Sunday
    expect(weeksAgo('2026-12-12', '2026-12-13')).toBe(0);
    expect(weeksAgo('2026-11-20', '2026-12-13')).toBe(4);
    expect(weeksAgo('2025-12-12', '2026-12-13')).toBe(53);
  });
});

describe('lastAttendancePhrase', () => {
  const today = '2026-12-13'; // a Sunday
  it('says today, this week, last time', () => {
    expect(lastAttendancePhrase('2026-12-13', today)).toBe('حضر النهارده');
    expect(lastAttendancePhrase('2026-12-12', today)).toBe('حضر الأسبوع ده');
    expect(lastAttendancePhrase('2026-12-11', today)).toBe('حضر آخر مرة (الأسبوع اللي فات)');
    expect(lastAttendancePhrase('2026-12-05', today)).toBe('حضر آخر مرة (الأسبوع اللي فات)');
  });

  it('says how many weeks ago otherwise', () => {
    expect(lastAttendancePhrase('2026-12-04', today)).toBe('من أسبوعين');
    expect(lastAttendancePhrase('2026-11-27', today)).toBe('من 3 أسابيع');
    expect(lastAttendancePhrase('2026-09-25', today)).toBe('من 12 أسبوع');
  });
});

describe('attendanceDayLabel', () => {
  it('names the weekday and the day', () => {
    const label = attendanceDayLabel('2026-12-11');
    expect(label).toContain('الجمعة');
    expect(label).toContain('ديسمبر');
    expect(attendanceDayLabel('2025-12-12', { withYear: true })).toMatch(/٢٠٢٥|2025/);
  });
});
