# Attendance count of a student (2026-12-13)

## Why some kids had a negative count
`students.attendanceCount` is a counter. Two bugs made it drift below zero:
- Removing a tick (`doRemoveAttendance`) always wrote `increment(-1)`, even when no attendance document was found and deleted.
- Ticking a kid (`markPresent`) raised the counter only after the server had answered the attendance write. Offline, or with the page
  closed before that answer, the attendance was synced later but the `+1` was lost; a later "remove" then took the count below zero.

## Now
- A tick writes the attendance document and `+1` in ONE batch (`recordStudentAttendance`), so both are queued together offline.
- A removal lowers the counter only when it really deleted something (`removeStudentAttendanceOn`, -1 per day, not per document).
  Deleting a whole date in the export screen lowers each kid once.
- The real total is **distinct days in `attendance` + `students.attendanceCarry`** (`src/core/attendance-history.ts`).
  `attendanceCarry` is the attendance whose days were deleted on purpose: the year promotion now writes it (total before the purge).
  Files without it (older ones, or after a servant typed a new count in the edit form, which writes `attendanceCarry: null`) use
  `max(0, attendanceCount - number of attendance documents)`.
- Opening a student's file reads that student's days (one small query), shows the total, the last day with how many attendance weeks ago
  (week = Saturday -> Friday) and, behind an arrow, every day. When the stored counter or carry is wrong, the file writes them back, but
  only after a server answer (a list from the device cache may miss days).
- After the students of a class load, the few with a negative counter are recounted the same way (once per page load). The lists never
  show a number below zero (`shownAttendanceCount`).

No security rule change: any approved account may already update a student, and `attendanceCarry` is a plain number on the student file
(for a Supabase move: same column rules as `attendanceCount`). No data is deleted.
