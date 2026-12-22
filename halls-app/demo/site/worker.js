// رابط نسخة العرض: يقدّم صفحة واحدة مبنية مسبقاً (dist/site/index.html). لا قاعدة بيانات ولا مفاتيح.
import page from '../dist/site/index.html';

const HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  // Always the newest version, and not for search engines.
  'cache-control': 'no-cache',
  'x-robots-tag': 'noindex',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

export default {
  fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    if (new URL(request.url).pathname !== '/') return Response.redirect(new URL('/', request.url).href, 302);
    return new Response(request.method === 'HEAD' ? null : page, { headers: HEADERS });
  },
};
