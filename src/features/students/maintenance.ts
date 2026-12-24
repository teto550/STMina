// @ts-nocheck
import { getDocs, query, collection, where, writeBatch, doc } from 'firebase/firestore';
import { state } from '@/core/state';
import { db } from '@/core/firebase';
import { GRADES, GRADE_SEQUENCE } from '@/core/section';
import { buildGradeFilters } from '@/features/shell/app-shell';
import { renderTodayList, updateStats } from '@/features/attendance/attendance';
import { logActivity } from '@/core/presence';
import { attendanceTotal } from '@/core/attendance-history';
import { saveAttendanceCarries } from '@/api/attendance-history';

// شيل كل سجلات الحضور (كل التواريخ) الخاصة بمجموعة مخدومين معيّنين من فايرستور،
// من غير ما نلمس attendanceCount المحفوظ في ملف كل واحد — فيفضل عدد مرات الحضور
// مكتوب في ملفه حتى بعد ما تواريخ الحضور التفصيلية تتشال
// Returns how many documents were deleted and, per student, the dates deleted (to keep the number as attendanceCarry).
async function purgeAttendanceForStudents(studentIds) {
  let deletedCount = 0;
  const datesOf = {};
  for (let i = 0; i < studentIds.length; i += 10) {
    const chunk = studentIds.slice(i, i + 10);
    const snap = await getDocs(query(collection(db, 'attendance'), where('studentId', 'in', chunk)));
    if (snap.empty) continue;
    let batch = writeBatch(db);
    let opCount = 0;
    for (const d of snap.docs) {
      const data = d.data();
      batch.delete(doc(db, 'attendance', d.id));
      deletedCount++;
      (datesOf[data.studentId] = datesOf[data.studentId] || []).push(data.date);
      opCount++;
      if (state.allAttendance[data.date]) delete state.allAttendance[data.date][data.studentId];
      if (opCount === 450) { await batch.commit(); batch = writeBatch(db); opCount = 0; }
    }
    if (opCount > 0) { await batch.commit(); }
  }
  return { deletedCount, datesOf };
}

// ترقية كل المخدومين سنة دراسية كاملة (مثلاً من تالتة ابتدائي لرابعة ابتدائي) — أدمن بس
window.promoteGradeYear = async () => {
  if (state.currentUserRole !== 'admin' && !state.currentUserIsLead && !state.currentUserIsPhaseLead) { showToast('الأدمن أو مسؤول السنة أو مسؤول المرحلة بس يقدروا يعملوا كده', 'error'); return; }
  const oldGrade = state.activeGrade || GRADES[0];
  const idx      = GRADE_SEQUENCE.indexOf(oldGrade);
  const newGrade = (idx !== -1 && idx < GRADE_SEQUENCE.length - 1) ? GRADE_SEQUENCE[idx + 1] : null;

  if (!newGrade || !GRADES.includes(newGrade)) {
    showToast('السنة دي آخر سنة في الابتدائي عندنا، مش هينفع ترقّي أكتر', 'error');
    return;
  }

  const affected = state.allStudents.filter(s => s.grade === oldGrade);
  if (!confirm(`هيتم نقل ${affected.length} مخدوم من "${oldGrade}" لـ "${newGrade}" (هيندمجوا مع مخدومين "${newGrade}" الحاليين). الإجراء ده هيتطبق على كل مخدومين السنة دي. متأكد؟`)) return;

  // 2026-12-24: the old days are cleared FIRST, while the kids are still in their old class: the Firestore rules let a lead / phase lead delete
  // only the attendance of a class they work on, and after the move the kids are in the next class. (Before, this ran after the move.)
  // The number of times stays: the total so far -> attendanceCarry (and the count shown in the lists).
  let purged = 0;
  try {
    const res = await purgeAttendanceForStudents(affected.map(s => s.id));
    purged = res.deletedCount;
    const carries = affected.map(s => ({ studentId: s.id, carry: attendanceTotal(s, (res.datesOf[s.id] || []).filter(Boolean)).total }));
    await saveAttendanceCarries(carries);
    carries.forEach((c, i) => { Object.assign(affected[i], { attendanceCarry: c.carry, attendanceCount: c.carry }); }); // a retry starts from what is saved
  } catch (e) {
    console.error(e);
    showToast('حصل خطأ أثناء تنظيف الحضور القديم، فالترقية متعملتش. حاول تاني أو كلّم الأدمن', 'error');
    return;
  }

  try {
    const batch = writeBatch(db);
    affected.forEach(s => batch.update(doc(db, 'students', s.id), { grade: newGrade }));
    await batch.commit();

    // بعد الترقية دول بقوا في سنة تانية، فمش هيظهروا في السنة النشطة دلوقتي
    state.allStudents = state.allStudents.filter(s => s.grade !== oldGrade);
    if (state.currentStuGrade === oldGrade) state.currentStuGrade = 'الكل';

    buildGradeFilters();
    renderStudentsList();
    updateStats();
    renderTodayList();

    showToast(`✅ اتنقل ${affected.length} مخدوم من "${oldGrade}" لـ "${newGrade}"`, 'success');
    logActivity('ترقية سنة دراسية', `${oldGrade} → ${newGrade} (${affected.length} مخدوم)`);

    // كل تواريخ الحضور القديمة اتشالت فوق قبل النقل — عدد مرات الحضور بيفضل محفوظ في ملفهم،
    // عشان كل سنة دراسية تبدأ حضورها من الصفر بعد الترقية (سنة تالتة غير رابعة غير خامسة غير سادسة)
    if (purged > 0) { showToast(`🧹 اتشال ${purged} سجل حضور قديم من السنة اللي فاتت`, 'success'); }
  } catch (e) {
    console.error(e);
    showToast('حصل خطأ أثناء الترقية، حاول تاني', 'error');
  }
};

