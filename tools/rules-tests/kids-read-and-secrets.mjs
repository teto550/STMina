// Firestore rules check, run against the LOCAL emulators only (project "demo-stmina": no connection to the real project):
//   npm run test:rules
// Checks (2026-12-24):
//   - a kid's file (name, birth date, phones, address) is read only by an admin, a manager of the servants of the kid's section, or a
//     servant of the kid's own class (roles, old grade field, lead, phase lead); a list query must name the section (and the class)
//   - the queries the app makes (src/features/students/students.ts, src/features/dashboard/dashboard.ts) are allowed for those people
//   - a kid's password is written only hashed (hash + salt + algo + iterations), never as text, and read by an admin only
// Prints one line per check. With EXPECT=new it exits with 1 when a check does not behave as the fixed rules should.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, orderBy, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { randomBytes } from 'node:crypto';

const PROJECT = 'demo-stmina';
const G3 = 'سنة تالتة ابتدائي';
const G4 = 'سنة رابعة ابتدائي';
const G5 = 'سنة خامسة ابتدائي';
const G6 = 'سنة سادسة ابتدائي';
const tag = randomBytes(3).toString('hex');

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
const account = async (name, fields) => {
  const a = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: 'localhost' }, `k${n++}`);
  const auth = getAuth(a);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(a);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const cred = await createUserWithEmailAndPassword(auth, `${name}.${tag}@example.test`, randomBytes(9).toString('base64url'));
  await ownerWrite(`users/${cred.user.uid}`, { name, email: `${name}.${tag}@example.test`, role: 'deacon', section: 'boys', phones: ['010'], ...fields });
  return { uid: cred.user.uid, db };
};

const admin = await account('admin', { status: 'approved', role: 'admin', grade: '' });
const serv = await account('serv', { status: 'approved', grade: G4 });
const other = await account('other', { status: 'approved', grade: G5 });
const lead = await account('lead', { status: 'approved', grade: G5, isLead: true });
const phase = await account('phase', { status: 'approved', grade: G3, isPhaseLead: true, phaseGrades: [G6] });
const cells = await account('cells', { status: 'approved', grade: '', access: { admin: false, cells: ['male:4', 'male:3'], sections: ['boys'] } });
const girlsCells = await account('girlscells', { status: 'approved', grade: '', section: 'girls', access: { admin: false, cells: ['female:4'], sections: ['girls'] } });
const manager = await account('manager', { status: 'approved', grade: '', access: { admin: false, cells: [], sections: ['boys'], servants: ['male'] } });
const pending = await account('pending', { status: 'pending', grade: G4 });

const kid = async (id, grade, section = 'boys') => { await ownerWrite(`students/${id}-${tag}`, { name: id, grade, section, phoneDad: '010' }); return `${id}-${tag}`; };
const k4 = await kid('k4', G4);
const k5 = await kid('k5', G5);
const k6 = await kid('k6', G6);
const k4g = await kid('k4g', G4, 'girls');
await ownerWrite(`student_secrets/${k4}`, { password: 'old-text' });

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
const col = (who) => collection(who.db, 'students');
const one = (who, id) => getDoc(doc(who.db, 'students', id));
const classQuery = (who, grade, section = 'boys') => getDocs(query(col(who), where('grade', '==', grade), where('section', '==', section)));

// one kid file
await check('1. servant of the class (old grade field) reads a kid of it', true, () => one(serv, k4));
await check('2. servant whose roles give the class reads a kid of it', true, () => one(cells, k4));
await check('3. lead reads a kid of their class', true, () => one(lead, k5));
await check('4. phase lead reads a kid of a class of their phase', true, () => one(phase, k6));
await check('5. manager of the boys\' servants reads any boys\' kid', true, () => one(manager, k6));
await check('6. admin reads any kid', true, () => one(admin, k4g));
await check('7. must be forbidden: servant reads a kid of another class', false, () => one(other, k4));
await check('8. must be forbidden: girls\' servant reads a boys\' kid of the same class number', false, () => one(girlsCells, k4));
await check('9. must be forbidden: manager of the boys\' servants reads a girls\' kid', false, () => one(manager, k4g));
await check('10. must be forbidden: pending account reads a kid', false, () => one(pending, k4));
await check('11. reading a kid file that does not exist is not an error', true, () => one(serv, `ghost-${tag}`));
// the app's queries
await check('12. servant: their class (grade + section), as loadStudents asks', true, () => classQuery(serv, G4));
await check('13. roles servant: one of their classes', true, () => classQuery(cells, G3));
await check('14. girls\' servant: their class in the girls\' section', true, () => classQuery(girlsCells, G4, 'girls'));
await check('15. servant: all their classes at once (grade in [...] + section), as the dashboard asks', true, () => getDocs(query(col(cells), where('grade', 'in', [G3, G4]), where('section', '==', 'boys'))));
await check('16. phase lead: their grades at once (own class + phase)', true, () => getDocs(query(col(phase), where('grade', 'in', [G3, G6]), where('section', '==', 'boys'))));
await check('17. manager of servants: the whole section', true, () => getDocs(query(col(manager), where('section', '==', 'boys'))));
await check('18. admin: every kid, sorted by name (the old query)', true, () => getDocs(query(col(admin), orderBy('name'))));
await check('19. admin: a class without the section (the old query)', true, () => getDocs(query(col(admin), where('grade', '==', G4))));
await check('20. must be forbidden: servant asks for another class', false, () => classQuery(serv, G5));
await check('21. must be forbidden: servant asks for every kid', false, () => getDocs(col(serv)));
await check('22. must be forbidden: servant asks for their class WITHOUT the section (would hold the girls\' class too)', false, () => getDocs(query(col(serv), where('grade', '==', G4))));
await check('23. must be forbidden: servant asks for the whole section', false, () => getDocs(query(col(serv), where('section', '==', 'boys'))));
await check('24. must be forbidden: girls\' servant asks for the boys\' class', false, () => classQuery(girlsCells, G4, 'boys'));
// editing a kid file
await check('25a. servant of the class edits a kid of it (phone)', true, () => updateDoc(doc(serv.db, 'students', k4), { phoneDad: '011' }));
await check('25b. servant of the class moves a kid to another class (the edit screen)', true, () => updateDoc(doc(cells.db, 'students', k4), { grade: G3 }));
await check('25c. must be forbidden: servant edits a kid of another class', false, () => updateDoc(doc(other.db, 'students', k6), { phoneDad: '011' }));
await check('25d. must be forbidden: servant moves a kid to the other section', false, () => updateDoc(doc(lead.db, 'students', k5), { section: 'girls' }));
await check('25e. must be forbidden: a new kid file with no section', false, () => setDoc(doc(serv.db, 'students', `new-${tag}`), { name: 'x', grade: G4 }));
await check('25f. a new kid file with its section', true, () => setDoc(doc(serv.db, 'students', `new2-${tag}`), { name: 'x', grade: G4, section: 'boys' }));
// passwords
const hashed = { hash: 'a'.repeat(64), salt: 'b'.repeat(32), algo: 'pbkdf2-sha256', iterations: 100000 };
await check('25. admin stores a hashed password', true, () => setDoc(doc(admin.db, 'student_secrets', k5), { ...hashed, createdAt: serverTimestamp() }));
await check('26. must be forbidden: admin stores a password as text', false, () => setDoc(doc(admin.db, 'student_secrets', k6), { password: 'secret1', createdAt: serverTimestamp() }));
await check('27. must be forbidden: a hashed password with the text next to it', false, () => setDoc(doc(admin.db, 'student_secrets', k6), { ...hashed, password: 'x' }));
await check('28. must be forbidden: a weak hash (few iterations)', false, () => setDoc(doc(admin.db, 'student_secrets', k6), { ...hashed, iterations: 1000 }));
await check('29. must be forbidden: changing a stored password', false, () => setDoc(doc(admin.db, 'student_secrets', k5), { ...hashed, hash: 'c'.repeat(64) }));
await check('30. admin still reads an old (text) record until it is migrated', true, () => getDoc(doc(admin.db, 'student_secrets', k4)));
await check('31. must be forbidden: servant of the class reads the password', false, () => getDoc(doc(serv.db, 'student_secrets', k4)));
await check('32. must be forbidden: servant stores a password', false, () => setDoc(doc(serv.db, 'student_secrets', k6), hashed));

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      expected ${r.expected}, got ${r.outcome}${r.detail ? `  -> ${r.detail}` : ''}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} behave as the fixed rules should`);
process.exit(process.env.EXPECT === 'new' && failed ? 1 : 0);
