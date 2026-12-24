// @ts-nocheck
import { esc } from '@/core/html';
import { state } from '@/core/state';
import { isDeaconOf, deaconNameOf } from '@/core/servants-index';
import { collection, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/core/firebase';
import { getDocsTtl } from '@/core/firestore-helpers';
import { getUserManagedGrades } from '@/core/session';
import { canUseServantsTab } from '@/core/servants-access';
import { DEACON_ATTENDANCE, DEACON_EXCUSES, getCurrentUserScopedDeaconRows } from '@/features/servants/deacon-attendance';
import { sessionDates, tally } from '@/features/servants/attendance-stats';
import { studentPhonesLabel } from '@/features/students/students';
import { genderizeText, inCurrentSection, sectionTag } from '@/core/section';
import { ensureDeacons, ensureDeaconAttendance } from '@/core/data';

// The dashboard covers EVERY servant (all classes the person manages: all of them for an admin) and their kids, not just the
// class that is open in the app. The kids are read here into their own list so the open class (state.allStudents) is not touched.
let dashNames = [];     // servants' names, sorted
let dashStudents = [];  // kids of those servants' classes

// كل الأقسام المتاحة — المستخدم بيختار منها اللي عايزه
const DASH_SECTIONS = [
  { id:'kpi',       name:'📋 ملخص عام',                 desc:'عدد الخدام والمخدومين ومتوسط المخدومين للخادم' },
  { id:'topCalls',  name:'📞 الأكثر افتقادًا بالتليفون', desc:'ترتيب الخدام حسب عدد المخدومين اللي كلموهم' },
  { id:'topVisits', name:'🏠 الأكثر زيارة في البيت',     desc:'ترتيب الخدام حسب عدد الزيارات المنزلية' },
  { id:'topServed', name:'👥 الأكثر عددًا في المخدومين',  desc:'مين عنده مخدومين أكتر' },
  { id:'coverage',  name:'🎯 نسبة تغطية الافتقاد',       desc:'نسبة مخدومين كل خادم اللي اتواصل معاهم' },
  { id:'late',      name:'⏳ متأخرين في الافتقاد',        desc:'خدام لسه مكلموش مخدومين الشهر ده' },
  { id:'never',     name:'🚫 مخدومين مفيش تواصل معاهم',  desc:'اللي مكلمهمش ولا زارهم ولا مرة' },
  { id:'deaconAtt', name:'✅ حضور الخدام',               desc:'عدد أيام حضور كل خادم ونسبته' },
  { id:'noDeacon',  name:'⚠️ مخدومين بدون خادم',         desc:'مخدومين مش متسجل ليهم خادم افتقاد' },
  { id:'list',      name:'📄 قائمة تفصيلية بالتليفونات',  desc:'كل خادم وتحته مخدوميه وأرقام تليفوناتهم' }
];

const DASH_DEFAULT = ['kpi','topCalls','topVisits','topServed','late','list'];

function getDashPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem('dashSections') || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch (e) {}
  return DASH_DEFAULT.slice();
}

function saveDashPrefs(ids) {
  try { localStorage.setItem('dashSections', JSON.stringify(ids)); } catch (e) {}
}

// "📊 الداشبورد": the popup that picks the sections (the React screen 'dashboard-options'), which then loads and shows the dashboard.
// The dashboard covers every class the person manages, so there is no class to pick first.
window.openDashModal = () => {
  window.openReactScreen('dashboard-options', undefined, {
    sections: DASH_SECTIONS,
    selected: getDashPrefs(),
    onShow: async (ids) => {
      saveDashPrefs(ids);
      await showDashboard();
    }
  });
};

// بيحسب كل إحصائيات الخدام مرة واحدة ويستخدمها كل الأقسام
function computeDashStats() {
  const stats = {};
  dashNames.forEach(d => {
    const mine = dashStudents.filter(s => isDeaconOf(s, d));
    const called  = mine.filter(s => !!s.lastVisitPhone).length;
    const visited = mine.filter(s => !!s.lastVisitHome).length;
    const touched = mine.filter(s => s.lastVisitPhone || s.lastVisitHome).length;
    stats[d] = {
      total: mine.length,
      called, visited, touched,
      notThisMonth: mine.filter(s => !isVisitedThisMonth(s)).length,
      never: mine.filter(s => !s.lastVisitPhone && !s.lastVisitHome).length,
      coverage: mine.length ? Math.round(touched / mine.length * 100) : 0,
      students: mine.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    };
  });
  return stats;
}

// حضور / اعتذار / غياب كل خادم، لكل نوع لوحده (مدارس الأحد واجتماع الخدام) — الغياب = مش حاضر ومش معتذر
const DASH_ATT_TYPES = [
  { type: 'sunday',  label: '⛪ مدارس الأحد' },
  { type: 'meeting', label: '👥 اجتماع الخدام' }
];

function computeDeaconAttendanceStats(type) {
  const att = (DEACON_ATTENDANCE && DEACON_ATTENDANCE[type]) || {};
  const exc = (DEACON_EXCUSES && DEACON_EXCUSES[type]) || {};
  const dates = sessionDates(att, exc, new Set(dashNames));
  return { totalDays: dates.length, rows: tally(att, exc, dashNames, dates) };
}

// رسم شريط أفقي مرتب (bar chart بسيط وواضح)
function dashBarChart(rows, color, suffix) {
  if (!rows.length) return `<div class="dash-empty">مفيش بيانات</div>`;
  const max = Math.max(...rows.map(r => r.value), 1);
  return rows.map((r, i) => {
    const rank = i < 3 ? `top${i + 1}` : '';
    const pct = Math.round(r.value / max * 100);
    return `<div class="dash-bar-row">
      <div class="dash-bar-head">
        <span class="dash-rank ${rank}">${i + 1}</span>
        <span class="dash-bar-name">${esc(r.name)}</span>
        <span class="dash-bar-val" style="color:${color}">${r.value}${suffix || ''}</span>
      </div>
      <div class="dash-bar-track"><div class="dash-bar-fill" style="width:${Math.max(pct, 3)}%;background:${color}"></div></div>
    </div>`;
  }).join('');
}

function dashCard(title, inner) {
  return `<div class="dash-card"><div class="dash-card-title">${esc(title)}</div>${inner}</div>`;
}

function buildDashboardHTML() {
  const stats = computeDashStats();
  const active = getDashPrefs();
  const names = dashNames.slice();
  const totalStudents = dashStudents.length;
  const noDeaconList = dashStudents
    .filter(s => !(deaconNameOf(s) || '').trim())
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  let out = '';

  if (active.includes('kpi')) {
    const totalCalled  = dashStudents.filter(s => !!s.lastVisitPhone).length;
    const totalVisited = dashStudents.filter(s => !!s.lastVisitHome).length;
    const avg = names.length ? (totalStudents / names.length).toFixed(1) : '0';
    out += dashCard('📋 ملخص عام', `<div class="dash-kpis">
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:var(--accent)">${names.length}</div><div class="dash-kpi-lbl">عدد الخدام</div></div>
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:var(--accent2)">${totalStudents}</div><div class="dash-kpi-lbl">عدد المخدومين</div></div>
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:var(--success)">${totalCalled}</div><div class="dash-kpi-lbl">اتكلم معاهم تليفون</div></div>
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:#f1c40f">${totalVisited}</div><div class="dash-kpi-lbl">اتزاروا في البيت</div></div>
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:var(--text)">${avg}</div><div class="dash-kpi-lbl">متوسط المخدومين للخادم</div></div>
      <div class="dash-kpi"><div class="dash-kpi-num" style="color:var(--danger)">${noDeaconList.length}</div><div class="dash-kpi-lbl">بدون خادم افتقاد</div></div>
    </div>`);
  }

  if (active.includes('topCalls')) {
    const rows = names.map(d => ({ name: d, value: stats[d].called })).sort((a, b) => b.value - a.value);
    out += dashCard('📞 الأكثر افتقادًا بالتليفون', dashBarChart(rows, 'var(--accent)'));
  }

  if (active.includes('topVisits')) {
    const rows = names.map(d => ({ name: d, value: stats[d].visited })).sort((a, b) => b.value - a.value);
    out += dashCard('🏠 الأكثر زيارة في البيت', dashBarChart(rows, '#f1c40f'));
  }

  if (active.includes('topServed')) {
    const rows = names.map(d => ({ name: d, value: stats[d].total })).sort((a, b) => b.value - a.value);
    out += dashCard('👥 الأكثر عددًا في المخدومين', dashBarChart(rows, 'var(--accent2)'));
  }

  if (active.includes('coverage')) {
    const rows = names.map(d => ({ name: d, value: stats[d].coverage })).sort((a, b) => b.value - a.value);
    out += dashCard('🎯 نسبة تغطية الافتقاد', dashBarChart(rows, 'var(--success)', '%'));
  }

  if (active.includes('late')) {
    const rows = names.map(d => ({ name: d, n: stats[d].notThisMonth, t: stats[d].total }))
      .filter(r => r.n > 0).sort((a, b) => b.n - a.n);
    const inner = rows.length
      ? rows.map(r => `<div class="dash-li">
          <span class="dash-li-name">${esc(r.name)}</span>
          <span class="dash-li-val">${r.n} من ${r.t}</span>
          <span class="dash-pill ${r.n >= r.t ? 'bad' : 'warn'}">لسه متأخر</span>
        </div>`).join('')
      : `<div class="dash-empty">تمام ✅ مفيش حد متأخر الشهر ده</div>`;
    out += dashCard('⏳ متأخرين في الافتقاد (الشهر ده)', inner);
  }

  if (active.includes('never')) {
    const rows = names.map(d => ({ name: d, n: stats[d].never })).filter(r => r.n > 0).sort((a, b) => b.n - a.n);
    const inner = rows.length
      ? rows.map(r => `<div class="dash-li">
          <span class="dash-li-name">${esc(r.name)}</span>
          <span class="dash-pill bad">${r.n} مخدوم مفيش تواصل</span>
        </div>`).join('')
      : `<div class="dash-empty">تمام ✅ كل المخدومين اتواصل معاهم</div>`;
    out += dashCard('🚫 مخدومين مفيش تواصل معاهم خالص', inner);
  }

  if (active.includes('deaconAtt')) {
    DASH_ATT_TYPES.forEach(({ type, label }) => {
      const { totalDays, rows: tallies } = computeDeaconAttendanceStats(type);
      if (!totalDays) {
        out += dashCard(`✅ حضور الخدام — ${label}`, `<div class="dash-empty">مفيش أيام متسجلة لسه</div>`);
        return;
      }
      const rows = names.map(d => ({ name: d, ...tallies[d] })).sort((a, b) => b.present - a.present || a.name.localeCompare(b.name, 'ar'));
      const inner = rows.map((r, i) => {
        const pct = Math.round(r.present / totalDays * 100);
        const cls = pct >= 75 ? 'ok' : pct >= 40 ? 'warn' : 'bad';
        return `<div class="dash-li">
          <span class="dash-rank ${i < 3 ? 'top' + (i + 1) : ''}">${i + 1}</span>
          <span class="dash-li-name">${esc(r.name)}</span>
          <span class="dash-li-val">✅ ${r.present} · 📝 ${r.excuse} · ❌ ${r.absent}</span>
          <span class="dash-pill ${cls}">${pct}%</span>
        </div>`;
      }).join('');
      out += dashCard(`✅ حضور الخدام — ${label} (${totalDays} يوم)`, inner);
    });
  }

  if (active.includes('noDeacon')) {
    const inner = noDeaconList.length
      ? noDeaconList.map(s => `<div class="dash-li">
          <span class="dash-li-name">${esc(s.name)}</span>
          <span class="dash-phone">${esc(studentPhonesLabel(s))}</span>
        </div>`).join('')
      : `<div class="dash-empty">تمام ✅ كل المخدومين ليهم خادم</div>`;
    out += dashCard('⚠️ مخدومين بدون خادم افتقاد', inner);
  }

  if (active.includes('list')) {
    const inner = names.slice().sort((a, b) => a.localeCompare(b, 'ar')).map(d => {
      const st = stats[d];
      const rows = st.students.length
        ? st.students.map(s => `<div class="dash-li">
            <span class="dash-li-name">${esc(s.name)}</span>
            <span class="dash-phone">${esc(studentPhonesLabel(s))}</span>
          </div>`).join('')
        : `<div class="dash-empty">مفيش مخدومين متسجلين تحت اسمه</div>`;
      return `<div class="dash-sub-name">🙏 ${esc(d)} <span style="font-size:11px;color:var(--text-dim);font-weight:700">(${st.total})</span></div>${rows}`;
    }).join('');
    out += dashCard('📄 قائمة تفصيلية بالتليفونات', inner || `<div class="dash-empty">مفيش خدام</div>`);
  }

  return out || `<div class="dash-empty">مختارتش أي قسم — دوس ⚙️ واختار الأقسام</div>`;
}

// الأدمن (ومسؤول الخدام في القسم ده): كل مخدومين القسم (كل الفصول). غير كده: فصوله بس.
async function loadDashStudents() {
  const managed = (state.currentUserRole === 'admin' || canUseServantsTab()) ? null : getUserManagedGrades();
  if (managed && !managed.length) return [];
  const col = collection(db, 'students');
  // 2026-12-24: the Firestore rules let a servant read only the kids of their own classes, and a manager of servants the kids of their
  // section: a query must say the section (and the classes). An admin keeps the old query.
  const isAdmin = state.currentUserRole === 'admin';
  const q = managed
    ? query(col, where('grade', 'in', managed.slice(0, 30)), where('section', '==', sectionTag()))
    : (isAdmin ? query(col, orderBy('name')) : query(col, where('section', '==', sectionTag())));
  const snap = await getDocsTtl(q, `students:${sectionTag()}:${managed ? 'dash:' + managed.join('|') : '*'}`);
  const list = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(inCurrentSection);
  if (!isAdmin) { list.sort((a, b) => ((a.name || '') < (b.name || '') ? -1 : (a.name || '') > (b.name || '') ? 1 : 0)); }
  return list;
}

const dashSubtitle = () => `كل الفصول · ${dashNames.length} خادم · ${dashStudents.length} مخدوم`;

// loads what the dashboard needs and shows it; rejects when the data cannot be read (the popup shows the error)
async function showDashboard() {
  // the dashboard needs every servant, their kids and the servants' attendance: load them now (cached for a few minutes)
  await Promise.all([ensureDeacons(), ensureDeaconAttendance()]);
  dashNames = [...new Set(getCurrentUserScopedDeaconRows().map(r => r.name))].sort((a, b) => a.localeCompare(b, 'ar'));
  if (!dashNames.length) { showToast('مفيش خدام مسجلين', 'info'); return; }
  dashStudents = await loadDashStudents();
  document.getElementById('dash-subtitle').textContent = dashSubtitle();
  document.getElementById('dash-body').innerHTML = buildDashboardHTML();
  document.getElementById('dash-view').style.display = 'block';
  document.body.style.overflow = 'hidden';
}

window.closeDashboard = () => {
  document.getElementById('dash-view').style.display = 'none';
  document.body.style.overflow = '';
};

// نسخة فاتحة من الداشبورد للطباعة / الحفظ كـ PDF
function buildDashboardPrintDocument(bodyHtml) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8">
<title>داشبورد الخدام</title>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&display=swap" rel="stylesheet">
<style>
  :root { --bg:#fff; --surface:#fff; --surface2:#f4f6fb; --border:#e2e6ef; --text:#222; --text-dim:#777;
          --accent:#4f8ef7; --accent2:#7c5cbf; --success:#2ecc71; --danger:#e74c3c; --radius:14px; --radius-sm:10px; }
  * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  body { font-family:'Cairo',Arial,sans-serif; background:#fff; color:var(--text); padding:18px; }
  h1 { font-size:18px; text-align:center; margin-bottom:4px; }
  .sub { font-size:12px; color:var(--text-dim); text-align:center; margin-bottom:18px; }
  .dash-card { background:#fff; border:1px solid var(--border); border-radius:var(--radius); padding:16px; margin-bottom:14px; page-break-inside:avoid; }
  .dash-card-title { font-size:15px; font-weight:800; margin-bottom:14px; }
  .dash-kpis { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }
  .dash-kpi { background:var(--surface2); border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px 8px; text-align:center; }
  .dash-kpi-num { font-size:22px; font-weight:900; }
  .dash-kpi-lbl { font-size:10px; color:var(--text-dim); margin-top:4px; }
  .dash-bar-row { margin-bottom:11px; }
  .dash-bar-head { display:flex; align-items:center; gap:8px; font-size:12px; margin-bottom:4px; }
  .dash-rank { width:20px; height:20px; border-radius:6px; background:var(--surface2); display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:800; color:var(--text-dim); flex-shrink:0; }
  .dash-rank.top1 { background:#fdf3cf; color:#c49b06; }
  .dash-rank.top2 { background:#eef1f2; color:#8d9698; }
  .dash-rank.top3 { background:#fbe7d6; color:#c4600f; }
  .dash-bar-name { flex:1; font-weight:700; }
  .dash-bar-val { font-weight:800; }
  .dash-bar-track { height:7px; background:var(--surface2); border-radius:6px; overflow:hidden; }
  .dash-bar-fill { height:100%; border-radius:6px; }
  .dash-li { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:7px 0; border-bottom:1px solid #f0f0f0; font-size:12px; }
  .dash-li:last-child { border-bottom:none; }
  .dash-li-name { font-weight:700; flex:1; }
  .dash-li-val { font-size:11px; color:var(--text-dim); }
  .dash-phone { font-size:11px; color:#555; direction:ltr; }
  .dash-pill { font-size:10px; font-weight:700; padding:3px 8px; border-radius:20px; }
  .dash-pill.bad { background:#fdeceb; color:var(--danger); }
  .dash-pill.ok { background:#eafaf1; color:#27ae60; }
  .dash-pill.warn { background:#fef9e7; color:#c49b06; }
  .dash-sub-name { font-size:13px; font-weight:800; margin:12px 0 5px; padding-bottom:4px; border-bottom:1px solid var(--border); }
  .dash-empty { color:#999; font-size:11px; text-align:center; padding:8px 0; }
  @media print { @page { margin:11mm; } }
</style></head>
<body>
  <h1>📊 داشبورد الخدام</h1>
  <div class="sub">${esc(dashSubtitle())} · ${new Date().toLocaleDateString('ar-EG', { day:'numeric', month:'long', year:'numeric' })}</div>
  ${bodyHtml}
</body></html>`;
}

window.printDashboard = () => {
  const win = window.open('', '_blank');
  if (!win) { showToast('امنع حظر النوافذ المنبثقة للموقع ده من إعدادات المتصفح', 'error'); return; }
  win.document.open();
  win.document.write(genderizeText(buildDashboardPrintDocument(buildDashboardHTML())));
  win.document.close();
  setTimeout(() => { try { win.focus(); win.print(); } catch (e) {} }, 500);
};
