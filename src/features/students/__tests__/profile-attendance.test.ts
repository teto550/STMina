// @ts-nocheck
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';

const listStudentAttendance = vi.fn();
const saveStudentAttendanceTotal = vi.fn(() => Promise.resolve());
vi.mock('@/core/firebase', () => ({ db: {}, auth: {}, app: {} }));
vi.mock('@/api/attendance-history', () => ({
  listStudentAttendance: (...a) => listStudentAttendance(...a),
  saveStudentAttendanceTotal: (...a) => saveStudentAttendanceTotal(...a),
  recordStudentAttendance: vi.fn(() => Promise.resolve()),
  removeStudentAttendanceOn: vi.fn(() => Promise.resolve(1)),
}));
vi.mock('@/core/presence', () => ({ logActivity: vi.fn() }));
vi.mock('@/core/utils', async (orig) => ({ ...(await orig()), todayKey: () => '2026-12-13' }));
vi.mock('@/features/attendance/attendance', () => ({ renderTodayList: vi.fn() }));
vi.mock('@/features/import-export/import-creds', () => ({ credsEsc: (v) => String(v) }));
vi.mock('@/features/students/photos', () => ({ avatarPlaceholder: () => '' }));

import { state } from '@/core/state';
import '@/features/students/student-profile';

// the real markup of the student file, taken from index.html
const html = readFileSync('index.html', 'utf8');
const modal = html.slice(html.indexOf('<div id="profile-modal"'), html.indexOf('<div id="prof-details"'));

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('student file: attendance total, last day and the list of days', () => {
  beforeEach(() => {
    document.body.innerHTML = modal + '<div id="prof-details"></div><input id="prof-edit-id">';
    window.renderStudentsList = vi.fn();
    listStudentAttendance.mockReset();
    saveStudentAttendanceTotal.mockClear();
  });

  it('fixes a negative count from the real days and shows the last attendance with how long ago', async () => {
    state.allStudents = [{ id: 's1', name: 'مينا', grade: 'سنة تالتة ابتدائي', attendanceCount: -2 }];
    listStudentAttendance.mockResolvedValue({ dates: ['2026-11-27', '2026-11-20', '2026-11-27'], fromServer: true });
    window.openProfile('s1');
    expect(document.getElementById('prof-count').textContent).toBe('0'); // never negative, even before the days arrive
    await flush();
    expect(document.getElementById('prof-count').textContent).toBe('2');
    expect(document.getElementById('prof-att-summary').textContent).toContain('من 3 أسابيع');
    expect(document.getElementById('prof-att-summary').textContent).toContain('الجمعة');
    expect(saveStudentAttendanceTotal).toHaveBeenCalledWith('s1', 2, 0);
    expect(state.allStudents[0].attendanceCount).toBe(2);
  });

  it('keeps the days closed until the arrow is pressed', async () => {
    state.allStudents = [{ id: 's2', name: 'بيشوي', attendanceCount: 1, attendanceCarry: 0 }];
    listStudentAttendance.mockResolvedValue({ dates: ['2026-12-11'], fromServer: true });
    window.openProfile('s2');
    await flush();
    const list = document.getElementById('prof-attend-dates');
    const btn = document.getElementById('prof-att-toggle');
    expect(list.style.display).toBe('none');
    expect(document.getElementById('prof-att-summary').textContent).toContain('حضر آخر مرة (الأسبوع اللي فات)');
    window.toggleProfAttendDates(); // what the arrow's onclick calls (jsdom does not run inline handlers against the test globals)
    expect(list.style.display).toBe('flex');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(list.textContent).toContain('ديسمبر');
    window.toggleProfAttendDates(); // what the arrow's onclick calls (jsdom does not run inline handlers against the test globals)
    expect(list.style.display).toBe('none');
    expect(saveStudentAttendanceTotal).not.toHaveBeenCalled(); // the stored count was already right
  });

  it('does not write anything when the days came from the device cache only', async () => {
    state.allStudents = [{ id: 's3', name: 'كيرلس', attendanceCount: -1 }];
    listStudentAttendance.mockResolvedValue({ dates: [], fromServer: false });
    window.openProfile('s3');
    await flush();
    expect(document.getElementById('prof-count').textContent).toBe('0');
    expect(document.getElementById('prof-att-summary').textContent).toContain('لم يحضر بعد');
    expect(saveStudentAttendanceTotal).not.toHaveBeenCalled();
  });

  it('counts the attendance a year promotion kept without its days', async () => {
    state.allStudents = [{ id: 's4', name: 'أبانوب', attendanceCount: 9, attendanceCarry: 7 }];
    listStudentAttendance.mockResolvedValue({ dates: ['2026-12-12', '2026-12-05'], fromServer: true });
    window.openProfile('s4');
    await flush();
    expect(document.getElementById('prof-count').textContent).toBe('9');
    expect(document.getElementById('prof-att-summary').textContent).toContain('حضر الأسبوع ده');
    expect(document.getElementById('prof-attend-dates').textContent).toContain('حضر 7 مرة قبل آخر ترقية');
  });
});
