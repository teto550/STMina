// The attendance total of a student, read from the real attendance days, and the fix of stored counts that went wrong.
import { SECTION } from '@/core/section';
import { attendanceTotal, type AttendanceStudent, type AttendanceTotal } from '@/core/attendance-history';
import { listStudentAttendance, saveStudentAttendanceTotal } from '@/api/attendance-history';

type Student = AttendanceStudent & { id: string };

/**
 * Reads the student's attendance days and, when the stored count is wrong, writes the right one back (only after a
 * server answer: a list from the device's cache may miss days). Returns null when the days could not be read.
 */
export async function loadAttendanceTotal(s: Student, { force = false } = {}): Promise<AttendanceTotal | null> {
  let rec;
  try {
    rec = await listStudentAttendance(s.id, SECTION, { force });
  } catch (e) {
    console.warn('attendance of student not available:', e);
    return null;
  }
  const t = attendanceTotal(s, rec.dates);
  if (t.needsFix && rec.fromServer) {
    s.attendanceCount = t.total;
    s.attendanceCarry = t.carry;
    saveStudentAttendanceTotal(s.id, t.total, t.carry).catch((e) => console.warn('could not save the attendance total:', e));
  }
  return t;
}

const tried = new Set<string>();

/**
 * Students whose stored count is below zero get it recounted from their attendance days (one small read each, once per
 * page load). `onFixed` runs once at the end when at least one count changed, to redraw the lists.
 */
export async function fixNegativeCounts(students: Student[], onFixed: () => void): Promise<void> {
  const bad = students.filter((s) => typeof s.attendanceCount === 'number' && s.attendanceCount < 0 && !tried.has(s.id));
  if (!bad.length || !navigator.onLine) {
    return;
  }
  let changed = 0;
  for (const s of bad) {
    tried.add(s.id);
    const t = await loadAttendanceTotal(s, { force: true });
    if (t) {
      changed++;
    }
  }
  if (changed) {
    onFixed();
  }
}
