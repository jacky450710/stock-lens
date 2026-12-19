import {jsonUtf8} from './json-response';

const headers = {'Allow': 'GET, HEAD, OPTIONS', 'Cache-Control': 'private, no-store'};

/** Method admission depends only on the method and route, never the body. */
export function readOnlyApiMethod(request: Request): Response | null {
  if (request.method === 'GET' || request.method === 'HEAD') return null;
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  return jsonUtf8({errorCode: 'METHOD_NOT_ALLOWED'}, {status: 405, headers});
}
