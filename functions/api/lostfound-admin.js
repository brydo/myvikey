import { validateSession, validateSameOriginMutation } from '../lib/auth.js';

const json = (body, status) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff' }
});

export async function onRequest({ request, env }) {
  if (!validateSameOriginMutation(request)) return json({ error: 'Cross-origin request rejected.' }, 403);
  const session = await validateSession(env, request.headers.get('x-admin-session'));
  if (!session || session.userId !== '__admin__') return json({ error: 'Please sign in again.' }, 401);
  if (!env.LOSTFOUND_ADMIN) return json({ error: 'Lost & Found admin is not configured.' }, 503);

  const url = new URL(request.url);
  const action = url.searchParams.get('action');
  let path;
  if (request.method === 'GET' && (action === 'tags' || action === 'batches')) path = '/' + action;
  else if (request.method === 'GET' && action === 'download' && /^[A-Za-z0-9_-]{22}$/.test(url.searchParams.get('id') || '')) {
    path = '/batches/' + url.searchParams.get('id');
  } else if (request.method === 'POST' && action === 'create') path = '/batches';
  else if (request.method === 'POST' && action === 'removebatch') path = '/batches/delete';
  else if (request.method === 'POST' && action === 'delete') path = '/delete';
  else if (request.method === 'POST' && action === 'reset') path = '/reset';
  else return json({ error: 'Unknown action.' }, 400);

  let body;
  if (request.method === 'POST') {
    body = await request.text();
    if (body.length > 1024) return json({ error: 'Request is too large.' }, 413);
  }
  try {
    const response = await env.LOSTFOUND_ADMIN.fetch('https://lostfound-admin.internal' + path, {
      method: request.method, headers: { 'Content-Type': 'application/json' }, body
    });
    const headers = new Headers({
      'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff',
      'Content-Type': response.headers.get('Content-Type') || 'application/json'
    });
    const disposition = response.headers.get('Content-Disposition');
    if (disposition) headers.set('Content-Disposition', disposition);
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    console.error('Lost & Found admin request failed', error);
    return json({ error: 'Request failed. Check batches or tags before retrying; the result may be uncertain.' }, 502);
  }
}
