import { createHmac, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { RequestError } from './queue.js';

const derive = promisify(scrypt);
const lifetime = 12 * 60 * 60;
const attempts = new Map();

export function makeAccount(username, password) {
  const salt = randomBytes(16).toString('hex');
  return {
    username,
    salt,
    hash: scryptSync(password, salt, 32).toString('hex'),
    secret: randomBytes(32).toString('hex'),
  };
}

export function account() {
  const config = JSON.parse(process.env.PULSE_AUTH || 'null');
  if (!config?.username || !config.salt || !config.hash || !config.secret)
    throw new RequestError(503, 'Staff access has not been configured.');
  return config;
}

function sign(config, text) {
  return createHmac('sha256', config.secret).update(text).digest('hex');
}

function equal(a, b) {
  return (
    typeof a === 'string' &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}

export const displayKey = (config) => sign(config, 'display');
export const queuePath = (config) => 'staff/' + sign(config, 'queue') + '.json';

export function session(req, config) {
  const token = (req.headers.cookie || '')
    .split(/;\s*/)
    .find((c) => c.startsWith('pulse_session='))
    ?.slice(14);
  if (!token) return null;
  const [expires, nonce, signature] = token.split('.');
  if (
    !/^\d+$/.test(expires) ||
    Number(expires) <= Date.now() ||
    !equal(signature, sign(config, expires + '.' + nonce))
  )
    return null;
  return { expires: Number(expires), nonce };
}

export function authorize(req, config, view, key) {
  if (view === 'display' && key && equal(key, displayKey(config))) return { displayOnly: true };
  const current = session(req, config);
  if (!current) throw new RequestError(401, 'Sign in to access the queue.');
  return current;
}

export function checkRequest(req) {
  if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new RequestError(400, 'Send a JSON POST.');
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
    throw new RequestError(403, 'Origin rejected.');
}

export async function authenticate(req, res, input, config, secure = true) {
  const attributes = '; Path=/; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '');
  if (input.action === 'logout') {
    res.setHeader('Set-Cookie', 'pulse_session=; Max-Age=0' + attributes);
    return { signedIn: false };
  }
  if (input.action === 'login') {
    const ip = (secure ? req.headers['x-real-ip'] : req.socket?.remoteAddress) || 'unknown';
    const now = Date.now();
    for (const [address, entry] of attempts) if (entry.until < now) attempts.delete(address);
    const limit = attempts.get(ip) ?? { count: 0, until: now + 60000 };
    if (limit.count >= 10) throw new RequestError(429, 'Wait a minute before trying again.');
    limit.count++;
    attempts.set(ip, limit);
    const password = typeof input.password === 'string' ? input.password.slice(0, 256) : '';
    const hash = (await derive(password, config.salt, 32)).toString('hex');
    if (!equal(hash, config.hash) || input.username !== config.username)
      throw new RequestError(401, 'Incorrect username or password.');
    attempts.delete(ip);
    const value = Date.now() + lifetime * 1000 + '.' + randomBytes(16).toString('hex');
    res.setHeader(
      'Set-Cookie',
      'pulse_session=' + value + '.' + sign(config, value) + '; Max-Age=' + lifetime + attributes
    );
  } else if (input.action !== 'check' || !session(req, config)) {
    return { signedIn: false };
  }
  return { signedIn: true, username: config.username, room: displayKey(config) };
}
