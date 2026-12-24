// Adds `section: 'boys'` to every kid file (`students`) that has no section yet (2026-12-24). The app has always treated a missing section as
// the boys' section (inCurrentSection), so nothing changes for anyone; but the 2026-12-24 rules let a servant read only the kids a query
// names by class AND section, so a kid file without the field would disappear from the servants' lists. RUN THIS BEFORE THOSE RULES GO LIVE.
// Only documents WITHOUT a section are touched (safe to run twice); only that one field is written.
//   node tools/firestore/set-student-section.cjs                  dry run: prints the counts, writes only a local list
//   node tools/firestore/set-student-section.cjs --apply --limit 1     test on one document first
//   node tools/firestore/set-student-section.cjs --apply          all of them
// Reads the `students` collection twice (~1000 reads each), so do not run it again and again (free plan: 50,000 reads a day).
const fs = require('fs'), path = require('path');
const { call, init, done, listAll } = require('./_client.cjs');
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const APPLY = process.argv.includes('--apply'), LIMIT = arg('--limit') ? +arg('--limit') : Infinity;
const BK = path.resolve(__dirname, '..', '..', 'backups', new Date().toLocaleDateString('sv') + '-set-student-section'); // git-ignored

async function scan() {
  const docs = await listAll('students');
  const counts = { total: docs.length, boys: 0, girls: 0, missing: 0, other: 0 }, missing = [];
  for (const d of docs) {
    const s = d.fields && d.fields.section && d.fields.section.stringValue;
    if (s === 'boys' || s === 'girls') { counts[s]++; }
    else if (d.fields && d.fields.section) { counts.other++; }       // a section that is neither: reported, never overwritten
    else { counts.missing++; missing.push({ id: d.name.split('/').pop(), name: d.name, updateTime: d.updateTime }); }
  }
  return { missing, counts };
}
const write = (d, updateTime) => call('firestore_update_document', { document: { name: d.name, fields: { section: { stringValue: 'boys' } } }, updateMask: { fieldPaths: ['section'] }, currentDocument: { updateTime } });

(async () => {
  await init();
  const { missing, counts } = await scan();
  console.log('before:', JSON.stringify(counts));
  console.log(`${missing.length} kid file(s) without a section -> would set section = 'boys'`);
  fs.mkdirSync(BK, { recursive: true });
  const bkFile = path.join(BK, `docs-${new Date().toLocaleTimeString('sv').replace(/:/g, '')}${APPLY ? '-apply' : '-dry'}.json`);
  fs.writeFileSync(bkFile, JSON.stringify(missing.map(d => ({ doc: 'students/' + d.id, section: null, willSet: 'boys' })), null, 1));
  console.log('list of documents (a new file every run):', bkFile);
  if (!APPLY) { console.log('DRY RUN. Nothing written to Firestore. Add --apply (optionally --limit 1 first).'); return done(0); }
  const todo = missing.slice(0, LIMIT); let i = 0, ok = 0; const failed = [];
  const worker = async () => { while (i < todo.length) { const d = todo[i++];
    let r = await write(d, d.updateTime);
    if (r.error) { const cur = await call('firestore_get_document', { name: d.name }); if (cur.error) { failed.push(d.id); continue; }
      if (cur.fields && cur.fields.section) { ok++; continue; }        // someone set it meanwhile: leave it
      r = await write(d, cur.updateTime); if (r.error) { failed.push(d.id); continue; } }
    ok++; } };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`written: ${ok}/${todo.length}, failed: ${failed.length}`); failed.slice(0, 10).forEach(f => console.log('  FAIL students/' + f));
  const after = await scan(); console.log('after:', JSON.stringify(after.counts));
  console.log(after.missing.length ? `${after.missing.length} still without a section${LIMIT < Infinity ? ' (expected: you used --limit)' : ''}` : 'every kid file now has a section');
  done(failed.length ? 1 : 0);
})().catch(e => { console.error('ABORT:', e.message); done(1); });
