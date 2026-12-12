import { legacyGradeOf, planAddPerson, filterPeople, filterRoles, planAddAdmin, planRename, sortRoles, planMembership, planRoleDelete, planRoleSave } from '@/react/screens/admin-roles/logic';
import type { AdminData } from '@/react/screens/admin-roles/types';

const data = (): AdminData => ({
  roles: [
    { id: 'b3', name: 'تالتة أولاد', admin: false, cells: ['male:3'], servants: [] },
    { id: 'adm', name: 'أدمن', admin: true, cells: [], servants: [] },
  ],
  people: [
    { id: 'p1', name: 'مينا', gender: 'male', roleIds: ['b3'] },
    { id: 'p2', name: 'ماريا', gender: 'female', roleIds: [] },
    { id: 'p3', name: 'بيتر', gender: 'male', roleIds: [] },
  ],
  accounts: [
    { uid: 'u1', name: 'مينا', email: 'a@x', role: 'deacon', deaconId: 'p1' },
    { uid: 'u3', name: 'بيتر', email: 'c@x', role: 'deacon', deaconId: 'p3' },
  ],
});

describe('filterPeople', () => {
  it('filters by name, gender and role', () => {
    const d = data();
    expect(filterPeople(d.people, { query: 'ماري', gender: 'all', roleId: 'all' }).map((p) => p.id)).toEqual(['p2']);
    expect(filterPeople(d.people, { query: '', gender: 'male', roleId: 'none' }).map((p) => p.id)).toEqual(['p3']);
    expect(filterPeople(d.people, { query: '', gender: 'all', roleId: 'b3' }).map((p) => p.id)).toEqual(['p1']);
  });
});

describe('planMembership', () => {
  it('adds people and refreshes their account snapshot in the same plan', () => {
    const plan = planMembership('add', 'b3', ['p3'], data());
    expect(plan.errors).toEqual([]);
    expect(plan.ops).toContainEqual({ col: 'deacons', id: 'p3', data: { roleIds: ['b3'] }, merge: true });
    const acc = plan.ops.find((o) => o.col === 'users' && o.id === 'u3');
    expect(acc && 'data' in acc && (acc.data.access as { cells: string[] }).cells).toEqual(['male:3']);
  });
  it('refuses a person whose gender does not fit the role', () => {
    const plan = planMembership('add', 'b3', ['p2'], data());
    expect(plan.ops).toEqual([]);
    expect(plan.errors[0]).toContain('ماريا');
  });
  it('makes the account admin when the admin role is added, and back to deacon only when it is removed', () => {
    const added = planMembership('add', 'adm', ['p3'], data());
    const acc = added.ops.find((o) => o.col === 'users');
    expect(acc && 'data' in acc && acc.data.role).toBe('admin');
    const d = data();
    d.people[2]!.roleIds = ['adm'];
    d.accounts[1]!.role = 'admin';
    const removed = planMembership('remove', 'adm', ['p3'], d);
    const acc2 = removed.ops.find((o) => o.col === 'users');
    expect(acc2 && 'data' in acc2 && acc2.data.role).toBe('deacon');
  });
  it('never demotes when the person was not touched by an admin role', () => {
    const removed = planMembership('remove', 'b3', ['p1'], data());
    const acc = removed.ops.find((o) => o.col === 'users');
    expect(acc && 'data' in acc && 'role' in acc.data).toBe(false);
  });
});

describe('planRoleSave', () => {
  it('needs a name and at least one class (unless admin)', () => {
    expect(planRoleSave({ id: 'n', name: ' ', admin: false, cells: [], servants: [] }, [], data()).errors).toHaveLength(2);
    expect(planRoleSave({ id: 'n', name: 'أدمن 2', admin: true, cells: [], servants: [] }, [], data()).errors).toEqual([]);
  });
  it('refreshes the accounts of every member when the classes change, in one plan', () => {
    const plan = planRoleSave({ id: 'b3', name: 'تالتة ورابعة', admin: false, cells: ['male:3', 'male:4'], servants: [] }, ['p1'], data());
    expect(plan.errors).toEqual([]);
    expect(plan.affectedPeople).toBe(1);
    const acc = plan.ops.find((o) => o.col === 'users' && o.id === 'u1');
    expect(acc && 'data' in acc && (acc.data.access as { cells: string[] }).cells).toEqual(['male:3', 'male:4']);
  });
  it('blocks a member whose gender does not fit', () => {
    expect(planRoleSave({ id: 'b3', name: 'x', admin: false, cells: ['male:3'], servants: [] }, ['p1', 'p2'], data()).errors[0]).toContain('ماريا');
  });
  it('a removed member loses the role and gets a refreshed snapshot', () => {
    const plan = planRoleSave({ id: 'b3', name: 'تالتة أولاد', admin: false, cells: ['male:3'], servants: [] }, [], data());
    expect(plan.ops).toContainEqual({ col: 'deacons', id: 'p1', data: { roleIds: [] }, merge: true });
  });
});

describe('planRoleDelete', () => {
  it('blocks deleting a role that has members', () => {
    const r = planRoleDelete('b3', data());
    expect(r.ops).toEqual([]);
    expect(r.error).toContain('1');
  });
  it('deletes an empty role', () => expect(planRoleDelete('adm', data()).ops).toEqual([{ col: 'roles', id: 'adm', delete: true }]));
});

describe('planAddAdmin', () => {
  it('creates the admin role when there is none, the person, and links an existing account with that email', () => {
    const d = data();
    d.roles = d.roles.filter((r) => !r.admin);
    d.accounts.push({ uid: 'u9', name: 'x', email: 'New@X.com', role: 'deacon' });
    const plan = planAddAdmin({ id: 'p9', name: ' سارة  ', gender: 'female', email: 'new@x.com' }, d);
    expect(plan.errors).toEqual([]);
    expect(plan.ops[0]).toMatchObject({ col: 'roles', id: 'admin', data: { admin: true } });
    expect(plan.ops).toContainEqual({ col: 'deacons', id: 'p9', data: { name: 'سارة', gender: 'female', section: 'girls', roleIds: ['admin'] }, merge: false });
    // the email is kept apart (deacons is public for the registration form)
    expect(plan.ops).toContainEqual({ col: 'deacon_emails', id: 'p9', data: { email: 'new@x.com' }, merge: false });
    expect(plan.ops.find((o) => o.col === 'users')).toMatchObject({ id: 'u9', data: { deaconId: 'p9', role: 'admin' } });
  });
  it('reuses the existing admin role and refuses a duplicate name', () => {
    const plan = planAddAdmin({ id: 'p9', name: 'مينا', gender: 'male', email: 'a@b.c' }, data());
    expect(plan.errors[0]).toContain('بنفس الاسم');
    expect(plan.ops.some((o) => o.col === 'roles')).toBe(false);
  });
});

describe('roles list', () => {
  const roles = [
    { id: '1', name: 'ثالثة أولاد', admin: false, cells: [], servants: [] },
    { id: '2', name: 'أدمن', admin: true, cells: [], servants: [] },
    { id: '3', name: 'رابعة  أولاد', admin: false, cells: [], servants: [] },
  ] as AdminData['roles'];
  it('sorts alphabetically (Arabic)', () => expect(sortRoles(roles).map((r) => r.name)).toEqual(['أدمن', 'ثالثة أولاد', 'رابعة  أولاد']));
  it('searches by name and ignores extra spaces', () => {
    expect(filterRoles(roles, 'رابعة أولاد').map((r) => r.id)).toEqual(['3']);
    expect(filterRoles(roles, '  أولاد ').map((r) => r.id)).toEqual(['1', '3']);
    expect(filterRoles(roles, '')).toHaveLength(3);
  });
});

describe('planRename', () => {
  const links = { students: ['s1', 's2'], attendance: ['a1'], parts: ['pd1'] };
  it('renames the person, their login, kids and attendance in one batch, and the parts separately', () => {
    const plan = planRename(data().people[0]!, '  مينا   عادل ', data(), links);
    expect(plan.errors).toEqual([]);
    expect(plan.main).toContainEqual({ col: 'deacons', id: 'p1', data: { name: 'مينا عادل' }, merge: true });
    expect(plan.main).toContainEqual({ col: 'users', id: 'u1', data: { name: 'مينا عادل' }, merge: true });
    expect(plan.main.filter((o) => o.col === 'students')).toHaveLength(2);
    expect(plan.main.filter((o) => o.col === 'deaconAttendance')).toHaveLength(1);
    expect(plan.parts).toEqual([{ col: 'parts_distribution', id: 'pd1', data: { deaconName: 'مينا عادل' }, merge: true }]);
    expect(plan.counts).toEqual({ students: 2, attendance: 1, parts: 1, accounts: 1 });
  });
  it('refuses an empty name, the same name, and a name another servant has', () => {
    const p = data().people[0]!;
    expect(planRename(p, '   ', data(), links).errors).toHaveLength(1);
    expect(planRename(p, 'مينا', data(), links).errors[0]).toContain('نفس الاسم');
    expect(planRename(p, ' بيتر ', data(), links).errors[0]).toContain('بنفس الاسم');
  });
});

describe('roles that manage servants', () => {
  it('a role may have only servants (no class, not admin)', () => {
    expect(planRoleSave({ id: 'n', name: 'مسؤول خدام', admin: false, cells: [], servants: ['male'] }, [], data()).errors).toEqual([]);
    expect(planRoleSave({ id: 'n', name: 'x', admin: false, cells: [], servants: [] }, [], data()).errors).toHaveLength(1);
  });

  it('saves the servants on the role and on the access snapshot of every member, in one plan', () => {
    const plan = planRoleSave({ id: 'b3', name: 'تالتة أولاد', admin: false, cells: ['male:3'], servants: ['male'] }, ['p1'], data());
    expect(plan.ops[0]).toMatchObject({ col: 'roles', id: 'b3', data: { servants: ['male'] } });
    const account = plan.ops.find((o) => o.col === 'users');
    expect(account).toMatchObject({ data: { access: { servants: ['male'] } } });
  });

  it('changing only the servants counts as a change for the existing members', () => {
    const before = planRoleSave({ id: 'b3', name: 'تالتة أولاد', admin: false, cells: ['male:3'], servants: [] }, ['p1'], data());
    const after = planRoleSave({ id: 'b3', name: 'تالتة أولاد', admin: false, cells: ['male:3'], servants: ['male'] }, ['p1'], data());
    expect(after.affectedPeople).toBeGreaterThanOrEqual(before.affectedPeople);
    expect(after.affectedPeople).toBe(1);
  });
});

describe('planAddPerson (+ شخص جديد, not an admin)', () => {
  const withRoles = (): AdminData => {
    const d = data();
    d.roles.push({ id: 'm', name: 'مسؤول خدام', admin: false, cells: [], servants: ['male'] }, { id: 'g3', name: 'تالتة بنات', admin: false, cells: ['female:3'], servants: [] }, { id: 'b4', name: 'رابعة أولاد', admin: false, cells: ['male:4', 'male:5'], servants: [] });
    return d;
  };
  const person = (over: Partial<Parameters<typeof planAddPerson>[0]> = {}) => ({ id: 'n1', name: 'كيرلس', gender: 'male' as const, email: '', roleIds: [] as string[], ...over });

  it('a general person (no role): just the person, listed in their section, class given later', () => {
    const plan = planAddPerson(person(), withRoles());
    expect(plan.errors).toEqual([]);
    expect(plan.ops).toEqual([{ col: 'deacons', id: 'n1', data: { name: 'كيرلس', gender: 'male', section: 'boys', roleIds: [] }, merge: false }]);
  });

  it('a girl is listed in the girls section', () => {
    expect(planAddPerson(person({ gender: 'female' }), withRoles()).ops[0]).toMatchObject({ data: { section: 'girls' } });
  });

  it('only servants (no class): the roles are kept and no class is written', () => {
    const plan = planAddPerson(person({ roleIds: ['m'] }), withRoles());
    expect(plan.errors).toEqual([]);
    expect(plan.ops[0]).toMatchObject({ data: { roleIds: ['m'], section: 'boys' } });
    expect((plan.ops[0] as { data: Record<string, unknown> }).data.grade).toBeUndefined();
  });

  it('a class role: the old class field the class lists read gets the LOWEST class of the roles', () => {
    const plan = planAddPerson(person({ roleIds: ['b4'] }), withRoles());
    expect(plan.ops[0]).toMatchObject({ data: { roleIds: ['b4'], grade: 'سنة رابعة ابتدائي' } });
    expect(legacyGradeOf(['b4', 'b3'], withRoles().roles)).toBe('سنة تالتة ابتدائي');
    expect(legacyGradeOf([], withRoles().roles)).toBeNull();
    expect(legacyGradeOf(['m'], withRoles().roles)).toBeNull();
  });

  it('an account that already uses the email is linked at once and gets the access of the roles', () => {
    const d = withRoles();
    d.accounts.push({ uid: 'u9', name: 'كيرلس', email: 'Kero@X.com', role: 'deacon' });
    const plan = planAddPerson(person({ email: ' kero@x.com ', roleIds: ['m', 'b4'] }), d);
    expect(plan.ops[0]).toMatchObject({ col: 'deacons' });
    expect(plan.ops[0]).not.toHaveProperty('data.email');
    expect(plan.ops[1]).toEqual({ col: 'deacon_emails', id: 'n1', data: { email: 'kero@x.com' }, merge: false });
    expect(plan.ops[2]).toMatchObject({ col: 'users', id: 'u9', merge: true, data: { deaconId: 'n1', access: { admin: false, cells: ['male:4', 'male:5'], servants: ['male'] } } });
  });

  it('refuses: an empty or duplicate name, an admin role, and a class that does not fit the gender', () => {
    expect(planAddPerson(person({ name: '  ' }), withRoles()).errors).toContain('اكتب الاسم');
    expect(planAddPerson(person({ name: 'مينا' }), withRoles()).errors).toContain('فيه شخص بنفس الاسم في قايمة الخدام');
    expect(planAddPerson(person({ roleIds: ['adm'] }), withRoles()).errors[0]).toContain('+ أدمن');
    expect(planAddPerson(person({ roleIds: ['g3'] }), withRoles()).errors[0]).toContain('تالتة بنات');
  });
});

describe('planAddAdmin lists the new admin in their own section', () => {
  it('a female admin is in the girls section', () => {
    expect(planAddAdmin({ id: 'a1', name: 'ماريا الأدمن', gender: 'female', email: 'a@x.com' }, data()).ops.find((o) => o.col === 'deacons')).toMatchObject({ data: { section: 'girls' } });
  });
});
