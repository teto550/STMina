// The kids' passwords (from the ID / password sheet) are stored only hashed (2026-12-24): PBKDF2-SHA256 with a random 16-byte salt per kid.
// Nobody can read a password back, an admin included; the admin can only CHECK one ("is this the kid's password?").
// tools/firestore/hash-student-passwords.cjs does the same with Node's crypto, so both make the same hash.

export const SECRET_ALGO = 'pbkdf2-sha256';
export const SECRET_ITERATIONS = 100_000;

export interface HashedSecret { hash: string; salt: string; algo: typeof SECRET_ALGO; iterations: number }

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string): Uint8Array => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return hex(new Uint8Array(bits));
}

/** The stored form of a new password: its hash and its own random salt. */
export async function hashSecret(password: string): Promise<HashedSecret> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: await derive(password, salt, SECRET_ITERATIONS), salt: hex(salt), algo: SECRET_ALGO, iterations: SECRET_ITERATIONS };
}

/** Is `password` the one this stored hash was made from? */
export async function secretMatches(password: string, stored: { hash?: unknown; salt?: unknown; iterations?: unknown }): Promise<boolean> {
  if (typeof stored.hash !== 'string' || typeof stored.salt !== 'string') {
    return false;
  }
  const iterations = typeof stored.iterations === 'number' ? stored.iterations : SECRET_ITERATIONS;
  return (await derive(password, fromHex(stored.salt), iterations)) === stored.hash;
}
