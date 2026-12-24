import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { renderWithQuery } from '@/test/render';

const { registerServant, startRegistration, signOutUser, fetchRoster, device, changeRegGender } = vi.hoisted(() => ({
  registerServant: vi.fn(), startRegistration: vi.fn(), signOutUser: vi.fn(), fetchRoster: vi.fn(), device: { section: 'boys' }, changeRegGender: vi.fn(),
}));
vi.mock('@/core/section', () => ({
  get SECTION() { return device.section; },
  GRADES: ['سنة تالتة ابتدائي', 'سنة رابعة ابتدائي'],
  changeRegGender,
}));
vi.mock('@/api/auth', () => ({ registerServant, startRegistration, signIn: vi.fn(), signOutUser, subscribeAuth: vi.fn() }));
vi.mock('@/api/account', () => ({ loadAccountDecision: vi.fn(), ensureAdminAccount: vi.fn() }));
vi.mock('@/api/roster', () => ({ fetchRoster }));

import { RegisterForm } from '@/react/screens/auth/register';

const roster = [
  { name: 'يوسف', grade: 'سنة رابعة ابتدائي' },
  { name: 'أبانوب', grade: 'سنة رابعة ابتدائي' },
  { name: 'مينا', grade: 'سنة تالتة ابتدائي' },
];
const fb = (code: string) => Object.assign(new Error(code), { code });

function setup(section: 'boys' | 'girls' = 'boys') {
  device.section = section;
  renderWithQuery(<RegisterForm />);
  return { user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;
const grade = () => screen.findByLabelText(/السنة الدراسية اللي هتخدم فيها/);
const nameSelect = () => screen.findByLabelText(/الاسم الكامل/);
const next = (user: User) => user.click(screen.getByRole('button', { name: /التالي/ }));
const send = (user: User) => user.click(screen.getByRole('button', { name: /طلب تسجيل/ }));

/** step 1 done: the login is made, step 2 is on screen */
async function toStep2(user: User) {
  await user.type(await screen.findByLabelText('البريد الإلكتروني *'), ' y@x.com ');
  await user.type(screen.getByLabelText('كلمة المرور *'), 'secret1');
  await next(user);
  await grade();
}

async function fillStep2(user: User) {
  await user.selectOptions(await grade(), 'سنة رابعة ابتدائي');
  const name = await nameSelect();
  await waitFor(() => expect(name).toBeEnabled());
  await user.selectOptions(name, 'يوسف');
  await user.type(screen.getByLabelText('رقم التليفون 1'), '01000000000');
}

beforeEach(() => {
  changeRegGender.mockReset();
  registerServant.mockReset();
  startRegistration.mockReset();
  startRegistration.mockResolvedValue(undefined);
  signOutUser.mockReset();
  signOutUser.mockResolvedValue(undefined);
  fetchRoster.mockReset();
  fetchRoster.mockResolvedValue(roster);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('RegisterForm, step 1: the login', () => {
  it('asks only the gender, the email and the password, and reads no servants list yet', async () => {
    setup();
    expect(await screen.findByLabelText('النوع *')).toBeInTheDocument();
    expect(screen.getByLabelText('البريد الإلكتروني *')).toBeInTheDocument();
    expect(screen.getByLabelText('كلمة المرور *')).toBeInTheDocument();
    expect(screen.queryByLabelText(/السنة الدراسية اللي هتخدم فيها/)).not.toBeInTheDocument();
    expect(fetchRoster).not.toHaveBeenCalled();
  });

  it('shows both missing fields at once and makes no login', async () => {
    const { user } = setup();
    await screen.findByLabelText('البريد الإلكتروني *');
    await next(user);
    expect(await screen.findByText('اكتب الإيميل')).toBeInTheDocument();
    expect(screen.getByText('كلمة المرور 6 أحرف على الأقل')).toBeInTheDocument();
    expect(startRegistration).not.toHaveBeenCalled();
  });

  it('rejects an email that is not an email', async () => {
    const { user } = setup();
    await user.type(await screen.findByLabelText('البريد الإلكتروني *'), 'not-an-email');
    await next(user);
    expect(await screen.findByText('الإيميل مش صحيح')).toBeInTheDocument();
  });

  it('makes the login with the trimmed email, then shows step 2', async () => {
    const { user } = setup();
    await toStep2(user);
    expect(startRegistration).toHaveBeenCalledWith({ email: 'y@x.com', password: 'secret1' });
    expect(screen.queryByLabelText('كلمة المرور *')).not.toBeInTheDocument();
  });

  it('says so when the email is already registered, keeps what was typed, and stays on step 1', async () => {
    startRegistration.mockRejectedValue(fb('auth/email-already-in-use'));
    const { user } = setup();
    await user.type(await screen.findByLabelText('البريد الإلكتروني *'), 'y@x.com');
    await user.type(screen.getByLabelText('كلمة المرور *'), 'secret1');
    await next(user);
    const alert = await screen.findByRole('alert', { name: '' });
    expect(alert).toHaveTextContent('الإيميل ده مسجل بالفعل');
    expect(screen.getByLabelText('البريد الإلكتروني *')).toHaveValue('y@x.com');
    await user.click(within(alert).getByRole('button', { name: 'إغلاق' }));
    expect(screen.queryByText('الإيميل ده مسجل بالفعل')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/السنة الدراسية اللي هتخدم فيها/)).not.toBeInTheDocument();
  });

  it('shows a loader on the button while the login is made', async () => {
    let finish: () => void = () => undefined;
    startRegistration.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { user } = setup();
    await user.type(await screen.findByLabelText('البريد الإلكتروني *'), 'y@x.com');
    await user.type(screen.getByLabelText('كلمة المرور *'), 'secret1');
    await next(user);
    const busy = await screen.findByRole('button', { name: 'جاري التحميل…' });
    expect(busy).toBeDisabled();
    finish();
    expect(await grade()).toBeInTheDocument();
  });

  it('changing the gender hands over to the old code (it switches the section and reloads)', async () => {
    const { user } = setup();
    const gender = await screen.findByLabelText('النوع *');
    expect(gender).toHaveValue('male');
    await user.selectOptions(gender, 'female');
    expect(changeRegGender).toHaveBeenCalledWith('female');
  });

  it('starts on the girls option in the girls section', async () => {
    setup('girls');
    expect(await screen.findByLabelText('النوع *')).toHaveValue('female');
  });

  it('the password has an eye', async () => {
    const { user } = setup();
    const pass = await screen.findByLabelText('كلمة المرور *');
    await user.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }));
    expect(pass).toHaveAttribute('type', 'text');
  });
});

describe('RegisterForm, step 2: the servants list (loader, error, empty, data)', () => {
  it('shows a visible loader while the names load, then the name list', async () => {
    let finish: (v: typeof roster) => void = () => undefined;
    fetchRoster.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { user } = setup();
    await toStep2(user);
    expect(await screen.findByRole('status', { name: 'جاري تحميل الأسماء…' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/الاسم الكامل/)).not.toBeInTheDocument();
    finish(roster);
    expect(await nameSelect()).toBeInTheDocument();
  });

  it('asks for this section\'s servants', async () => {
    const { user } = setup('girls');
    await toStep2(user);
    await nameSelect();
    expect(fetchRoster).toHaveBeenCalledWith('girls');
  });

  it('the name list needs a class first, then lists only that class\'s servants, sorted in Arabic', async () => {
    const { user } = setup();
    await toStep2(user);
    const name = await nameSelect();
    expect(name).toBeDisabled();
    await user.selectOptions(await grade(), 'سنة رابعة ابتدائي');
    await waitFor(() => expect(name).toBeEnabled());
    expect(within(name).getAllByRole('option').map((o) => o.textContent)).toEqual(['اختر اسمك من القائمة', 'أبانوب', 'يوسف']);
  });

  it('changing the class forgets the name that was picked', async () => {
    const { user } = setup();
    await toStep2(user);
    await user.selectOptions(await grade(), 'سنة رابعة ابتدائي');
    await user.selectOptions(await nameSelect(), 'يوسف');
    await user.selectOptions(await grade(), 'سنة تالتة ابتدائي');
    expect(await nameSelect()).toHaveValue('');
  });

  it('a failed load shows a visible error with a retry button that loads the names', async () => {
    fetchRoster.mockRejectedValueOnce(fb('unavailable'));
    const { user } = setup();
    await toStep2(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('مقدرناش نحمّل أسماء الخدام');
    await user.click(within(alert).getByRole('button', { name: 'حاول تاني' }));
    expect(await nameSelect()).toBeInTheDocument();
    expect(fetchRoster).toHaveBeenCalledTimes(2);
  });

  it('says so when a class has no servants listed', async () => {
    fetchRoster.mockResolvedValue([]);
    const { user } = setup();
    await toStep2(user);
    await user.selectOptions(await grade(), 'سنة تالتة ابتدائي');
    expect(await screen.findByText('لا يوجد خدام مسجلين في السنة دي — كلم الأدمن')).toBeInTheDocument();
  });
});

describe('RegisterForm, step 2: validation and sending', () => {
  it('shows every missing field at once and sends nothing', async () => {
    const { user } = setup();
    await toStep2(user);
    await nameSelect();
    await send(user);
    for (const text of ['اختار السنة الدراسية اللي هتخدم فيها', 'اختار اسمك من القايمة', 'اكتب رقم التليفون']) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(registerServant).not.toHaveBeenCalled();
  });

  it('sends the cleaned-up data for this section, then shows the confirmation back on step 1', async () => {
    registerServant.mockResolvedValue(undefined);
    const { user } = setup();
    await toStep2(user);
    await fillStep2(user);
    await user.click(screen.getByRole('button', { name: /إضافة رقم تليفون تاني/ }));
    await user.type(screen.getByLabelText('رقم التليفون 2'), '  ');
    await user.selectOptions(screen.getByLabelText('الجامعة'), 'جامعة القاهرة');
    await user.type(screen.getByLabelText('الكلية'), ' هندسة ');
    await send(user);
    await waitFor(() => expect(registerServant).toHaveBeenCalledTimes(1));
    expect(registerServant.mock.calls[0]).toEqual([{
      grade: 'سنة رابعة ابتدائي', name: 'يوسف', phones: ['01000000000'], address: '', dob: '',
      graduated: false, college: 'هندسة', university: 'جامعة القاهرة',
    }, 'boys']);
    expect(await screen.findByText(/تم إرسال طلبك للأدمن/)).toBeInTheDocument();
    expect(screen.getByLabelText('البريد الإلكتروني *')).toHaveValue('');
  });

  it('shows a loader on the button while it is sent', async () => {
    let finish: () => void = () => undefined;
    registerServant.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { user } = setup();
    await toStep2(user);
    await fillStep2(user);
    await send(user);
    const busy = await screen.findByRole('button', { name: 'جاري الإرسال…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    finish();
    expect(await screen.findByText(/تم إرسال طلبك للأدمن/)).toBeInTheDocument();
  });

  it('a graduate sends no college or university, and the fields are hidden', async () => {
    registerServant.mockResolvedValue(undefined);
    const { user } = setup();
    await toStep2(user);
    await fillStep2(user);
    await user.type(screen.getByLabelText('الكلية'), 'هندسة');
    await user.selectOptions(screen.getByLabelText('الحالة الدراسية *'), 'graduated');
    expect(screen.queryByLabelText('الكلية')).not.toBeInTheDocument();
    await send(user);
    await waitFor(() => expect(registerServant).toHaveBeenCalled());
    expect(registerServant.mock.calls[0]![0]).toMatchObject({ graduated: true, college: '', university: '' });
  });

  it('a failure gets a message and stays on step 2 (what was picked is kept)', async () => {
    registerServant.mockRejectedValue(new Error('boom'));
    const { user } = setup();
    await toStep2(user);
    await fillStep2(user);
    await send(user);
    expect(await screen.findByText('حدث خطأ، حاول تاني')).toBeInTheDocument();
    expect(await nameSelect()).toHaveValue('يوسف');
  });

  it('"رجوع" signs the new login out and goes back to step 1', async () => {
    const { user } = setup();
    await toStep2(user);
    await user.click(screen.getByRole('button', { name: /رجوع/ }));
    await waitFor(() => expect(signOutUser).toHaveBeenCalledTimes(1));
    expect(await screen.findByLabelText('كلمة المرور *')).toBeInTheDocument();
    expect(screen.queryByLabelText(/السنة الدراسية اللي هتخدم فيها/)).not.toBeInTheDocument();
  });

  it('a second phone number can be added and removed again', async () => {
    const { user } = setup();
    await toStep2(user);
    expect(screen.queryByRole('button', { name: /شيل رقم/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /إضافة رقم تليفون تاني/ }));
    await user.click(screen.getByRole('button', { name: 'شيل رقم 2' }));
    expect(screen.queryByLabelText('رقم التليفون 2')).not.toBeInTheDocument();
  });
});

describe('RegisterForm, step 2: no class (an admin, or someone who manages servants)', () => {
  beforeEach(() => fetchRoster.mockResolvedValue([...roster, { name: 'مسؤول الخدام', grade: '' }]));

  it('offers a "no class" choice that lists only the people who have no class', async () => {
    const { user } = setup();
    await toStep2(user);
    await user.selectOptions(await grade(), 'none');
    const name = await nameSelect();
    await waitFor(() => expect(name).toBeEnabled());
    expect(within(name).getByRole('option', { name: 'مسؤول الخدام' })).toBeInTheDocument();
    expect(within(name).queryByRole('option', { name: 'يوسف' })).not.toBeInTheDocument();
  });

  it('registers with an empty class', async () => {
    registerServant.mockResolvedValue(undefined);
    const { user } = setup();
    await toStep2(user);
    await user.selectOptions(await grade(), 'none');
    const name = await nameSelect();
    await waitFor(() => expect(name).toBeEnabled());
    await user.selectOptions(name, 'مسؤول الخدام');
    await user.type(screen.getByLabelText('رقم التليفون 1'), '01000000000');
    await send(user);
    await waitFor(() => expect(registerServant).toHaveBeenCalled());
    expect(registerServant.mock.calls[0]![0]).toMatchObject({ grade: '', name: 'مسؤول الخدام' });
  });
});
