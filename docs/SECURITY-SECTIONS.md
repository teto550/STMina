# Access by section (boys / girls), gender and class

## Rules the user asked for
- A servant who is female and not an admin may only use the girls' section, is sent straight to it when she logs in, and only
  sees her own class. (Male servants: boys' section.) Admins may use both sections.
- `gender` on servants holds ONLY `'male'` or `'female'`.

## What is enforced today (in the app, client side)
| Rule | Where |
| --- | --- |
| `gender` decides the section: female -> girls, male -> boys (older accounts fall back to the `section` field, then boys) | `accountSection()` in `core/section.ts` |
| On login a non-admin is redirected to her section and the device is switched (guard against loops: `sectionRedirect` in sessionStorage; if the switch fails she is refused with a message) | `checkAccountSection()` + `onAuthStateChanged` in `auth.ts` |
| The "switch section" menu item is hidden for non-admins and `toggleAppSection()` refuses them | `app-shell.ts`, `section.ts` |
| A non-admin without a class is refused (never handed the first class by default) | `auth.ts` |
| A servant only sees her class (students are queried by class; the class bar and the directory are managers-only; `switchActiveGrade` refuses other classes) | existing code |
| Registration asks "ذكر / أنثى"; the choice switches the device to that section and stores `gender` + `section` | `index.html`, `section.ts`, `auth.ts` |
| New servants added by an admin get `gender` from the section they are added in | `servants.ts` |
| `?section=girls` / `?section=boys` in the URL points the device at that section (a direct girls' link) | `section.ts` |

Data check (2026-09-24): none of the 32 accounts had a `section` or `gender`; 6 admins, 23 approved servants (all have a class),
3 rejected. `tools/firestore/set-gender.cjs` sets `gender: 'male'` on all existing `users` and `deacons` (run by the user).

## What is NOT protected yet (be honest about it)
Everything above lives in the browser. A technically skilled logged-in servant could still ask Firestore directly for data of
the other section or another class, because the Firestore security rules (kept in the Firebase console, not in this repo) only
check "approved user" for students, attendance and servants' attendance, and let anyone read `deacons` (needed for the
registration list). Real protection needs rules like:

```
function myGender()  { return myDoc().get('gender', 'male'); }
function mySection() { return myGender() == 'female' ? 'girls' : 'boys'; }
match /students/{id} {
  allow read: if isApproved() && (isAdmin() ||
    (resource.data.get('section','boys') == mySection() &&
     (resource.data.grade == myDoc().get('grade','') || resource.data.grade in myDoc().get('phaseGrades', []))));
}
// same idea for attendance, deaconAttendance, parts_distribution, part_notifications; and a rule that only allows
// gender in ['male','female'] on create/update of users and deacons.
```
Catch: for LIST queries Firestore requires the query itself to be constrained the way the rule is (it will not filter results),
and older documents have no `section` field (missing = boys), so `where('section','==','boys')` would miss them.
So the safe order is:
1. Back up, then add `section: 'boys'` to every old document (students, attendance, deaconAttendance, deacons, users,
   parts_distribution, activity_log) with a script like the other tools.
2. Add `where('section','==',SECTION)` to the app's queries (and `where('grade', ...)` where the rule needs it).
3. Test the rules in the Rules Playground / emulator, then deploy them. A wrong rule locks everybody out, so do it in a quiet moment.
Not started; needs the user's go-ahead. The same applies to the other Firebase project.

## Kids' passwords (`student_secrets`)
Decision (2026-09-25, revised): the import screen and the display stay, but only admins may use them. Rules: keep `create`/`list`/`get` for
admins only and remove the "phase lead may read one document" exception once roles exist (the code path `canSeeStudentPassword` follows the same
change). No new UI work.

Permanent (2026-10-20): a kid's ID (`students.kidId`) and password (`student_secrets`) are written once and never change, not even by an admin.
`kidId` cannot be changed or removed once set; `student_secrets` has no `update`, and its `delete` is allowed only when the kid's own file is deleted
in the same batch (`existsAfter`), so "delete the password and write another" is impossible. The delete flow (`purgeStudents`) therefore deletes the
file and the password in ONE batch. DEPLOY ORDER: publish the app first, then the rules (an old app deletes the password first and would be refused).
The import screen (`import-creds.ts`) only looks at the open class and at the sheet rows of the same gender and year (`core/creds-scope.ts`).

## Leads, moving oneself, deleting students (2026-12-12)
Three holes closed in `firestore.rules`, checked by `tools/rules-tests/lead-and-students.mjs` (part of `npm run test:rules`):
- A class lead used to be able to change any field of any account of their class except `role` and `isLead` (so `access`, `isPhaseLead`,
  `phaseGrades`, the status of approved accounts). Now a lead may only approve or reject a PENDING request of their own class and section,
  writing only `status` and `deaconId`, which is exactly what `approveJoinRequest` / `rejectJoinRequest` write for a non-admin.
- A servant could change their own `grade` / `section` (no screen does it). A lead moving to another class became that class's lead. Now both
  are admin-only.
- Any approved account could delete any student of both sections. Now `delete` is for an admin, a servant whose class it is (`worksOnClass`),
  or a phase lead whose `phaseGrades` hold the student's class. Reading students is unchanged (any approved account).
No app change is needed and no data migration: deploy the rules alone (`firebase deploy --only firestore:rules`).
Still open: `deacons` is readable without signing in (registration needs the names) and holds `email`; hiding the emails needs the email moved
to a signed-in-only place (access-link, admin roles) and a data migration.
Publishing (2026-12-12): `.github/workflows/firestore-rules.yml` runs `npm run test:rules` on every change to the rules or their tests, and on
main publishes the rules to Firebase without any stored key (Workload Identity, account `rules-publisher` with only the "Firebase Rules
Admin" role; `tools/publish-rules.mjs`). It can also be started by hand from the Actions tab (Run workflow).

## Servants' emails (2026-12-12)
`deacons` stays readable without signing in, because the registration form lists the names before the account exists. So it no longer holds
an email: the roles screen writes the email to `deacon_emails/{deaconId}` = { email } (read: approved accounts, who approve requests and link
them by email in `core/access-link.ts`; write: admins), and the rules refuse a `deacons` create / update that carries `email`. Old documents
are moved once with `tools/firestore/move-deacon-emails.cjs`; ORDER: publish the app, run the script, then publish the rules. Checked by
`tools/rules-tests/deacon-emails.mjs`.

## Sign-up and what people write (2026-12-24)
- A new `users` document may hold only the fields the form writes (`hasOnly` in the create rule), so an account cannot arrive with its own
  `deaconId` or `access`. Approval ignores and removes both if an older request has them, and a lead cannot approve such a request at all.
- Picking a name from the public list never makes an admin: the admin role needs the email recorded for that person (`core/access-link.ts`). The
  request card tells an admin what the approval gives before they tap.
- Everything people write goes through `esc` / `jsArg` (`src/core/html.ts`) before it enters an HTML string of an old screen.

## 2026-12-24: attendance by class, servants list behind a login
- **`attendance`**: a day is ticked / unticked only by an admin or a servant of the kid's own class (`takesAttendanceOf` in `firestore.rules`:
  `worksOnClass`, the lead of the class, the phase lead of the grade; the kid's class is read from `students/{studentId}`), and only in the
  shape every screen writes: `{ studentId, date: 'YYYY-MM-DD', section: 'boys' | 'girls', timestamp: serverTimestamp() }`. No update.
  Reading is unchanged (every approved account). Two screens changed to fit: the export's "delete this date" deletes, for a servant, only the
  kids of the class open now (an admin the whole day); the year promotion clears the old days BEFORE moving the kids (a lead may delete only the
  attendance of their own class). Spec: `tools/rules-tests/attendance-and-roster.mjs`. Supabase: an RLS policy on `attendance` joining `students`.
- **`deacons`**: readable by any signed-in login only (was: the whole internet). The sign-up is two steps (`src/react/screens/auth/register/`):
  step 1 makes the login (email + password, `startRegistration`), step 2 reads the list, picks the class and the name and writes the pending
  account (`registerServant`, which uses the signed-in login). A login left between the steps gets the "not registered" screen; signing up
  again with the same email and password finishes it.
- **`students` (read)**: a kid file is read only by an admin, a manager of the servants of the kid's section, or a servant of the kid's
  own class (`seesKid`). A list query must name the section, and for a servant of classes the class(es) too: `loadStudents` and the
  dashboard ask `where('grade', ...) + where('section', ...)` for anyone but an admin. The rules read `kid.section` with no default, so
  every kid file needs the field: `tools/firestore/set-student-section.cjs` adds it, and a new kid must carry it. A servant edits only a kid
  they may see and never changes its section. Spec: `tools/rules-tests/kids-read-and-secrets.mjs`.
- **`student_secrets`**: a new password is stored only as `{ hash, salt, algo: 'pbkdf2-sha256', iterations }` (`src/core/secret-hash.ts`); the
  rules refuse a text `password`. Old text ones stay readable by the admin until `tools/firestore/hash-student-passwords.cjs` changes them.
  The profile shows a hashed password as locked, with a box that checks what the admin types. Nothing logs in to STMina with these passwords.
