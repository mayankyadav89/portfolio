/**
 * lib/admin-auth.js
 * Stateless HMAC-SHA256 authentication & HTTP helpers compatible with both
 * Vercel Serverless Functions and local Node.js execution.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ADMIN_CONFIG_PATH = path.join(process.cwd(), 'storage', 'admin_config.json');
const LOCAL_SECRET_FILE = path.join(os.tmpdir(), 'itsmayank-portfolio-dev-session.key');
const SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

// Best-effort in-instance brute-force throttle
const loginRateLimiter = new Map();

function isServerless() {
  return Boolean(
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NOW_REGION ||
    process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

function readBundledAdminConfig() {
  try {
    if (fs.existsSync(ADMIN_CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(ADMIN_CONFIG_PATH, 'utf8'));
    }
  } catch (err) {
    console.warn('[AdminAuth] Failed reading bundled admin_config.json:', err.message);
  }
  return null;
}

function getAdminProfile() {
  const bundled = readBundledAdminConfig();
  return {
    email: String(process.env.ADMIN_EMAIL || (bundled && bundled.email) || 'mayankyadavv353@gmail.com').trim(),
    username: String(process.env.ADMIN_USERNAME || (bundled && bundled.username) || 'mayankyadav89').trim()
  };
}

function hasEnvCredentialSource() {
  return Boolean(
    process.env.ADMIN_PASSWORD ||
    (process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_PASSWORD_SALT)
  );
}

function getSessionSecret() {
  if (process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16) {
    return Buffer.from(process.env.ADMIN_SESSION_SECRET.trim(), 'utf8');
  }

  // Derive deterministically from private env credentials if explicit secret isn't set
  if (process.env.ADMIN_PASSWORD) {
    return crypto
      .createHmac('sha256', 'itsmayank-portfolio-admin-session-v1')
      .update(process.env.ADMIN_PASSWORD)
      .digest();
  }

  if (process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_PASSWORD_SALT) {
    return crypto
      .createHmac('sha256', 'itsmayank-portfolio-admin-session-v1')
      .update(`${process.env.ADMIN_PASSWORD_HASH}:${process.env.ADMIN_PASSWORD_SALT}`)
      .digest();
  }

  // In serverless production, never sign tokens with secrets derivable from git files
  if (isServerless()) {
    return null;
  }

  // Local development fallback stored in OS temp dir (outside repository)
  try {
    if (fs.existsSync(LOCAL_SECRET_FILE)) {
      const existing = fs.readFileSync(LOCAL_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        return Buffer.from(existing, 'utf8');
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(LOCAL_SECRET_FILE, generated, { mode: 0o600 });
    return Buffer.from(generated, 'utf8');
  } catch (err) {
    return crypto.randomBytes(32);
  }
}

function isAuthConfigured() {
  const secret = getSessionSecret();
  if (!secret) {
    return {
      configured: false,
      error: 'Serverless authentication is not configured. Set ADMIN_SESSION_SECRET and ADMIN_PASSWORD (or ADMIN_PASSWORD_HASH + ADMIN_PASSWORD_SALT) in Vercel Environment Variables.'
    };
  }

  const bundled = readBundledAdminConfig();
  const hasBundledHash = Boolean(bundled && bundled.passwordHash && bundled.salt);
  if (!hasEnvCredentialSource() && !hasBundledHash) {
    return {
      configured: false,
      error: 'No admin password source configured. Set ADMIN_PASSWORD in Vercel Environment Variables.'
    };
  }

  return { configured: true };
}

function timingSafeHexScryptMatch(password, expectedHashHex, salt) {
  if (!password || !expectedHashHex || !salt) return false;
  try {
    const derived = crypto.scryptSync(String(password), String(salt), 64);
    const expected = Buffer.from(String(expectedHashHex).trim(), 'hex');
    if (derived.length !== expected.length || expected.length === 0) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafePlaintextMatch(input, expected) {
  if (typeof input !== 'string' || typeof expected !== 'string') return false;
  const h1 = crypto.createHash('sha256').update(input).digest();
  const h2 = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function checkRateLimit(clientIp) {
  const key = clientIp || 'unknown';
  const entry = loginRateLimiter.get(key);
  if (entry && entry.count >= RATE_LIMIT_MAX_ATTEMPTS && Date.now() < entry.blockedUntil) {
    const waitMins = Math.max(1, Math.ceil((entry.blockedUntil - Date.now()) / 60000));
    return { limited: true, waitMins };
  }
  return { limited: false };
}

function recordFailedAttempt(clientIp) {
  const key = clientIp || 'unknown';
  const prev = loginRateLimiter.get(key) || { count: 0, blockedUntil: 0 };
  const nextCount = prev.count + 1;
  loginRateLimiter.set(key, {
    count: nextCount,
    blockedUntil: nextCount >= RATE_LIMIT_MAX_ATTEMPTS ? Date.now() + RATE_LIMIT_WINDOW_MS : 0
  });
}

function clearFailedAttempts(clientIp) {
  loginRateLimiter.delete(clientIp || 'unknown');
}

function authenticateCredentials(identifier, password, clientIp = 'unknown') {
  const configStatus = isAuthConfigured();
  if (!configStatus.configured) {
    return { success: false, statusCode: 503, error: configStatus.error };
  }

  const rateStatus = checkRateLimit(clientIp);
  if (rateStatus.limited) {
    return {
      success: false,
      statusCode: 429,
      error: `Too many failed attempts. Try again in ${rateStatus.waitMins} minute(s).`
    };
  }

  const profile = getAdminProfile();
  const cleanId = String(identifier || '').trim().toLowerCase();
  const matchesId =
    cleanId === profile.email.toLowerCase() ||
    cleanId === profile.username.toLowerCase();

  let matchesPass = false;
  if (process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_PASSWORD_SALT) {
    matchesPass = timingSafeHexScryptMatch(
      password,
      process.env.ADMIN_PASSWORD_HASH,
      process.env.ADMIN_PASSWORD_SALT
    );
  } else if (process.env.ADMIN_PASSWORD) {
    matchesPass = timingSafePlaintextMatch(String(password || ''), process.env.ADMIN_PASSWORD);
  } else {
    const bundled = readBundledAdminConfig();
    if (bundled && bundled.passwordHash && bundled.salt) {
      matchesPass = timingSafeHexScryptMatch(password, bundled.passwordHash, bundled.salt);
    }
  }

  if (!matchesId || !matchesPass) {
    recordFailedAttempt(clientIp);
    return {
      success: false,
      statusCode: 401,
      error: 'Invalid credentials.'
    };
  }

  clearFailedAttempts(clientIp);
  const issued = signSessionToken(profile);
  return {
    success: true,
    statusCode: 200,
    token: issued.token,
    expiresAt: issued.expiresAt,
    user: {
      email: profile.email,
      username: profile.username,
      role: 'superuser'
    }
  };
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function signSessionToken(profile, ttlSeconds = SESSION_TTL_SECONDS) {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error('Cannot sign session token without ADMIN_SESSION_SECRET or ADMIN_PASSWORD.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ttlSeconds;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    sub: profile.username,
    email: profile.email,
    role: 'superuser',
    iat: nowSec,
    exp: expSec,
    jti: crypto.randomUUID()
  }));

  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return {
    token: `${signingInput}.${signature}`,
    expiresAt: expSec * 1000
  };
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'Missing token' };
  }

  const secret = getSessionSecret();
  if (!secret) {
    return { valid: false, configured: false, error: 'Session secret is not configured on serverless runtime.' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { valid: false, error: 'Malformed token' };
  }

  const [headerPart, payloadPart, sigPart] = parts;
  const signingInput = `${headerPart}.${payloadPart}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  const sigBuf = Buffer.from(sigPart);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: 'Invalid token signature' };
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload || payload.role !== 'superuser' || typeof payload.exp !== 'number') {
      return { valid: false, error: 'Invalid token claims' };
    }
    if (nowSec >= payload.exp) {
      return { valid: false, error: 'Session expired' };
    }
    return {
      valid: true,
      expiresAt: payload.exp * 1000,
      user: {
        username: payload.sub,
        email: payload.email,
        role: payload.role
      }
    };
  } catch {
    return { valid: false, error: 'Invalid token payload' };
  }
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function extractToken(req) {
  const authHeader = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers && req.headers.cookie);
  return cookies.session_token || null;
}

function isHttpsRequest(req) {
  const proto = req && req.headers && req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  if (req && req.socket && req.socket.encrypted) {
    return true;
  }
  return Boolean(process.env.VERCEL);
}

function buildSessionCookie(token, req, maxAgeSeconds = SESSION_TTL_SECONDS) {
  const parts = [
    `session_token=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function setSessionCookie(res, token, req, maxAgeSeconds = SESSION_TTL_SECONDS) {
  res.setHeader('Set-Cookie', buildSessionCookie(token, req, maxAgeSeconds));
}

function clearSessionCookie(res, req) {
  const parts = [
    'session_token=',
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function setAdminSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
}

function sendJson(res, statusCode, payload, { noindex = true } = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  if (noindex) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  res.end(JSON.stringify(payload));
}

function requireMethod(req, res, allowedMethods) {
  const allowed = Array.isArray(allowedMethods) ? allowedMethods : [allowedMethods];
  if (!allowed.includes(req.method)) {
    res.setHeader('Allow', allowed.join(', '));
    sendJson(res, 405, {
      success: false,
      error: `Method ${req.method} not allowed. Expected ${allowed.join(' or ')}.`
    });
    return false;
  }
  return true;
}

function requireAdminAuth(req, res) {
  const configStatus = isAuthConfigured();
  if (!configStatus.configured) {
    sendJson(res, 503, { success: false, error: configStatus.error });
    return null;
  }

  const token = extractToken(req);
  const verification = verifySessionToken(token);
  if (!verification.valid) {
    sendJson(res, 401, {
      success: false,
      error: 'Unauthorized: Valid superuser session required.'
    });
    return null;
  }

  return {
    token,
    user: verification.user,
    expiresAt: verification.expiresAt
  };
}

function getClientIp(req) {
  const fwd = req && req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  const realIp = req && req.headers && req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

async function readJsonBody(req, maxBytes = 6 * 1024 * 1024) {
  if (req && req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        throw err;
      }
      const raw = req.body.toString('utf8').trim();
      return raw ? JSON.parse(raw) : {};
    }
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        throw err;
      }
      return req.body.trim() ? JSON.parse(req.body) : {};
    }
    if (typeof req.body === 'object') {
      return req.body;
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON payload.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

module.exports = {
  SESSION_TTL_SECONDS,
  isServerless,
  getAdminProfile,
  isAuthConfigured,
  authenticateCredentials,
  signSessionToken,
  verifySessionToken,
  extractToken,
  setSessionCookie,
  clearSessionCookie,
  setAdminSecurityHeaders,
  sendJson,
  requireMethod,
  requireAdminAuth,
  getClientIp,
  readJsonBody
};
