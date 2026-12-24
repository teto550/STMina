// Firestore rules check, run against the LOCAL emulators only (project "demo-stmina": no connection to the real project):
//   npm run test:rules
// Dummy servants sign up in the Auth emulator; their account documents and a few students are seeded with the emulator's "owner" bypass.
// Checks (2026-12-12): the servants list `deacons` never holds an email (2026-12-24: and it is no longer readable without signing in, see
// attendance-and-roster.mjs); the emails live in `deacon_emails/{deaconId}`, read by approved accounts and written by admins only.
// Prints one line per check. With EXPECT=new it exits with 1 when a check does not behave as the fixed rules should.
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, query, collection, setDoc, updateDoc, where } from 'firebase/firestore';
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

// a visitor of the registration form: no login at all
const anonApp = initializeApp({ apiKey: 'demo-key', projectId: PROJECT, authDomain: 'localhost' }, 'anon');
const anonDb = getFirestore(anonApp);
connectFirestoreEmulator(anonDb, '127.0.0.1', 8080);

const admin = await account('admin', { status: 'approved', role: 'admin', grade: '' });
const serv = await account('serv', { status: 'approved', grade: G4 });
const pend = await account('pend', { status: 'pending', grade: G4 });
const P = `p-${tag}`;
await ownerWrite(`deacons/${P}`, { name: `person ${tag}`, grade: G4, section: 'boys', roleIds: [] });
await ownerWrite(`deacon_emails/${P}`, { email: `person.${tag}@example.test` });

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

await check('1. must be forbidden since 2026-12-24: someone not signed in reads the servants list', false, () => getDocs(collection(anonDb, 'deacons')));
await check('2. must stay forbidden: no login reads an email', false, () => getDoc(doc(anonDb, 'deacon_emails', P)));
await check('3. must stay forbidden: no login lists the emails', false, () => getDocs(collection(anonDb, 'deacon_emails')));
await check('4. must stay forbidden: a pending account reads an email', false, () => getDoc(doc(pend.db, 'deacon_emails', P)));
await check('5. an approved account (who approves requests) finds a person by email', true, () =>
  getDocs(query(collection(serv.db, 'deacon_emails'), where('email', '==', `person.${tag}@example.test`))));
await check('6. must stay forbidden: a non-admin writes an email', false, () => setDoc(doc(serv.db, 'deacon_emails', P), { email: 'x@example.test' }));
await check('7. admin writes an email', true, () => setDoc(doc(admin.db, 'deacon_emails', P), { email: `person.${tag}@example.test` }));
await check('8. admin adds a person to the list (no email on it)', true, () => setDoc(doc(admin.db, 'deacons', `q-${tag}`), { name: `q ${tag}`, section: 'boys', roleIds: [] }));
await check('9. must stay forbidden: an email on the public list', false, () => updateDoc(doc(admin.db, 'deacons', P), { email: 'x@example.test' }));
await check('10. admin removes a person and their email', true, async () => { await deleteDoc(doc(admin.db, 'deacons', `q-${tag}`)); await deleteDoc(doc(admin.db, 'deacon_emails', P)); });

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}\n      expected ${r.expected}, got ${r.outcome}${r.detail ? `  -> ${r.detail}` : ''}`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} behave as the fixed rules should`);
process.exit(process.env.EXPECT === 'new' && failed ? 1 : 0);
