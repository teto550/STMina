// Changes the kids' passwords that are still stored as text (`student_secrets/{id}.password`) into the hashed form the app uses since
// 2026-12-24 (src/core/secret-hash.ts): { hash, salt, algo: 'pbkdf2-sha256', iterations: 100000 }, and removes the text. After this nobody,
// the admin included, can read a password back: the kid's profile only CHECKS a password the admin types. Nothing logs in to STMina with
// these passwords, so no login breaks; what goes is the admin's "👁 إظهار / 📋 نسخ" on old passwords.
//   node tools/firestore/hash-student-passwords.cjs                  dry run: counts only, writes nothing anywhere
//   node tools/firestore/hash-student-passwords.cjs --apply --limit 1     test on one document first (open that kid's profile and check)
//   node tools/firestore/hash-student-passwords.cjs --apply          all of them
// With --apply it FIRST saves the text passwords to backups/<date>-hash-student-passwords/ (git-ignored, on this computer only), so the
// change can be undone. That file holds every password as text: delete it once you have checked the app.
// Runs with your own `firebase login` (owner access), which is not bound by the Firestore rules. Reads `student_secrets` twice.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { call, init, done, listAll } = require('./_client.cjs');
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const APPLY = process.argv.includes('--apply'), LIMIT = arg('--limit') ? +arg('--limit') : Infinity;
const ITERATIONS = 100000;
const BK = path.resolve(__dirname, '..', '..', 'backups', new Date().toLocaleDateString('sv') + '-hash-student-passwords');

async function scan() {
  const docs = await listAll('student_secrets');
  const counts = { total: docs.length, hashed: 0, text: 0, empty: 0 }, todo = [];
  for (const d of docs) {
    const f = d.fields || {};
    if (f.hash) { counts.hashed++; }
    else if (f.password && typeof f.password.stringValue === 'string' && f.password.stringValue !== '') {
      counts.text++; todo.push({ id: d.name.split('/').pop(), name: d.name, updateTime: d.updateTime, password: f.password.stringValue });
    } else { counts.empty++; }
  }
  return { todo, counts };
}
function hashed(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256').toString('hex');
  return { hash: { stringValue: hash }, salt: { stringValue: salt.toString('hex') }, algo: { stringValue: 'pbkdf2-sha256' }, iterations: { integerValue: String(ITERATIONS) } };
}
// `password` is in the mask but not in the fields: Firestore removes it
const write = (d, updateTime) => call('firestore_update_document', {
  document: { name: d.name, fields: hashed(d.password) }, updateMask: { fieldPaths: ['hash', 'salt', 'algo', 'iterations', 'password'] }, currentDocument: { updateTime },
});

(async () => {
  await init();
  const { todo, counts } = await scan();
  console.log('before:', JSON.stringify(counts));
  console.log(`${todo.length} password(s) stored as text -> would be hashed`);
  if (!APPLY) { console.log('DRY RUN. Nothing written. Add --apply (with --limit 1 first).'); return done(0); }
  const list = todo.slice(0, LIMIT);
  fs.mkdirSync(BK, { recursive: true });
  const bkFile = path.join(BK, `passwords-${new Date().toLocaleTimeString('sv').replace(/:/g, '')}.json`);
  fs.writeFileSync(bkFile, JSON.stringify(list.map(d => ({ doc: 'student_secrets/' + d.id, password: d.password })), null, 1));
  console.log('backup of the text passwords (DELETE IT after checking the app):', bkFile);
  let i = 0, ok = 0; const failed = [];
  const worker = async () => { while (i < list.length) { const d = list[i++];
    const r = await write(d, d.updateTime);
    if (r.error) { failed.push(d.id); continue; }   // changed meanwhile: left as it is, a second run picks it up
    ok++; } };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(`hashed: ${ok}/${list.length}, failed: ${failed.length}`); failed.slice(0, 10).forEach(f => console.log('  FAIL student_secrets/' + f));
  const after = await scan(); console.log('after:', JSON.stringify(after.counts));
  done(failed.length ? 1 : 0);
})().catch(e => { console.error('ABORT:', e.message); done(1); });
