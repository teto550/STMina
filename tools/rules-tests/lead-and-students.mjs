// Firestore rules check, run against the LOCAL emulators only (project "demo-stmina": no connection to the real project):
//   npm run test:rules
// Dummy servants sign up in the Auth emulator; their account documents and a few students are seeded with the emulator's "owner" bypass.
// Checks (2026-12-12):
//   - a class lead may only approve / reject a pending request of their own class (status + deaconId), nothing else on any account
//   - nobody moves themselves to another class or section
//   - a student is deleted only by an admin or a servant of the student's own class (roles, old grade field or phase grades)
// Prints one line per check. With EXPECT=new it exits with 1 when a check does not behave as the fixed rules should.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore, updateDoc } from 'firebase/firestore';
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

// one Firebase app per dummy servant, so each one has its own signed-in user
let n = 0;
const account = async (name, fields) => {
  const app = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: 'localhost' }, `a${n++}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const email = `${name}.${tag}@example.test`;
  const cred = await createUserWithEmailAndPassword(auth, email, randomBytes(9).toString('base64url'));
  const uid = cred.user.uid;
  await ownerWrite(`users/${uid}`, { name, email, role: 'deacon', section: 'boys', phones: ['01000000000'], ...fields });
  return { uid, db };
};

const lead = await account('lead', { status: 'approved', grade: G4, isLead: true });
const serv = await account('serv', { status: 'approved', grade: G4 });
const other = await account('other', { status: 'approved', grade: G5 });
const phase = await account('phase', { status: 'approved', grade: G5, isPhaseLead: true, phaseGrades: [G6] });
const cells = await account('cells', { status: 'approved', grade: '', access: { admin: false, cells: ['male:4'], sections: ['boys'] } });
const girlsCells = await account('girlscells', { status: 'approved', grade: '', section: 'girls', access: { admin: false, cells: ['female:4'], sections: ['girls'] } });
const pendA = await account('penda', { status: 'pending', grade: G4 });
const pendB = await account('pendb', { status: 'pending', grade: G4 });
const pendC = await account('pendc', { status: 'pending', grade: G4 });
const pendForged = await account('pendforged', { status: 'pending', grade: G4, access: { admin: false, cells: ['male:4'], sections: ['boys'], servants: ['male'] } });
const pend5 = await account('pend5', { status: 'pending', grade: G5 });
const pendGirls = await account('pendgirls', { status: 'pending', grade: G4, section: 'girls' });

const kid = async (id, grade, section = 'boys') => { await ownerWrite(`students/${id}-${tag}`, { name: id, grade, section }); return `${id}-${tag}`; };
const s1 = await kid('s1', G4);
const s2 = await kid('s2', G4);
const s3 = await kid('s3', G6);
const s4 = await kid('s4', G4);
const s5 = await kid('s5', G4);
const s6 = await kid('s6', G4);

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
const user = (who, target) => doc(who.db, 'users', target.uid);
const student = (who, id) => doc(who.db, 'students', id);

// the class lead (what approveJoinRequest / rejectJoinRequest write for a non-admin)
await check('1. lead approves a pending request of their class (status + deaconId)', true, () => updateDoc(user(lead, pendA), { status: 'approved', deaconId: 'D-1' }));
await check('2. lead rejects a pending request of their class', true, () => updateDoc(user(lead, pendB), { status: 'rejected' }));
await check('3. must stay forbidden: lead approves a request of another class', false, () => updateDoc(user(lead, pend5), { status: 'approved' }));
await check('4. must stay forbidden: lead approves a request of the other section', false, () => updateDoc(user(lead, pendGirls), { status: 'approved' }));
await check('5. must stay forbidden: lead gives access while approving', false, () => updateDoc(user(lead, pendC), { status: 'approved', access: { admin: true, cells: [], sections: [] } }));
await check('6. must stay forbidden: lead makes an approved servant a phase lead', false, () => updateDoc(user(lead, serv), { isPhaseLead: true, phaseGrades: [G5, G6] }));
await check('7. must stay forbidden: lead rejects an approved servant', false, () => updateDoc(user(lead, serv), { status: 'rejected' }));
await check('8. must stay forbidden: lead changes the access of an approved servant', false, () => updateDoc(user(lead, serv), { access: { admin: false, cells: ['male:5'], sections: ['boys'] } }));
await check('8b. must stay forbidden: lead approves a request that carries its own access', false, () => updateDoc(user(lead, pendForged), { status: 'approved' }));
// moving oneself
await check('9. own data still editable (phones)', true, () => updateDoc(user(serv, serv), { phones: ['01111111111'], phone: '01111111111' }));
await check('10. must stay forbidden: lead moves themselves to another class', false, () => updateDoc(user(lead, lead), { grade: G5 }));
await check('11. must stay forbidden: servant moves themselves to the other section', false, () => updateDoc(user(serv, serv), { section: 'girls' }));
// students
await check('12. servant of the class reads a student of it (2026-12-24: a servant of another class no longer does)', true, () => getDoc(student(serv, s1)));
await check('13. servant of the class (old grade field) deletes a student of it', true, () => deleteDoc(student(serv, s1)));
await check('14. servant whose roles give the class (male:4) deletes a student of it', true, () => deleteDoc(student(cells, s2)));
await check('15. phase lead deletes a student of a class of their phase', true, () => deleteDoc(student(phase, s3)));
await check('16. lead deletes a student of their class', true, () => deleteDoc(student(lead, s6)));
await check('17. must stay forbidden: servant of another class deletes a student', false, () => deleteDoc(student(other, s4)));
await check('18. must stay forbidden: girls\' servant (female:4) deletes a boys\' student', false, () => deleteDoc(student(girlsCells, s4)));
await check('19. must stay forbidden: pending account deletes a student', false, () => deleteDoc(student(pendC, s5)));

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      expected ${r.expected}, got ${r.outcome}${r.detail ? `  -> ${r.detail}` : ''}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} behave as the fixed rules should`);
process.exit(process.env.EXPECT === 'new' && failed ? 1 : 0);
