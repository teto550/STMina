// @ts-nocheck
import { state } from '@/core/state';
import { shownAttendanceCount } from '@/core/attendance-history';
import { sectionTag } from '@/core/section';
import { deaconIdOfName, deaconNameOf } from '@/core/servants-index';
import { db } from '@/core/firebase';
import { mountPhotoField } from '@/features/students/photos';

// ===== EDIT STUDENT =====
window.openEdit = (id) => {
  const s = state.allStudents.find(x => x.id === id);
  if (!s) return;
  document.getElementById('edit-id').value             = id;
  mountPhotoField('edit', s.photo);
  document.getElementById('edit-name').value           = s.name || '';
  document.getElementById('edit-grade').value          = s.grade || 'سنة تالتة ابتدائي';
  document.getElementById('edit-dob').value            = s.dob || '';
  document.getElementById('edit-address').value        = s.address || '';
  document.getElementById('edit-phone-dad').value      = s.phoneDad || '';
  document.getElementById('edit-phone-mom').value      = s.phoneMom || '';
  document.getElementById('edit-phone-student').value  = s.phoneStudent || '';
  document.getElementById('edit-confessor').value      = s.confessor || '';
  document.getElementById('edit-deacon').value         = deaconNameOf(s) || '';
  document.getElementById('edit-last-visit-phone').value = s.lastVisitPhone || '';
  document.getElementById('edit-last-visit-home').value  = s.lastVisitHome  || '';
  document.getElementById('edit-notes').value          = s.notes || '';
  // the count shown (never below zero); it is only saved when the servant changes it (see saveEdit)
  document.getElementById('edit-att-count').value      = String(shownAttendanceCount(s));
  document.getElementById('edit-att-count').dataset.shown = String(shownAttendanceCount(s));
  document.getElementById('edit-modal').style.display  = 'block';
  document.body.style.overflow = 'hidden';
};

window.closeEdit = () => {
  document.getElementById('edit-modal').style.display = 'none';
  document.body.style.overflow = '';
};

window.saveEdit = async () => {
  const id   = document.getElementById('edit-id').value;
  const name = document.getElementById('edit-name').value.trim();
  if (!name) { showToast('اكتب اسم المخدوم', 'error'); return; }

  const { doc, updateDoc } = await import("firebase/firestore");
  const updates = {
    name,
    grade:         document.getElementById('edit-grade').value,
    dob:           document.getElementById('edit-dob').value || '',
    address:       document.getElementById('edit-address').value.trim() || '',
    phoneDad:      document.getElementById('edit-phone-dad').value.trim() || '',
    phoneMom:      document.getElementById('edit-phone-mom').value.trim() || '',
    phoneStudent:  document.getElementById('edit-phone-student').value.trim() || '',
    confessor:     document.getElementById('edit-confessor').value.trim() || '',
    deacon:        document.getElementById('edit-deacon').value || '',
    deaconId:      deaconIdOfName(document.getElementById('edit-deacon').value, sectionTag()), // link by id (name kept for compatibility)
    lastVisitPhone: document.getElementById('edit-last-visit-phone').value || '',
    lastVisitHome:  document.getElementById('edit-last-visit-home').value  || '',
    notes:          document.getElementById('edit-notes').value.trim() || '',
    photo:          state.editPhotoData || '',
  };
  // عدد مرات الحضور بيتكتب بس لو الخادم غيّره بإيده (قبل كده كان أي حفظ بيرجّع الرقم القديم ويمسح اللي اتسجل في النص)؛
  // والفرق بينه وبين أيام الحضور الحقيقية بيتحسب بعدين كحضور محفوظ من غير تواريخ (attendanceCarry: null)
  const attInput = document.getElementById('edit-att-count');
  const typedCount = Math.max(0, parseInt(attInput.value) || 0);
  if (String(typedCount) !== attInput.dataset.shown) {
    updates.attendanceCount = typedCount;
    updates.attendanceCarry = null;
  }

  await updateDoc(doc(db, 'students', id), updates);

  // Update local cache
  const idx = state.allStudents.findIndex(s => s.id === id);
  if (idx !== -1) state.allStudents[idx] = { ...state.allStudents[idx], ...updates };

  closeEdit();
  closeProfile();
  renderStudentsList();
  renderDeaconList();
  if (state.currentUserRole === 'admin' && typeof buildDeaconChips === 'function') buildDeaconChips();
  updateDeaconsTabLabel();
  showToast('تم الحفظ ✓', 'success');
};
