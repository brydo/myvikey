// Redirect the Pages production alias to the canonical host while allowing
// the Lost & Found page and its banner to be viewed in branch previews.
export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname.endsWith('.pages.dev')) {
    if (url.hostname.endsWith('.myvikey.pages.dev') &&
        ['GET', 'HEAD'].includes(request.method) &&
        ['/lostandfound', '/lostandfound/', '/lostandfound/banner.webp'].includes(url.pathname)) {
      const response = await next();
      const headers = new Headers(response.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    const target = new URL(url.pathname + url.search + url.hash, 'https://vi-key.uk');
    return Response.redirect(target.toString(), 301);
  }
  return next();
}
