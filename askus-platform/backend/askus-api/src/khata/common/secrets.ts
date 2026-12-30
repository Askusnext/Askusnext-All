import { ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import { isLive } from './settings';

type Purpose = 'payment-keys' | 'shop-backup';
/** One key for each purpose, all made from KHATA_DATA_KEY, so what is made for one can never be used for another. */
function keyFor(purpose: Purpose) {
  // The rest of Askus runs without this key, so only what needs it is refused.
  const own = process.env.KHATA_DATA_KEY?.trim() ?? '', root = isLive() ? own.length >= 32 && own : own || process.env.OTP_SECRET?.trim();
  if (!root) throw new ServiceUnavailableException('This is not set up on the server yet');
  return Buffer.from(hkdfSync('sha256', root, 'khata', purpose, 32));
}

/** Encrypts so that nobody without KHATA_DATA_KEY can read or change it. `tied` must be the same again to open it. */
export function lock(data: Buffer, purpose: Purpose, tied: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyFor(purpose), iv);
  c.setAAD(Buffer.from(tied));
  const body = [c.update(data), c.final()];
  return Buffer.concat([iv, c.getAuthTag(), ...body]);
}
/** null when it was not made here, was changed, or is tied to something else. */
export function unlock(locked: Buffer, purpose: Purpose, tied: string) {
  try {
    const d = createDecipheriv('aes-256-gcm', keyFor(purpose), locked.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(tied));
    d.setAuthTag(locked.subarray(12, 28));
    return Buffer.concat([d.update(locked.subarray(28)), d.final()]);
  } catch { return null; }
}

/** The same for a short text kept in one shop's row. Copied to another shop's row, it cannot be opened. */
export const seal = (text: string, shopId: string) => lock(Buffer.from(text), 'payment-keys', shopId).toString('base64');
export function unseal(sealed: string, shopId: string) {
  const text = unlock(Buffer.from(sealed, 'base64'), 'payment-keys', shopId);
  if (!text) throw new ServiceUnavailableException('The saved keys can no longer be read. Enter them again.');
  return text.toString();
}
