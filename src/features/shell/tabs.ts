// @ts-nocheck
import { state } from '@/core/state';
import { loadPendingDeacons } from '@/features/servants/approvals';
import { DEACONS } from '@/features/servants/deacons';
import { auth } from '@/core/firebase';
import { canManageGrade } from '@/core/session';
import { sectionTag } from '@/core/section';
import { initStatsTab, syncNotesSubtab } from '@/features/dashboard/stats';
import { initOnlineTab } from '@/features/servants/online';
import { renderTodayList, updateStats } from '@/features/attendance/attendance';
import { classEmoji } from '@/core/class-settings';
import { TAB_NAMES } from '@/core/tab-names';
import { usesSplitHome } from '@/core/servants-access';
import { hasSpiritualNotes } from '@/core/notes-access';
import { ensureClassSettings } from '@/features/classes/class-settings';
import { recordBackView } from '@/features/shell/back-nav';
import { ensureStudents, ensureDeacons, ensureDeaconAttendance, ensureAttendance, ensureTodayListener, refreshAllData } from '@/core/data';

// ===== TABS =====
// The app opens on the HOME screen and reads nothing. Each screen loads only what it needs, when it is opened.
const isManager = () => state.currentUserRole === 'admin' || state.currentUserIsLead || state.currentUserIsPhaseLead;
let loadToken = 0;

async function loadTabData(tab) {
  const mine = ++loadToken;
  if (tab === 'notes' && !hasSpiritualNotes(state.activeGrade, sectionTag())) { window.openTab('home'); return; } // the tab belongs to some classes only
  if (tab === 'stats') { syncNotesSubtab(); } // the sub-tabs are known now: do not wait for the data to show the notes one
  try {
    if (tab === 'attendance')  { ensureClassSettings(); /* in the background: a slow network must never hold the list */ await ensureStudents(); ensureTodayListener(); if (state.currentAttGrade === 'غاب آخر مرة') await ensureAttendance('recent'); }
    else if (tab === 'students') { await Promise.all([ensureStudents(), ensureDeacons()]); }
    else if (tab === 'deacons')  { await Promise.all([ensureDeacons(), ensureStudents()]); }
    else if (tab === 'parts')    { await ensureDeacons(); }
    else if (tab === 'stats')    { await Promise.all([ensureStudents(), ensureDeacons(), ensureAttendance('recent')]); }
    else if (tab === 'online')   { await Promise.all([ensureDeacons(), ensureDeaconAttendance()]); }
    else if (tab === 'notes')    { await ensureStudents(); }
  } catch (e) { console.error('loading data for', tab, e); }
  if (mine !== loadToken || state.lastActiveMainTab !== tab) return; // the user already went somewhere else
  if (tab === 'attendance') { updateStats(); renderTodayList(); }
  else if (tab === 'students') window.renderStudentsList();
  else if (tab === 'deacons') { window.buildDeaconChips(); if (isManager()) loadPendingDeacons(); }
  else if (tab === 'parts') showParts();
  else if (tab === 'stats') initStatsTab();
  else if (tab === 'online') { window.renderOnlineAttPicker(); if (isManager()) initOnlineTab(); }
  else if (tab === 'notes') showNotes();
}

// "توزيع الفقرات" is the React screen 'parts' (src/react/screens/parts); it loads its own data and is drawn again each time the tab opens
function showParts() {
  window.openReactScreen('parts', document.getElementById('parts-screen'), {
    grade: state.activeGrade,
    section: sectionTag(),
    canManage: canManageGrade(state.activeGrade), // any servant of the open class (admins any class): add, edit, delete parts
    servants: DEACONS.slice(),
    isAdmin: state.currentUserRole === 'admin',
    user: { uid: auth.currentUser ? auth.currentUser.uid : '', name: state.currentUserName }
  });
}

// "نوتة روحية" is the React screen 'spiritual-notes' (src/react/screens/spiritual-notes): the kids of the class, and in each file what he did each day.
// It exists only for the boys' classes in SPIRITUAL_NOTES_GRADES (src/core/notes-access.ts); it reads a kid's notes only when his file opens.
function showNotes() {
  window.openReactScreen('spiritual-notes', document.getElementById('notes-screen'), {
    grade: state.activeGrade,
    kids: state.allStudents.map(s => ({ id: s.id, name: s.name || '' })),
    canEdit: canManageGrade(state.activeGrade), // any servant of the open class (admins any class)
    canSetPoints: state.currentUserRole === 'admin', // the "نقاط النوتة" button: only an admin writes config/notes-points
    user: { name: state.currentUserName }
  });
}

// the tab button and the home tile of the notes show only in the classes that have them
export function applyNotesAvailability() {
  const on = hasSpiritualNotes(state.activeGrade, sectionTag());
  const btn = document.getElementById('tab-btn-notes'); if (btn) { btn.style.display = on ? '' : 'none'; }
  const tile = document.getElementById('home-tile-notes'); if (tile) { tile.style.display = on ? '' : 'none'; }
}

// after the active class changed: reload the screen that is open (nothing on the home screen)
export async function reloadOpenTab() {
  const tab = state.lastActiveMainTab;
  if (tab && tab !== 'home') await loadTabData(tab);
}

// the deacon whose page is open inside the الخدام tab of a class (a manager tapped a name), or null while the list shows
export function openDeaconDetailName() {
  const header = document.getElementById('deacon-detail-header');
  return header && header.style.display === 'flex' ? (state.currentDeacon || null) : null;
}

window.openTab = (tab) => window.switchTab(tab, document.getElementById('tab-btn-' + tab));

window.switchTab = (tab, btn) => {
  state.lastActiveMainTab = tab;
  // the phone's back button returns to the screen before this one (see src/core/back-nav.ts)
  recordBackView({ kind: 'tab', tab, grade: state.activeGrade || null, deacon: tab === 'deacons' ? openDeaconDetailName() : null });
  document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  applyNotesAvailability();
  ['home', 'attendance', 'students', 'deacons', 'parts', 'stats', 'online', 'notes'].forEach(t => {
    document.getElementById('tab-' + t).style.display = t === tab ? 'block' : 'none';
  });
  // Hdour way: the class home is the cards; inside a section there is no row of tabs. Whoever has the chip bar on top (🏠 الرئيسية / 🏫 الفصول /
  // الفصل ‹ the tab) reads the way back there; everyone else (one class, no chip bar) gets the small "الفصل ‹ الحضور" bar below it.
  const bar = document.getElementById('main-tabs');
  if (bar) { bar.style.display = (tab === 'home' || usesSplitHome()) ? 'none' : ''; }
  const title = document.getElementById('section-title');
  if (title) { title.textContent = TAB_NAMES[tab] || ''; }
  if (window.buildActiveGradeBar) { window.buildActiveGradeBar(); }
  if (tab === 'home') { const c = document.getElementById('home-class'); if (c) c.textContent = state.activeGrade ? classEmoji(state.activeGrade) + ' ' + state.activeGrade : ''; }
  else {
    // متابعة always opens on الحضور (the servants of this class), not on the activity feed
    if (tab === 'online') { window.switchOnlineSubTab('attendance', document.getElementById('online-subtab-btn-attendance')); }
    loadTabData(tab);
  }
};

// "refresh data" button on the home screen: forget the short-lived cache so the next screen reads from the server
window.refreshData = () => {
  refreshAllData();
  showToast('اتمسحت البيانات المخزنة — هتتحمل من جديد لما تفتح أي خانة', 'success');
};
