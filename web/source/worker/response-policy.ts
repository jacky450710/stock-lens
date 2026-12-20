// Pages advanced mode routes /* (including ASSETS and early denials) through fetch.
const headers = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy-Report-Only': [
    "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'",
    "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:", "font-src 'self' data:", "connect-src 'self'",
    "worker-src 'self' blob:", "form-action 'self'",
  ].join('; '),
};

export function isPublicAsset(path:string) {
  return /^\/assets\/[A-Za-z0-9_-]+\.(?:js|css|woff2?)$/.test(path) ||
    ['/favicon.svg','/manifest.webmanifest','/sw.js','/icons/icon-192.png',
      '/icons/icon-512.png','/icons/apple-touch-icon.png'].includes(path);
}

// Only Source can opt a successful public read into a shared cache lifetime.
export function secureResponse(request:Request, response:Response, seconds?:60|300|3600) {
  // ASSETS, fetch and Cache API responses can have immutable headers. Keep the
  // original stream, status and all Set-Cookie headers, including on redirects.
  const result = new Response(request.method==='HEAD'?null:response.body, response);
  const h = result.headers;
  for (const [key,value] of Object.entries(headers)) h.set(key,value);
  if (new URL(request.url).pathname.startsWith('/api/')) h.set('X-Edge-Cache','BYPASS');
  const read = request.method==='GET' || request.method==='HEAD';
  if (read && response.ok && !h.has('Set-Cookie') && isPublicAsset(new URL(request.url).pathname)) return result;

  const shared = seconds && request.method==='GET' && response.status===200 &&
    /^application\/json(?:;|$)/i.test(h.get('Content-Type')||'') &&
    !h.has('Set-Cookie') && !h.has('WWW-Authenticate') && !h.has('Vary');
  // A more specific CDN directive takes precedence over Cache-Control on Pages.
  h.delete('Cloudflare-CDN-Cache-Control');
  h.delete('CDN-Cache-Control');
  h.set('Cache-Control',shared ? 'public, s-maxage='+seconds+', stale-while-revalidate=300' : 'private, no-store');
  return result;
}
