import { hashSecret, secretMatches, SECRET_ITERATIONS } from '@/core/secret-hash';

describe('secret-hash (the kids\' passwords, stored only hashed)', () => {
  it('stores a 64-character hash and a 32-character salt, never the password itself', async () => {
    const h = await hashSecret('Abc123');
    expect(h.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(h.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(h).toMatchObject({ algo: 'pbkdf2-sha256', iterations: SECRET_ITERATIONS });
    expect(JSON.stringify(h)).not.toContain('Abc123');
  });

  it('the same password gets a different salt and hash every time', async () => {
    const [a, b] = await Promise.all([hashSecret('Abc123'), hashSecret('Abc123')]);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });

  it('checks a typed password: the right one matches, anything else does not', async () => {
    const h = await hashSecret('Abc123');
    await expect(secretMatches('Abc123', h)).resolves.toBe(true);
    await expect(secretMatches('abc123', h)).resolves.toBe(false);
    await expect(secretMatches('', h)).resolves.toBe(false);
  });

  it('an old record with no hash never matches', async () => {
    await expect(secretMatches('Abc123', { password: 'Abc123' } as never)).resolves.toBe(false);
  });
});
