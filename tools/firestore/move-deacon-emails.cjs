// Moves the `email` field of the servants list (`deacons`, which anyone can read because the registration form lists the names) to
// `deacon_emails/{same id}` = { email }, which only approved accounts can read (firestore.rules, 2026-12-12). Only documents that HAVE an
// email are touched; the email is first written to deacon_emails, then removed from deacons. Safe to run twice.
//   node tools/firestore/move-deacon-emails.cjs                 dry run: prints how many would move, writes only a local backup
//   node tools/firestore/move-deacon-emails.cjs --apply --limit 1     test on one person first
//   node tools/firestore/move-deacon-emails.cjs --apply          all of them
// Run it BEFORE publishing the rules that forbid an email on `deacons`. Reads the `deacons` collection twice (before and after).
const fs = require('fs'), path = require('path');
const { call, init, done, listAll, P } = require('./_client.cjs');
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const APPLY = process.argv.includes('--apply'), LIMIT = arg('--limit') ? +arg('--limit') : Infinity;
const BK = path.resolve(__dirname, '..', '..', 'backups', new Date().toLocaleDateString('sv') + '-move-deacon-emails'); // git-ignored

const emailOf = d => (d.fields && d.fields.email && d.fields.email.stringValue || '').trim().toLowerCase();
async function scan() {
  const docs = await listAll('deacons');
  return { total: docs.length, withEmail: docs.filter(d => emailOf(d)).map(d => ({ id: d.name.split('/').pop(), name: d.name, email: emailOf(d), updateTime: d.updateTime })) };
}
(async () => {
  await init();
  const before = await scan();
  console.log(`deacons: ${before.total} document(s), ${before.withEmail.length} with an email -> would move to deacon_emails`);
  fs.mkdirSync(BK, { recursive: true });
  const bkFile = path.join(BK, `emails-${new Date().toLocaleTimeString('sv').replace(/:/g, '')}${APPLY ? '-apply' : '-dry'}.json`);
  fs.writeFileSync(bkFile, JSON.stringify(before.withEmail.map(d => ({ doc: 'deacons/' + d.id, email: d.email })), null, 1));
  console.log('backup of the emails (a new file every run):', bkFile);
  if (!APPLY) { console.log('DRY RUN. Nothing written to Firestore. Add --apply (optionally --limit 1 first).'); return done(0); }
  const todo = before.withEmail.slice(0, LIMIT); let ok = 0; const failed = [];
  for (const d of todo) {
    const w = await call('firestore_update_document', { document: { name: `${P}/deacon_emails/${d.id}`, fields: { email: { stringValue: d.email } } }, updateMask: { fieldPaths: ['email'] } });
    if (w.error) { failed.push(`deacons/${d.id}: ${w.error}`); continue; }
    // empty fields + the field in the mask = remove that one field; only if the document did not change since it was read
    const r = await call('firestore_update_document', { document: { name: d.name, fields: {} }, updateMask: { fieldPaths: ['email'] }, currentDocument: { updateTime: d.updateTime } });
    if (r.error) { failed.push(`deacons/${d.id} (email copied, not removed): ${r.error}`); continue; }
    ok++;
  }
  console.log(`moved: ${ok}/${todo.length}, failed: ${failed.length}`); failed.slice(0, 10).forEach(f => console.log('  FAIL', f));
  const after = await scan();
  console.log(after.withEmail.length ? `${after.withEmail.length} still with an email on deacons${LIMIT < Infinity ? ' (expected: you used --limit)' : ''}` : 'no email left on deacons: you can publish the rules now');
  done(failed.length ? 1 : 0);
})().catch(e => { console.error('ABORT:', e.message); done(1); });
