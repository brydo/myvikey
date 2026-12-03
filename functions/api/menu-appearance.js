import { validateSession, validateSameOriginMutation } from '../lib/auth.js';

const KEY = 'yourmenu:appearance';
const MAX_BODY = 500000;
const DEFAULTS = {
  background: '#121212', card: '#1e1e1e', hover: '#2a2a2a', panel: '#181818',
  text: '#ffffff', muted: '#b3b3b3', border: '#333333', accent: '#e50914',
  price: '#ffb703', footer: '#121a1c'
};
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function validLogo(logo) {
  if (logo === '') return true;
  if (typeof logo !== 'string' || logo.length > 450000 ||
      !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(logo)) return false;
  try {
    const bytes = atob(logo.slice('data:image/png;base64,'.length));
    if (bytes.length < 24 || bytes.slice(0, 8) !== '\x89PNG\r\n\x1a\n' ||
        bytes.slice(12, 16) !== 'IHDR') return false;
    const dimension = (offset) => (bytes.charCodeAt(offset) * 0x1000000) +
      (bytes.charCodeAt(offset + 1) << 16) + (bytes.charCodeAt(offset + 2) << 8) + bytes.charCodeAt(offset + 3);
    return dimension(16) > 0 && dimension(16) <= 500 && dimension(20) > 0 && dimension(20) <= 500;
  } catch {
    return false;
  }
}

export async function onRequestGet({ env }) {
  if (!env.CARD_PASSWORDS) return json({ success: false, error: 'Menu appearance storage is unavailable.' }, 503);
  const raw = await env.CARD_PASSWORDS.get(KEY);
  const appearance = raw ? JSON.parse(raw) : { colours: DEFAULTS, logo: '' };
  return json({ success: true, appearance });
}

export async function onRequestPost({ request, env }) {
  if (!validateSameOriginMutation(request)) return json({ success: false, error: 'Cross-origin request rejected.' }, 403);
  const session = await validateSession(env, request.headers.get('x-admin-session'));
  if (!session || session.userId !== '__admin__') return json({ success: false, error: 'Please sign in again.' }, 401);
  if (!env.CARD_PASSWORDS) return json({ success: false, error: 'Menu appearance storage is unavailable.' }, 503);
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) {
    return json({ success: false, error: 'Logo is too large.' }, 413);
  }
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ success: false, error: 'Logo is too large.' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ success: false, error: 'Invalid request.' }, 400); }
  if (!body || !body.colours || typeof body.colours !== 'object' ||
      !Object.keys(DEFAULTS).every((key) => typeof body.colours[key] === 'string' && /^#[0-9a-f]{6}$/i.test(body.colours[key])) ||
      !validLogo(body.logo)) {
    return json({ success: false, error: 'Invalid colours or logo.' }, 400);
  }
  const colours = Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, body.colours[key].toLowerCase()]));
  const appearance = { colours, logo: body.logo };
  await env.CARD_PASSWORDS.put(KEY, JSON.stringify(appearance));
  return json({ success: true, appearance });
}
