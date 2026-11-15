'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// ---------------------------------------------------------------------------
// Verschlüsselung (AES-256-GCM) für Gesundheits- und Abrechnungsdaten
// ---------------------------------------------------------------------------
let KEY = null;

function loadKey(dataDir) {
  if (process.env.DATA_KEY) {
    const k = Buffer.from(process.env.DATA_KEY, 'hex');
    if (k.length !== 32) throw new Error('DATA_KEY muss 64 Hex-Zeichen (32 Byte) lang sein.');
    KEY = k;
    return;
  }
  const keyFile = path.join(dataDir, 'secret.key');
  if (fs.existsSync(keyFile)) {
    KEY = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  } else {
    KEY = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, KEY.toString('hex'), { mode: 0o600 });
    console.warn(`[sicherheit] Neuer Datenschlüssel erzeugt: ${keyFile}\n` +
      '             -> Für den Produktivbetrieb DATA_KEY als Umgebungsvariable setzen und Schlüssel sicher sichern!');
  }
  if (KEY.length !== 32) throw new Error('Ungültiger Datenschlüssel.');
}

function encrypt(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':');
}

function decrypt(blob) {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1') throw new Error('Unbekanntes Verschlüsselungsformat');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const pt = Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]);
  return JSON.parse(pt.toString('utf8'));
}

// ---------------------------------------------------------------------------
// Passwörter (scrypt)
// ---------------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(pw, stored) {
  try {
    const [algo, n, salt, hash] = stored.split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(hash, 'base64');
    const actual = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: SCRYPT.r, p: SCRYPT.p });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function passwordProblems(pw) {
  if (typeof pw !== 'string' || pw.length < 12) return 'Das Passwort muss mindestens 12 Zeichen lang sein.';
  if (!/[a-zäöüß]/.test(pw) || !/[A-ZÄÖÜ]/.test(pw) || !/[0-9]/.test(pw)) return 'Das Passwort muss Groß-, Kleinbuchstaben und Ziffern enthalten.';
  return null;
}

// ---------------------------------------------------------------------------
// Einfaches In-Memory-Rate-Limiting
// ---------------------------------------------------------------------------
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset < now) { e = { count: 0, reset: now + windowMs }; hits.set(key, e); }
    e.count++;
    if (e.count > max) {
      res.set('Retry-After', Math.ceil((e.reset - now) / 1000));
      return res.status(429).json({ error: message || 'Zu viele Anfragen. Bitte später erneut versuchen.' });
    }
    next();
  };
}

// ---------------------------------------------------------------------------
// HTTP-Sicherheitsheader
// ---------------------------------------------------------------------------
function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

module.exports = { loadKey, encrypt, decrypt, hashPassword, verifyPassword, passwordProblems, rateLimit, securityHeaders };
