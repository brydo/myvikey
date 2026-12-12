import { TOTP } from 'otpauth';

const PERIOD = 30;
const WINDOW_SECONDS = 300;
const MAX_ATTEMPTS = 5;

export async function verifyAdminMfa(env, code) {
  if (!env.ADMIN_MFA_SECRET || !env.ADMIN_MFA_DB) {
    throw new Error('Admin two-factor authentication is not configured');
  }
  const now = Math.floor(Date.now() / 1000);
  const attempt = await env.ADMIN_MFA_DB.prepare(`
    UPDATE admin_mfa_state
    SET attempts = CASE WHEN ? - window_start >= ? THEN 1 ELSE attempts + 1 END,
        window_start = CASE WHEN ? - window_start >= ? THEN ? ELSE window_start END
    WHERE id = 1
    RETURNING attempts
  `).bind(now, WINDOW_SECONDS, now, WINDOW_SECONDS, now).first();
  if (!attempt) throw new Error('Admin two-factor state is missing');
  if (attempt.attempts > MAX_ATTEMPTS) return 'limited';
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return 'invalid';

  const totp = new TOTP({ secret: env.ADMIN_MFA_SECRET, algorithm: 'SHA1', digits: 6, period: PERIOD });
  if (totp.secret.bytes.length < 20) throw new Error('Admin two-factor secret is too short');
  const delta = totp.validate({ token: code, timestamp: now * 1000, window: 1 });
  if (delta === null) return 'invalid';

  const step = Math.floor(now / PERIOD) + delta;
  const used = await env.ADMIN_MFA_DB.prepare(
    'UPDATE admin_mfa_state SET last_step = ? WHERE id = 1 AND last_step < ? RETURNING id'
  ).bind(step, step).first();
  return used ? 'verified' : 'invalid';
}
