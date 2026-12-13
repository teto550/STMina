// One student's attendance days, and the stored attendance total of a student (see src/core/attendance-history.ts).
import { collection, deleteDoc, doc, getDocs, increment, query, type QuerySnapshot, serverTimestamp, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '@/core/firebase';
import { getDocsTtl } from '@/core/firestore-helpers';

export type StudentAttendanceRecords = {
  /** the date (YYYY-MM-DD) of every attendance document of the student in this section, duplicates included */
  dates: string[];
  /** true when the answer came from the server (a list read from the device's cache may be incomplete) */
  fromServer: boolean;
};

const sectionOf = (data: { section?: unknown }): string => (typeof data.section === 'string' && data.section ? data.section : 'boys');

/** Every attendance day of a student in `section` ('boys' / 'girls'). One small query on `studentId`. */
export async function listStudentAttendance(
  studentId: string,
  section: string,
  { force = false }: { force?: boolean } = {},
): Promise<StudentAttendanceRecords> {
  const snap = (await getDocsTtl(
    query(collection(db, 'attendance'), where('studentId', '==', studentId)),
    `attendance-student:${studentId}`,
    { force },
  )) as QuerySnapshot | null;
  if (!snap) {
    throw new Error('attendance not available');
  }
  const dates = snap.docs
    .map((d) => d.data() as { date?: unknown; section?: unknown })
    .filter((d) => sectionOf(d) === section)
    .map((d) => (typeof d.date === 'string' ? d.date : ''))
    .filter(Boolean);
  return { dates, fromServer: !snap.metadata.fromCache };
}

/** Writes the corrected total and carry of a student. Offline the write waits on the device and goes up later. */
export async function saveStudentAttendanceTotal(studentId: string, total: number, carry: number): Promise<void> {
  const write = updateDoc(doc(db, 'students', studentId), { attendanceCount: total, attendanceCarry: carry });
  if (navigator.onLine) {
    await write;
  } else {
    write.catch(console.error);
  }
}

/**
 * Saves a student's attendance of one day and raises the counter, in ONE batch: both are queued on the device at once, so
 * an offline tick that is synced later still raises the counter. (Before, the counter was raised only after the server had
 * answered the first write: a page closed before that lost the +1, and a later "remove" made the count negative.)
 */
export async function recordStudentAttendance(studentId: string, date: string, section: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'attendance')), { studentId, date, section, timestamp: serverTimestamp() });
  batch.update(doc(db, 'students', studentId), { attendanceCount: increment(1) });
  await batch.commit();
}

/**
 * Removes a student's attendance of one day (all its documents, in case two servants ticked the kid) and lowers the
 * counter by one, only when something was actually removed. Returns how many documents were removed.
 */
export async function removeStudentAttendanceOn(studentId: string, date: string): Promise<number> {
  const snap = await getDocs(query(collection(db, 'attendance'), where('studentId', '==', studentId), where('date', '==', date)));
  for (const d of snap.docs) {
    await deleteDoc(doc(db, 'attendance', d.id));
  }
  if (snap.docs.length) {
    await updateDoc(doc(db, 'students', studentId), { attendanceCount: increment(-1) });
  }
  return snap.docs.length;
}

/** Lowers the counter of a student by one (a whole day of the student's attendance was deleted elsewhere). */
export async function lowerStudentAttendanceCount(studentId: string): Promise<void> {
  await updateDoc(doc(db, 'students', studentId), { attendanceCount: increment(-1) });
}

/** Saves what a year promotion keeps of the attendance whose days it deletes. */
export async function saveAttendanceCarries(rows: { studentId: string; carry: number }[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 450) {
    const batch = writeBatch(db);
    rows.slice(i, i + 450).forEach((r) => batch.update(doc(db, 'students', r.studentId), { attendanceCarry: r.carry, attendanceCount: r.carry }));
    await batch.commit();
  }
}
