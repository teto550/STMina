vi.mock('@/core/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn() }));
import { getDoc, getDocs } from 'firebase/firestore';
import { approvalPatch, findApprovalPatch, pickPerson, type LinkUser } from '@/core/access-link';

const people = [
  { id: 'p1', name: 'مينا باسم', email: 'mina@x.com', section: 'boys', roleIds: ['b3'] },
  { id: 'p2', name: 'ماريا', section: 'girls' },
  { id: 'p3', name: 'ماريا', section: 'boys' },
];

describe('pickPerson', () => {
  it('ignores a person link written on the request itself', () => expect(pickPerson({ deaconId: 'p1', name: 'x' } as LinkUser, people)).toBeNull());
  it('matches the email (case-insensitive)', () => expect(pickPerson({ email: 'MINA@x.com' }, people)?.id).toBe('p1'));
  it('matches the name within the same section, only when unique', () => {
    expect(pickPerson({ name: ' ماريا ', section: 'girls' }, people)?.id).toBe('p2');
    expect(pickPerson({ name: 'ماريا' }, people)?.id).toBe('p3');
  });
  it('finds nobody rather than guessing', () => {
    expect(pickPerson({ name: 'غير موجود' }, people)).toBeNull();
    expect(pickPerson({ name: 'ماريا', section: 'girls' }, [...people, { id: 'p4', name: 'ماريا', section: 'girls' }])).toBeNull();
  });
});

describe('approvalPatch', () => {
  it('nothing without a person', () => expect(approvalPatch(null, [])).toEqual({}));
  it('only the link when the person has no roles yet', () => expect(approvalPatch(people[0]!, [])).toEqual({ deaconId: 'p1' }));
  it('link + access snapshot from the roles', () => {
    expect(approvalPatch(people[0]!, [{ admin: false, cells: ['male:3'], servants: [] }])).toEqual({ deaconId: 'p1', access: { admin: false, cells: ['male:3'], sections: ['boys'], servants: [] } });
  });
  it('an admin role also makes the account an admin (what the security rules read)', () => {
    expect(approvalPatch(people[0]!, [{ admin: true, cells: [], servants: [] }])).toMatchObject({ role: 'admin', access: { admin: true } });
  });
});

describe('findApprovalPatch: who may become an admin', () => {
  const snap = (id: string, data: Record<string, unknown>) => ({ id, exists: () => true, data: () => data });
  const boss = snap('boss', { name: 'الأدمن', section: 'boys', roleIds: ['r-admin'] });
  beforeEach(() => { vi.mocked(getDocs).mockReset(); vi.mocked(getDoc).mockReset(); });

  it('picking the name of an admin links the account but does not make it an admin', async () => {
    vi.mocked(getDocs).mockResolvedValueOnce({ docs: [] } as never).mockResolvedValueOnce({ docs: [] } as never).mockResolvedValueOnce({ docs: [boss] } as never);
    vi.mocked(getDoc).mockResolvedValueOnce(snap('r-admin', { admin: true, cells: [] }) as never);
    expect(await findApprovalPatch({ email: 'someone@x.com', name: 'الأدمن' })).toEqual({ deaconId: 'boss' });
  });

  it('the email an admin recorded for the person does', async () => {
    vi.mocked(getDocs).mockResolvedValueOnce({ docs: [{ id: 'boss' }] } as never).mockResolvedValueOnce({ docs: [] } as never).mockResolvedValueOnce({ docs: [] } as never);
    vi.mocked(getDoc).mockResolvedValueOnce(boss as never).mockResolvedValueOnce(snap('r-admin', { admin: true, cells: [] }) as never);
    expect(await findApprovalPatch({ email: 'Boss@x.com', name: 'الأدمن' })).toMatchObject({ deaconId: 'boss', role: 'admin' });
  });
});
