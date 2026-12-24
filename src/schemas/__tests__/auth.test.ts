import { emptyLogin, emptyRegister, emptyRegisterLogin, loginSchema, registerLoginSchema, registerSchema } from '@/schemas/auth';

const messages = (r: { error?: { issues: { message: string }[] } }) => (r.error?.issues ?? []).map((i) => i.message);

describe('loginSchema', () => {
  it('needs both fields, each with its own message', () => {
    expect(messages(loginSchema.safeParse(emptyLogin))).toEqual(['اكتب الإيميل', 'اكتب كلمة المرور']);
  });
  it('trims the email but never touches the password', () => {
    expect(loginSchema.parse({ email: ' a@x.com ', password: ' p ' })).toEqual({ email: 'a@x.com', password: ' p ' });
  });
});

describe('registerLoginSchema (step 1)', () => {
  const valid = { email: 'y@x.com', password: 'secret1' };
  it('an empty step 1 fails on the email and the password', () => {
    expect(messages(registerLoginSchema.safeParse(emptyRegisterLogin))).toEqual(['اكتب الإيميل', 'كلمة المرور 6 أحرف على الأقل']);
  });
  it('a password of 5 characters is too short, 6 is enough', () => {
    expect(messages(registerLoginSchema.safeParse({ ...valid, password: '12345' }))).toEqual(['كلمة المرور 6 أحرف على الأقل']);
    expect(registerLoginSchema.safeParse({ ...valid, password: '123456' }).success).toBe(true);
  });
  it('rejects a bad email', () => {
    expect(messages(registerLoginSchema.safeParse({ ...valid, email: 'nope' }))).toEqual(['الإيميل مش صحيح']);
  });
});

describe('registerSchema (step 2)', () => {
  const valid = { ...emptyRegister, grade: 'سنة رابعة ابتدائي', name: 'يوسف', phones: [{ value: '010' }] };

  it('an empty step 2 fails on every required field', () => {
    expect(messages(registerSchema.safeParse(emptyRegister))).toEqual([
      'اختار السنة الدراسية اللي هتخدم فيها', 'اختار اسمك من القايمة', 'اكتب رقم التليفون',
    ]);
  });
  it('accepts a complete form', () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });
  it('blank phone rows are not a phone number', () => {
    expect(messages(registerSchema.safeParse({ ...valid, phones: [{ value: '  ' }] }))).toEqual(['اكتب رقم التليفون']);
  });
  it('study status must be student or graduated', () => {
    expect(registerSchema.safeParse({ ...valid, status: 'other' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, status: 'graduated' }).success).toBe(true);
  });
});
