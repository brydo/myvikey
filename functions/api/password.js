// functions/api/password.js
// API for managing memorial page passwords with hashing and rate limiting.
// Actions: set, delete, verify

import { generateSessionToken, hashPassword, verifyPassword, createSession, validateSession, checkRateLimit, recordFailedAttempt, verifyPagePassword, adminMfaRequired, adminMfaVersion, validateSameOriginMutation } from '../lib/auth.js';
import { verifyAdminMfa } from '../lib/admin-mfa.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  
  // Enforce HTTPS
  if (request.url.startsWith('http://')) {
    return Response.json({ success: false, error: 'HTTPS required' }, { status: 403 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const { action, id, password, code } = body;

  // Get client IP for rate limiting
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';

  // 'verify' is public (visitors use it to open pages). 'set' and 'delete' need an admin session.
  if (action !== 'verify') {
    const sessionToken = request.headers.get('x-admin-session');
    const session = await validateSession(env, sessionToken);
    if (!session) {
      return Response.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
  }

  if (!id || typeof id !== 'string') {
    return Response.json({ success: false, error: 'Page ID is required' }, { status: 400 });
  }

  const safeId = id.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    return Response.json({ success: false, error: 'Invalid page ID' }, { status: 400 });
  }

  switch (action) {
    case 'set': {
      if (!password || typeof password !== 'string') {
        return Response.json({ success: false, error: 'Password is required' }, { status: 400 });
      }
      
      // Hash the password before storing
      const hashedPassword = await hashPassword(password.trim());
      await env.MEMORIAL_PASSWORDS.put(safeId, hashedPassword);
      return Response.json({ success: true, message: `Password set for ${safeId}` });
    }

    case 'delete': {
      await env.MEMORIAL_PASSWORDS.delete(safeId);
      return Response.json({ success: true, message: `Password removed for ${safeId}` });
    }

    case 'verify': {
      // Admin login and page-password checks have separate rate-limit buckets.
      if (safeId === '__admin__') {
        const limit = await checkRateLimit(env, ip);
        if (!limit.allowed) {
          const retryAfter = Math.ceil((limit.lockedUntil - Date.now()) / 1000);
          return Response.json(
            { success: false, error: 'Too many failed attempts. Try again later.' },
            { status: 429, headers: { 'Retry-After': retryAfter.toString() } }
          );
        }
      }

      const stored = await env.MEMORIAL_PASSWORDS.get(safeId);
      if (!stored) {
        if (safeId === '__admin__' && adminMfaRequired(env)) {
          return Response.json({ success: false, error: 'Admin login is not configured.' }, { status: 503 });
        }
        // No password set for this page (allow viewing)
        return Response.json({ success: true });
      }

      if (!password || typeof password !== 'string') {
        if (safeId === '__admin__') {
          await recordFailedAttempt(env, ip);
        }
        return Response.json({ success: false, error: 'Password required' }, { status: 401 });
      }

      if (safeId !== '__admin__') {
        const result = await verifyPagePassword(env, ip, safeId, password, stored);
        if (result.verified) return Response.json({ success: true });
        if (result.lockedUntil) {
          const retryAfter = Math.ceil((result.lockedUntil - Date.now()) / 1000);
          return Response.json(
            { success: false, error: 'Too many failed attempts. Try again later.' },
            { status: 429, headers: { 'Retry-After': retryAfter.toString() } }
          );
        }
        return Response.json({ success: false, error: 'Incorrect password' }, { status: 401 });
      }

      const isValid = await verifyPassword(password, stored);
      if (isValid) {
        let mfaVersion = null;
        if (adminMfaRequired(env)) {
          if (!validateSameOriginMutation(request)) {
            return Response.json({ success: false, error: 'Cross-origin request rejected.' }, { status: 403 });
          }
          if (!code) return Response.json({ success: false, mfaRequired: true, error: 'Enter your authenticator code.' }, { status: 401 });
          try {
            const result = await verifyAdminMfa(env, code);
            if (result === 'limited') {
              return Response.json({ success: false, error: 'Too many verification attempts. Try again later.' }, { status: 429 });
            }
            if (result !== 'verified') {
              return Response.json({ success: false, mfaRequired: true, error: 'Invalid or already used code.' }, { status: 401 });
            }
            mfaVersion = await adminMfaVersion(env);
          } catch (error) {
            console.error('Admin two-factor verification failed', error);
            return Response.json({ success: false, error: 'Admin verification is unavailable.' }, { status: 503 });
          }
        }
        const token = generateSessionToken();
        const session = await createSession(env, token, '__admin__', mfaVersion);
        return Response.json({ success: true, sessionToken: token, expiresAt: session.expiresAt });
      }

      const data = await recordFailedAttempt(env, ip);
      if (data.lockedUntil) {
        const retryAfter = Math.ceil((data.lockedUntil - Date.now()) / 1000);
        return Response.json(
          { success: false, error: 'Too many failed attempts. Try again later.' },
          { status: 429, headers: { 'Retry-After': retryAfter.toString() } }
        );
      }

      return Response.json({ success: false, error: 'Incorrect password' }, { status: 401 });
    }

    default:
      return Response.json({ success: false, error: 'Unknown action' }, { status: 400 });
  }
}
