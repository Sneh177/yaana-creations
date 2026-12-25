// SEC-02: passwords hashed with Node's built-in scrypt; random salt; parameters stored with the hash.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw, salt, len, opts, (e, k) => (e ? rej(e) : res(k))));

const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64;
const MAXMEM = 128 * N * R * 2; // scrypt needs ~128·N·r bytes; Node's default limit is too low for N = 2^15

/** Format: scrypt$N$r$p$saltB64$hashB64 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt' || !n || !r || !p || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const opts = { N: +n, r: +r, p: +p, maxmem: 128 * +n * +r * 2 };
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, opts);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// A hash of a random value, compared against when the username does not exist, so the response time does not
// reveal whether an account exists.
let dummy: Promise<string> | undefined;
export function dummyHash(): Promise<string> { return (dummy ??= hashPassword(randomBytes(12).toString('hex'))); }

const COMMON = new Set(['password', 'password1', '12345678', '123456789', '1234567890', 'qwerty123', 'iloveyou', 'admin123', 'welcome1', 'abc12345', '11111111', '00000000', 'india123', 'yaana123']);

/** SEC-02 policy: at least 8 characters and not a well-known password. Returns an error message or null. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (pw.length > 200) return 'Use at most 200 characters.';
  if (COMMON.has(pw.toLowerCase())) return 'This password is too common. Choose another.';
  return null;
}
