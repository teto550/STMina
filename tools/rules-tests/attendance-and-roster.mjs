// Firestore rules check, run against the LOCAL emulators only (project "demo-stmina": no connection to the real project):
//   npm run test:rules
// Checks (2026-12-24):
//   - attendance is ticked / unticked only by an admin or a servant of the kid's own class (roles, old grade field, lead, phase lead),
//     in the shape every screen writes { studentId, date, section, timestamp }; nobody edits a written day
//   - every approved account still READS the attendance (the lists, statistics and export read whole days)
//   - the servants list (deacons) is read by any signed-in login (step 2 of the sign-up), never by someone not signed in
// Prints one line per check. With EXPECT=new it exits with 1 when a check does not behave as the fixed rules should.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import {
  addDoc, collection, connectFirestoreEmulator, deleteDoc, doc, getDocs, getFirestore, increment, query, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { randomBytes } from 'node:crypto';

const PROJECT = 'demo-stmina';
const G4 = 'سنة رابعة ابتدائي';
const G5 = 'سنة خامسة ابتدائي';
const G6 = 'سنة سادسة ابتدائي';
const tag = randomBytes(3).toString('hex');

// the emulator accepts this "owner" token as a bypass of the rules (that is how an admin / the console writes)
const toValue = (v) => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
  return { stringValue: String(v) };
};
const ownerWrite = async (path, data) => {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)])) }),
  });
  if (!res.ok) throw new Error(`owner write failed: ${res.status} ${await res.text()}`);
};

let n = 0;
const app = () => {
  const a = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: 'localhost' }, `t${n++}`);
  const auth = getAuth(a);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(a);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return { auth, db };
};
// one Firebase app per dummy servant; `fields: null` = a login with no account document (step 1 of the sign-up)
const account = async (name, fields) => {
  const { auth, db } = app();
  const email = `${name}.${tag}@example.test`;
  const cred = await createUserWithEmailAndPassword(auth, email, randomBytes(9).toString('base64url'));
  const uid = cred.user.uid;
  if (fields) {
    await ownerWrite(`users/${uid}`, { name, email, role: 'deacon', section: 'boys', phones: ['01000000000'], ...fields });
  }
  return { uid, db };
};

const admin = await account('admin', { status: 'approved', role: 'admin', grade: '' });
const serv = await account('serv', { status: 'approved', grade: G4 });
const other = await account('other', { status: 'approved', grade: G5 });
const lead = await account('lead', { status: 'approved', grade: G5, isLead: true });
const phase = await account('phase', { status: 'approved', grade: G5, isPhaseLead: true, phaseGrades: [G6] });
const cells = await account('cells', { status: 'approved', grade: '', access: { admin: false, cells: ['male:4'], sections: ['boys'] } });
const girlsCells = await account('girlscells', { status: 'approved', grade: '', section: 'girls', access: { admin: false, cells: ['female:4'], sections: ['girls'] } });
const pending = await account('pending', { status: 'pending', grade: G4 });
const newLogin = await account('newlogin', null);
const nobody = app(); // not signed in at all

const kid = async (id, grade, section = 'boys') => { await ownerWrite(`students/${id}-${tag}`, { name: id, grade, section, attendanceCount: 0 }); return `${id}-${tag}`; };
const k4 = await kid('k4', G4);
const k5 = await kid('k5', G5);
const k6 = await kid('k6', G6);
const k4g = await kid('k4g', G4, 'girls');
const day = '2026-12-24';
const seeded = async (studentId, section = 'boys') => {
  const id = `att-${randomBytes(4).toString('hex')}`;
  await ownerWrite(`attendance/${id}`, { studentId, date: day, section });
  return id;
};
await ownerWrite(`deacons/d-${tag}`, { name: 'خادم', grade: G4, section: 'boys' });

const results = [];
const check = async (name, shouldBeAllowed, action) => {
  let outcome = 'allowed';
  let detail = '';
  try {
    await action();
  } catch (e) {
    outcome = 'DENIED';
    detail = `${e.code || ''} ${String(e.message || '').split('\n')[0]}`.trim();
  }
  const ok = (outcome === 'allowed') === shouldBeAllowed;
  results.push({ name, expected: shouldBeAllowed ? 'allowed' : 'denied', outcome, ok, detail });
};
const tick = (who, studentId, extra = {}) => addDoc(collection(who.db, 'attendance'), { studentId, date: day, section: 'boys', timestamp: serverTimestamp(), ...extra });
// what recordStudentAttendance writes: the day and the counter, in one batch
const tickWithCount = (who, studentId) => {
  const b = writeBatch(who.db);
  b.set(doc(collection(who.db, 'attendance')), { studentId, date: day, section: 'boys', timestamp: serverTimestamp() });
  b.update(doc(who.db, 'students', studentId), { attendanceCount: increment(1) });
  return b.commit();
};
const untick = async (who, studentId, section = 'boys') => deleteDoc(doc(who.db, 'attendance', await seeded(studentId, section)));

// ticking
await check('1. servant of the class (old grade field) ticks a kid of it, with the counter (one batch)', true, () => tickWithCount(serv, k4));
await check('2. servant whose roles give the class (male:4) ticks a kid of it', true, () => tick(cells, k4));
await check('3. lead ticks a kid of their class', true, () => tick(lead, k5));
await check('4. phase lead ticks a kid of a class of their phase', true, () => tick(phase, k6));
await check('5. admin ticks any kid', true, () => tick(admin, k6));
await check('6. girls\' servant (female:4) ticks a girls\' kid of the class', true, () => tick(girlsCells, k4g, { section: 'girls' }));
await check('7. must be forbidden: servant ticks a kid of another class', false, () => tick(other, k4));
await check('8. must be forbidden: girls\' servant ticks a boys\' kid', false, () => tick(girlsCells, k4));
await check('9. must be forbidden: pending account ticks a kid', false, () => tick(pending, k4));
await check('10. must be forbidden: a tick for a kid who does not exist', false, () => tick(serv, `ghost-${tag}`));
await check('11. must be forbidden: a tick with extra fields', false, () => tick(serv, k4, { note: 'x' }));
await check('12. must be forbidden: a tick with a date that is not YYYY-MM-DD', false, () => tick(serv, k4, { date: '24/12/2026' }));
await check('13. must be forbidden: a tick with another section value', false, () => tick(serv, k4, { section: 'all' }));
// unticking
await check('14. servant of the class unticks a kid of it', true, () => untick(serv, k4));
await check('15. phase lead unticks a kid of their phase', true, () => untick(phase, k6));
await check('16. admin unticks any kid', true, () => untick(admin, k5));
await check('17. must be forbidden: servant unticks a kid of another class', false, () => untick(other, k4));
await check('18. must be forbidden: servant edits a written day', false, async () => updateDoc(doc(serv.db, 'attendance', await seeded(k4)), { date: '2026-12-25' }));
// reading stays as it was
await check('19. any approved servant still reads a whole day (lists, statistics, export)', true, () => getDocs(query(collection(other.db, 'attendance'), where('date', '==', day))));
await check('20. must be forbidden: pending account reads the attendance', false, () => getDocs(query(collection(pending.db, 'attendance'), where('date', '==', day))));
// the servants list
await check('21. a new login with no account yet (sign-up step 2) reads the servants list', true, () => getDocs(collection(newLogin.db, 'deacons')));
await check('22. an approved servant reads the servants list', true, () => getDocs(collection(serv.db, 'deacons')));
await check('23. must be forbidden: someone not signed in reads the servants list', false, () => getDocs(collection(nobody.db, 'deacons')));

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      expected ${r.expected}, got ${r.outcome}${r.detail ? `  -> ${r.detail}` : ''}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} behave as the fixed rules should`);
process.exit(process.env.EXPECT === 'new' && failed ? 1 : 0);
