// @ts-nocheck
import { esc, jsArg } from '@/core/html';
import { doc, updateDoc } from 'firebase/firestore';
import { deaconNameOf } from '@/core/servants-index';
import { state } from '@/core/state';
import { credsEsc } from '@/features/import-export/import-creds';
import { getDocFast } from '@/core/firestore-helpers';
import { todayKey } from '@/core/utils';
import { attendanceDayLabel, lastAttendancePhrase, shownAttendanceCount, weeksAgo } from '@/core/attendance-history';
import { loadAttendanceTotal } from '@/features/students/attendance-total';
import { renderTodayList } from '@/features/attendance/attendance';
import { db } from '@/core/firebase';
import { avatarPlaceholder } from '@/features/students/photos';
import { logActivity } from '@/core/presence';
import { badKeysOf, badLabelsOf } from '@/core/bad-data';
import { secretMatches } from '@/core/secret-hash';

// the phone rows of the file and the "wrong data" key each one answers to
const PHONE_BAD_KEY = { 'تليفون الأب': 'father', 'تليفون الأم': 'mother', 'تليفون المخدوم': 'student' };

// ===== STUDENT PROFILE =====
window.openProfile = (id) => {
  const s = state.allStudents.find(x => x.id === id);
  if (!s) return;

  // Header
  document.getElementById('prof-edit-id').value = id;
  const profAvatar = document.getElementById('prof-avatar');
  profAvatar.innerHTML = avatarPlaceholder(s.name, s.photo, 56, { accent: true, photoTarget: `student:${s.id}` });
  document.getElementById('prof-name').textContent   = s.name;
  document.getElementById('prof-grade').textContent  = s.grade || '';

  // Stars
  const starCount = s.starCount || 0;
  document.getElementById('prof-stars').innerHTML = Array.from({ length: 6 }, (_, i) => i < starCount ? '⭐' : '☆').join('');
  document.getElementById('prof-stars-actions').innerHTML = state.currentUserRole ? `
    <button onclick="changeStar('${jsArg(id)}',-1)" style="background:rgba(231,76,60,0.12);border:1px solid rgba(231,76,60,0.3);border-radius:8px;color:var(--danger);font-size:16px;font-weight:700;width:32px;height:32px;cursor:pointer">−</button>
    <button onclick="changeStar('${jsArg(id)}',1)" style="background:rgba(46,204,113,0.12);border:1px solid rgba(46,204,113,0.3);border-radius:8px;color:var(--success);font-size:16px;font-weight:700;width:32px;height:32px;cursor:pointer">+</button>
  ` : '';

  // Attendance of THIS student only: one small query, instead of loading the whole attendance history for a profile.
  // The total comes from the real attendance days (+ what a year promotion kept without its days), not from the stored counter.
  document.getElementById('prof-count').textContent = String(shownAttendanceCount(s));
  document.getElementById('prof-last').textContent = '…';
  const datesCont = document.getElementById('prof-attend-dates');
  const summary = document.getElementById('prof-att-summary');
  setProfAttendOpen(false);
  summary.innerHTML = '<span class="prof-att-dim">جاري التحميل…</span>';
  datesCont.innerHTML = '';
  const profToken = window.__profToken = (window.__profToken || 0) + 1;
  loadAttendanceTotal(s).then(t => {
    if (profToken !== window.__profToken) { return; } // another profile was opened meanwhile
    if (!t) {
      summary.innerHTML = '<span class="prof-att-dim">مش قادر أجيب أيام الحضور دلوقتي</span>';
      document.getElementById('prof-last').textContent = '—';
      return;
    }
    renderProfAttendance(t);
    if (t.needsFix) { window.renderStudentsList?.(); renderTodayList(); } // the corrected count shows in the lists too
  });

  // Details rows
  const phones = [
    { icon:'📞', key:'تليفون الأب',    val: s.phoneDad || '' },
    { icon:'📞', key:'تليفون الأم',    val: s.phoneMom || '' },
    { icon:'📱', key:'تليفون المخدوم', val: s.phoneStudent || '' },
  ];
  // ===== العنوان + موقع GPS =====
  const hasGeo  = s.geoLat != null && s.geoLng != null;
  const mapsUrl = hasGeo ? `https://www.google.com/maps/dir/?api=1&destination=${Number(s.geoLat)},${Number(s.geoLng)}` : '';
  const addrTxt = String(s.address || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let geoRowHtml = '';
  if (addrTxt || hasGeo || state.currentUserRole) {
    const geoMeta = hasGeo
      ? ['موقع GPS محفوظ',
         s.geoAt  ? new Date(s.geoAt).toLocaleDateString('ar-EG', { day:'numeric', month:'short', year:'numeric' }) : '',
         s.geoAcc ? `دقة ~${Number(s.geoAcc) || 0} م` : ''].filter(Boolean).join(' · ')
      : '';
    geoRowHtml = `<div class="prof-row" style="flex-wrap:wrap">
      <div class="prof-icon">📍</div>
      <div style="flex:1;min-width:0">
        <div class="prof-key">العنوان</div>
        ${hasGeo
          ? `<a href="${mapsUrl}" target="_blank" rel="noopener" class="prof-val" style="display:block;color:var(--accent);text-decoration:underline;text-underline-offset:3px">${addrTxt || 'افتح الموقع على الخريطة'}</a>
             <div style="font-size:11px;color:var(--text-dim);margin-top:3px">${geoMeta}</div>`
          : (addrTxt ? `<div class="prof-val">${addrTxt}</div>` : `<div class="prof-val" style="color:var(--text-dim);font-weight:400">لسه مفيش عنوان</div>`)}
      </div>
      ${hasGeo ? `<a href="${mapsUrl}" target="_blank" rel="noopener" style="background:rgba(var(--accent-rgb),0.12);border:1px solid rgba(var(--accent-rgb),0.3);border-radius:10px;color:var(--accent);padding:8px 14px;font-size:13px;font-weight:700;text-decoration:none">🧭 وصّلني</a>` : ''}
      ${state.currentUserRole ? `<div style="width:100%;display:flex;gap:8px;margin-top:8px">
        <button id="prof-geo-btn" class="action-btn green" style="flex:1;padding:10px;font-size:13px" onclick="captureStudentLocation('${jsArg(id)}')">${hasGeo ? '🔄 تحديث الموقع' : '📍 تحديد العنوان بالـ GPS'}</button>
        ${hasGeo ? `<button class="action-btn red" style="padding:10px 14px;font-size:13px" onclick="clearStudentLocation('${jsArg(id)}')">🗑</button>` : ''}
      </div>` : ''}
    </div>`;
  }
  // ===== ID (لكل الخدام) + الباسورد (أدمن/مسؤول المرحلة بس) =====
  const idRowHtml = s.kidId ? `<div class="prof-row"><div class="prof-icon">🆔</div><div style="flex:1;min-width:0"><div class="prof-key">ID</div><div class="prof-val" dir="ltr" style="text-align:right;user-select:all">${credsEsc(s.kidId)}</div></div></div>` : '';
  // لينك الصورة اللي اتثبّت من الشيت: بيتفتح جوه البرنامج بس، ومفيش زرار تعديل
  const photoLinkRowHtml = s.photoLink ? `<div class="prof-row"><div class="prof-icon">📷</div><div style="flex:1;min-width:0"><div class="prof-key">لينك الصورة (ثابت)</div><a href="#" class="prof-val" dir="ltr" style="text-align:right;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--accent)" onclick="openStudentPhotoLink('${jsArg(id)}');return false">${credsEsc(String(s.photoLink).length > 48 ? String(s.photoLink).slice(0, 45) + '…' : s.photoLink)}</a></div></div>` : '';
  const showPw = !!s.kidId && canSeeStudentPassword(s);
  const pwRowHtml = showPw ? `<div class="prof-row"><div class="prof-icon">🔑</div><div style="flex:1;min-width:0"><div class="prof-key">الباسورد <span style="font-size:10px;color:var(--warning)">(للأدمن ومسؤول المرحلة بس)</span></div><div id="prof-pw-val" class="prof-val" style="color:var(--text-dim);font-weight:400">…</div></div><div id="prof-pw-actions" style="display:flex;gap:6px"></div></div>` : '';
  // بيانات خاطئة: الخانات الغلط بتتلوّن بالأحمر (الاسم فوق، والباقي صفوف)
  const bk = new Set(badKeysOf(s));
  document.getElementById('prof-name').classList.toggle('bad-name', bk.has('name'));
  if (bk.has('address') && geoRowHtml) { geoRowHtml = geoRowHtml.replace('class="prof-row"', 'class="prof-row bad"'); }
  const fields = [
    { icon:'🆔', key:'ID', val:'', html: idRowHtml, phone:false },
    { icon:'🔑', key:'الباسورد', val:'', html: pwRowHtml, phone:false },
    { icon:'📷', key:'لينك الصورة', val:'', html: photoLinkRowHtml, phone:false },
    { icon:'🎂', key:'تاريخ الميلاد', val: s.dob ? new Date(s.dob).toLocaleDateString('ar-EG') : '', phone: false, bad: bk.has('dob') },
    { icon:'📍', key:'العنوان', val: '', html: geoRowHtml, phone: false },
    ...phones.map(p => ({ ...p, phone: true, bad: bk.has(PHONE_BAD_KEY[p.key]) })),
    { icon:'✝️', key:'أب الاعتراف',   val: s.confessor || '',   phone: false, bad: bk.has('confessor') },
    { icon:'🙏', key:'خادم الافتقاد', val: deaconNameOf(s) || '',      phone: false },
    { icon:'📞', key:'آخر افتقاد تليفوني', val: s.lastVisitPhone ? (() => { const d=new Date(s.lastVisitPhone); const m=(new Date().getFullYear()-d.getFullYear())*12+(new Date().getMonth()-d.getMonth()); return d.toLocaleDateString('ar-EG',{day:'numeric',month:'long',year:'numeric'}) + (m===0?' (هذا الشهر)':' · منذ '+m+' شهر'); })() : '', phone: false },
    { icon:'🏠', key:'آخر افتقاد منزلي',   val: s.lastVisitHome  ? (() => { const d=new Date(s.lastVisitHome);  const m=(new Date().getFullYear()-d.getFullYear())*12+(new Date().getMonth()-d.getMonth()); return d.toLocaleDateString('ar-EG',{day:'numeric',month:'long',year:'numeric'}) + (m===0?' (هذا الشهر)':' · منذ '+m+' شهر'); })() : '', phone: false },
    { icon:'📝', key:'ملاحظات',          val: s.notes || '',         phone: false },
  ];

  // الخانة الغلط لازم تظهر حتى لو فاضية (عشان الخادم يشوفها ويصلّحها)
  const badBanner = bk.size ? `<div class="bad-banner">🚩 بيانات خاطئة: ${badLabelsOf(s).join('، ')}</div>` : '';
  document.getElementById('prof-details').innerHTML = badBanner + fields
    .filter(f => f.val || f.html || f.bad)
    .map(f => f.html ? f.html : `<div class="prof-row${f.bad ? ' bad' : ''}">
      <div class="prof-icon">${f.icon}</div>
      <div style="flex:1">
        <div class="prof-key">${f.key}</div>
        ${f.phone && f.val
          ? `<a href="tel:${esc(f.val)}" class="prof-val phone-link">${esc(f.val)}</a>`
          : `<div class="prof-val">${esc(f.val) || '—'}</div>`
        }
      </div>
      ${f.phone && f.val ? `<a href="tel:${esc(f.val)}" style="background:rgba(46,204,113,0.12);border:1px solid rgba(46,204,113,0.3);border-radius:10px;color:var(--success);padding:8px 14px;font-size:13px;font-weight:700;text-decoration:none">📲 اتصل</a>` : ''}
    </div>`)
    .join('') || '<div style="color:var(--text-dim);text-align:center;padding:20px">لا توجد بيانات إضافية</div>';

  document.getElementById('profile-modal').style.display = 'block';
  document.body.style.overflow = 'hidden';
  if (showPw) loadStudentPassword(id);
};

const escHtml = (v) => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the arrow that opens / closes the list of attendance days
function setProfAttendOpen(open) {
  const btn = document.getElementById('prof-att-toggle');
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  btn.classList.toggle('open', open);
  document.getElementById('prof-attend-dates').style.display = open ? 'flex' : 'none';
}
window.toggleProfAttendDates = () => {
  setProfAttendOpen(document.getElementById('prof-att-toggle').getAttribute('aria-expanded') !== 'true');
};

function renderProfAttendance(t) {
  const today = todayKey();
  const last = t.dates[0] || null;
  document.getElementById('prof-count').textContent = String(t.total);
  document.getElementById('prof-att-total').textContent = t.total ? `(${t.total})` : '';
  const summary = document.getElementById('prof-att-summary');
  if (last) {
    const p = last.split('-');
    document.getElementById('prof-last').textContent = `${p[2]}/${p[1]}/${p[0]}`;
    const n = weeksAgo(last, today);
    const tone = n <= 1 ? 'good' : n <= 3 ? 'warn' : 'bad';
    summary.innerHTML = `<span class="prof-att-day">آخر حضور: ${escHtml(attendanceDayLabel(last, { withYear: last.slice(0, 4) !== today.slice(0, 4) }))}</span>`
      + `<span class="prof-att-ago ${tone}">${escHtml(lastAttendancePhrase(last, today))}</span>`;
  } else if (t.carry) {
    // حضر قبل كده بس التواريخ التفصيلية اتشالت (بعد ترقية سنة) — العدد لسه محفوظ في ملفه
    document.getElementById('prof-last').textContent = 'قبل الترقية الأخيرة';
    summary.innerHTML = '<span class="prof-att-dim">آخر حضور قبل الترقية الأخيرة</span>';
  } else {
    document.getElementById('prof-last').textContent = 'لم يحضر بعد';
    summary.innerHTML = '<span class="prof-att-dim">لم يحضر بعد</span>';
  }
  const chips = t.dates.map(d => `<span class="prof-att-chip">✅ ${escHtml(attendanceDayLabel(d, { withYear: true }))}</span>`);
  if (t.carry) {
    chips.push(`<div class="prof-att-dim" style="width:100%">${t.dates.length ? '+ ' : '✅ '}حضر ${Number(t.carry) || 0} مرة قبل آخر ترقية سنة (التواريخ دي اتشالت، بس العدد محفوظ)</div>`);
  }
  document.getElementById('prof-attend-dates').innerHTML = chips.join('')
    || '<div class="prof-att-dim">لم يحضر بعد</div>';
}

window.closeProfile = () => {
  document.getElementById('profile-modal').style.display = 'none';
  document.body.style.overflow = '';
};

// ===== باسورد المخدوم (أدمن فقط) =====
function canSeeStudentPassword(s) {
  return state.currentUserRole === 'admin';
}

async function loadStudentPassword(id) {
  const valEl = () => document.getElementById('prof-pw-val');
  const stale = () => document.getElementById('prof-edit-id').value !== id || !valEl();
  try {
    const snap = await getDocFast(doc(db, 'student_secrets', id), 6000);
    if (stale()) return;
    if (!snap) { valEl().textContent = 'غير متاح دلوقتي'; return; }
    const data = snap.exists() ? snap.data() : {};
    // 2026-12-24: a hashed password cannot be shown, only checked: the admin types what the kid says and the app tells if it matches
    if (typeof data.hash === 'string') { showPasswordCheck(valEl(), data); return; }
    const pw = data.password || ''; // an old one, stored as text before tools/firestore/hash-student-passwords.cjs ran
    if (!pw) { valEl().textContent = 'غير مسجل'; return; }
    const MASK = '••••••••';
    let shown = false;
    const v = valEl();
    v.textContent = MASK; v.setAttribute('dir', 'ltr');
    v.style.cssText = 'text-align:right;unicode-bidi:plaintext;user-select:all;word-break:break-all;letter-spacing:1px';
    const mk = (txt, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = txt; return b; };
    const tog = mk('👁 إظهار', 'action-btn'), cp = mk('📋 نسخ', 'action-btn green');
    tog.onclick = () => { shown = !shown; v.textContent = shown ? pw : MASK; tog.textContent = shown ? '🙈 إخفاء' : '👁 إظهار'; };
    cp.onclick = async () => { try { await navigator.clipboard.writeText(pw); showToast('اتنسخ الباسورد', 'success'); } catch (e) { showToast('معرفتش أنسخ', 'error'); } };
    document.getElementById('prof-pw-actions').replaceChildren(tog, cp);
  } catch (e) {
    console.error(e);
    if (!stale()) valEl().textContent = 'غير متاح';
  }
}

function showPasswordCheck(v, stored) {
  v.textContent = '🔒 مسجّل ومتشفّر';
  const box = document.createElement('input');
  box.type = 'text'; box.className = 'search-input'; box.placeholder = 'اكتب الباسورد اللي المخدوم بيقوله'; box.setAttribute('dir', 'ltr');
  box.style.cssText = 'margin:6px 0 0;padding:8px 10px;font-size:13px';
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'action-btn'; btn.textContent = '✔ تأكد';
  const out = document.createElement('div'); out.style.cssText = 'font-size:12px;margin-top:4px';
  btn.onclick = async () => {
    const typed = box.value;
    if (!typed) { return; }
    btn.disabled = true;
    try {
      const ok = await secretMatches(typed, stored);
      out.textContent = ok ? '✅ صح، ده الباسورد بتاعه' : '❌ مش ده الباسورد';
      out.style.color = ok ? 'var(--success)' : 'var(--danger)';
    } finally { btn.disabled = false; }
  };
  const actions = document.getElementById('prof-pw-actions');
  actions.style.flexWrap = 'wrap';
  actions.replaceChildren(box, btn, out);
}

// ===== STUDENT GPS LOCATION =====
let geoCapturing = false;

async function saveStudentGeo(id, data, okMsg, logAction) {
  const s = state.allStudents.find(x => x.id === id);
  try {
    const p = updateDoc(doc(db, 'students', id), data);
    // أوفلاين: الكتابة بتتخزن على الجهاز وتترفع لوحدها، فمنستناش الرد
    if (navigator.onLine) await p; else p.catch(console.error);
    if (s) Object.assign(s, data);
    logActivity(logAction, s ? s.name : '');
    showToast(navigator.onLine ? okMsg : 'اتحفظ وهيترفع لما النت يرجع', 'success');
    const pm = document.getElementById('profile-modal');
    if (pm.style.display === 'block' && document.getElementById('prof-edit-id').value === id) openProfile(id);
  } catch (e) {
    console.error(e);
    showToast('حصل خطأ أثناء الحفظ', 'error');
  }
}

window.captureStudentLocation = (id) => {
  const s = state.allStudents.find(x => x.id === id);
  if (!s || geoCapturing) return;
  if (!navigator.geolocation) { showToast('المتصفح ده مش بيدعم تحديد الموقع', 'error'); return; }
  if (s.geoLat != null && !confirm('فيه موقع محفوظ قبل كده. تستبدله بموقعك الحالي؟')) return;

  geoCapturing = true;
  const btn = document.getElementById('prof-geo-btn');
  const idleText = btn ? btn.textContent : '';
  const setBtn = (txt, busy) => { if (btn) { btn.textContent = txt; btn.disabled = busy; btn.style.opacity = busy ? '0.7' : '1'; } };
  setBtn('⏳ بحدد موقعك…', true);

  let best = null, finished = false, watchId = null, timer = null;
  const stop = () => { if (watchId !== null) navigator.geolocation.clearWatch(watchId); clearTimeout(timer); };
  const abort = (msg) => { finished = true; stop(); geoCapturing = false; setBtn(idleText, false); showToast(msg, 'error'); };

  const finish = async () => {
    if (finished) return;
    if (!best) { abort('معرفتش أحدد الموقع، جرب تاني'); return; }
    finished = true; stop();
    const acc = Math.round(best.coords.accuracy);
    if (acc > 100 && !confirm(`دقة الموقع ضعيفة (~${acc} متر).\nلو تقدر اقف في مكان مفتوح وجرب تاني.\nتحفظه برضو؟`)) {
      geoCapturing = false; setBtn(idleText, false); return;
    }
    await saveStudentGeo(id, {
      geoLat: +best.coords.latitude.toFixed(6),
      geoLng: +best.coords.longitude.toFixed(6),
      geoAcc: acc,
      geoAt:  Date.now(),
    }, '📍 اتحفظ موقع المخدوم', 'حدد موقع GPS');
    geoCapturing = false;
    setBtn(idleText, false);
  };

  // بنتابع القراءات كام ثانية ونختار الأدق (أول قراءة غالباً بتبقى تقريبية)
  watchId = navigator.geolocation.watchPosition(
    pos => {
      if (finished) return;
      if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
      setBtn(`⏳ دقة الموقع ~${Math.round(best.coords.accuracy)} م…`, true);
      if (best.coords.accuracy <= 20) finish();
    },
    err => {
      if (finished) return;
      if (best) { finish(); return; }
      abort(err.code === 1 ? 'اسمح للمتصفح بالوصول للموقع'
          : err.code === 3 ? 'شغّل الـ GPS وجرب تاني'
          : 'الموقع مش متاح دلوقتي');
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
  );
  timer = setTimeout(finish, 12000);
};

window.clearStudentLocation = async (id) => {
  if (!confirm('تمسح موقع الـ GPS المحفوظ للمخدوم ده؟')) return;
  await saveStudentGeo(id, { geoLat: null, geoLng: null, geoAcc: null, geoAt: null }, 'اتمسح الموقع', 'مسح موقع GPS');
};
