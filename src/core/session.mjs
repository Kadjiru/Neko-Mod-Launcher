import { timingSafeEqual } from 'node:crypto';
export function authorized(request, origin, token) {
  if (request.headers.host !== new URL(origin).host) return false;
  if (request.headers.origin && request.headers.origin !== origin) return false;
  const candidate = Buffer.from(request.headers['x-neko-token'] || '');
  const expected = Buffer.from(token);
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
