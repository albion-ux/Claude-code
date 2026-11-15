'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');

const { openDatabase, nextNumber, tx } = require('./db');
const sec = require('./security');
const { PATIENT_SCHEMA, CONSENT_FIELDS, sanitizePatient, sanitizeConsent, riskFlags, cleanText } = require('./schema');
const billing = require('./billing');

const SESSION_IDLE_MS = 30 * 60 * 1000; // 30 Minuten Inaktivität
const SESSION_MAX_MS = 10 * 60 * 60 * 1000; // max. 10 Stunden (ein Praxistag)
const ROLES = ['admin', 'arzt', 'empfang'];

function createApp({ dataDir = path.join(__dirname, '..', 'data'), logger = console } = {}) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  sec.loadKey(dataDir);
  const db = openDatabase(dataDir);
  const praxis = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'praxis.json'), 'utf8'));

  ensureInitialAdmin(db, logger);

  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(sec.securityHeaders);
  app.use(express.json({ limit: '400kb' }));

  // -------------------------------------------------------------------------
  // Sitzungen (serverseitig, Cookie: HttpOnly + SameSite=Strict)
  // -------------------------------------------------------------------------
  const sessions = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, s] of sessions) if (s.lastSeen + SESSION_IDLE_MS < now || s.created + SESSION_MAX_MS < now) sessions.delete(k);
  }, 60_000).unref();

  function readCookie(req, name) {
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === name) return decodeURIComponent(v.join('='));
    }
    return null;
  }

  function cookieFlags(req) {
    const secure = req.secure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return `; Path=/; HttpOnly; SameSite=Strict${secure}`;
  }

  function audit(req, action, target) {
    db.prepare('INSERT INTO audit_log(staff_id, action, target, ip) VALUES (?, ?, ?, ?)')
      .run(req.staff ? req.staff.id : null, action, target ?? null, req.ip || null);
  }

  function requireAuth(req, res, next) {
    const token = readCookie(req, 'sid');
    const s = token && sessions.get(token);
    const now = Date.now();
    if (!s || s.lastSeen + SESSION_IDLE_MS < now || s.created + SESSION_MAX_MS < now) {
      if (token) sessions.delete(token);
      return res.status(401).json({ error: 'Nicht angemeldet oder Sitzung abgelaufen.' });
    }
    const staff = db.prepare('SELECT id, username, display_name, role, active FROM staff WHERE id = ?').get(s.staffId);
    if (!staff || !staff.active) {
      sessions.delete(token);
      return res.status(401).json({ error: 'Benutzerkonto deaktiviert.' });
    }
    // CSRF-Schutz: zusätzlich zu SameSite=Strict muss bei schreibenden Anfragen
    // ein benutzerdefinierter Header gesetzt sein (nicht cross-origin möglich ohne CORS).
    if (req.method !== 'GET' && req.get('X-Requested-With') !== 'praxis-app') {
      return res.status(403).json({ error: 'Ungültige Anfrage.' });
    }
    s.lastSeen = now;
    req.staff = staff;
    req.sessionToken = token;
    next();
  }

  const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.staff.role) ? next() : res.status(403).json({ error: 'Keine Berechtigung für diese Aktion.' });

  const loadPatient = (id) => {
    const row = db.prepare('SELECT * FROM patients WHERE id = ?').get(Number(id));
    if (!row) return null;
    return { row, data: sec.decrypt(row.data_enc), consent: row.consent_enc ? sec.decrypt(row.consent_enc) : null };
  };

  // -------------------------------------------------------------------------
  // Öffentliche API
  // -------------------------------------------------------------------------
  const api = express.Router();

  api.get('/schema', (req, res) => {
    res.json({ sections: PATIENT_SCHEMA, consent: CONSENT_FIELDS });
  });

  api.get('/praxis', (req, res) => res.json(praxis));

  const registrationLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Zu viele Anmeldungen von dieser Adresse. Bitte rufen Sie uns an.' });

  api.post('/registrations', registrationLimiter, (req, res) => {
    const body = req.body || {};
    // Honeypot gegen Spam-Bots
    if (body.website) return res.status(201).json({ ok: true });
    const { data, errors } = sanitizePatient(body.patient);
    const consent = sanitizeConsent(body.consent);
    const all = [...errors, ...consent.errors];
    if (all.length) return res.status(422).json({ error: 'Bitte prüfen Sie Ihre Angaben.', details: all });

    const patientNo = tx(db, () => {
      const no = nextNumber(db, 'P');
      db.prepare('INSERT INTO patients(patient_no, status, source, data_enc, consent_enc) VALUES (?, ?, ?, ?, ?)')
        .run(no, 'neu', 'online', sec.encrypt(data), sec.encrypt(consent.data));
      return no;
    });
    audit(req, 'online-anmeldung', patientNo);
    res.status(201).json({ ok: true, reference: patientNo });
  });

  // -------------------------------------------------------------------------
  // Authentifizierung
  // -------------------------------------------------------------------------
  const loginLimiter = sec.rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.' });

  api.post('/auth/login', loginLimiter, (req, res) => {
    const username = cleanText(req.body?.username, 60);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const staff = db.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').get(username);
    // Auch bei unbekanntem Benutzer hashen, um Timing-Unterschiede zu vermeiden
    const ok = sec.verifyPassword(password, staff ? staff.password_hash : 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '==');
    if (!staff || !ok) {
      db.prepare('INSERT INTO audit_log(staff_id, action, target, ip) VALUES (NULL, ?, ?, ?)').run('login-fehlgeschlagen', username, req.ip);
      return res.status(401).json({ error: 'Benutzername oder Passwort falsch.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, { staffId: staff.id, created: Date.now(), lastSeen: Date.now() });
    res.set('Set-Cookie', `sid=${token}${cookieFlags(req)}; Max-Age=${SESSION_MAX_MS / 1000}`);
    req.staff = staff;
    audit(req, 'login');
    res.json({ id: staff.id, username: staff.username, displayName: staff.display_name, role: staff.role });
  });

  api.post('/auth/logout', requireAuth, (req, res) => {
    sessions.delete(req.sessionToken);
    audit(req, 'logout');
    res.set('Set-Cookie', `sid=${cookieFlags(req)}; Max-Age=0`);
    res.json({ ok: true });
  });

  api.get('/auth/me', requireAuth, (req, res) => {
    const s = req.staff;
    res.json({ id: s.id, username: s.username, displayName: s.display_name, role: s.role });
  });

  api.post('/auth/password', requireAuth, (req, res) => {
    const { current, next: newPw } = req.body || {};
    const row = db.prepare('SELECT password_hash FROM staff WHERE id = ?').get(req.staff.id);
    if (!sec.verifyPassword(String(current || ''), row.password_hash)) return res.status(400).json({ error: 'Aktuelles Passwort ist falsch.' });
    const problem = sec.passwordProblems(newPw);
    if (problem) return res.status(400).json({ error: problem });
    db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(sec.hashPassword(newPw), req.staff.id);
    // Alle anderen Sitzungen dieses Benutzers beenden
    for (const [k, s] of sessions) if (s.staffId === req.staff.id && k !== req.sessionToken) sessions.delete(k);
    audit(req, 'passwort-geaendert');
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Praxisbereich: Patienten
  // -------------------------------------------------------------------------
  const staffApi = express.Router();
  staffApi.use(requireAuth);

  staffApi.get('/patients', (req, res) => {
    const rows = db.prepare(`
      SELECT p.id, p.patient_no, p.status, p.source, p.data_enc, p.created_at, p.updated_at,
        (SELECT COUNT(*) FROM invoices i WHERE i.patient_id = p.id AND i.status = 'offen') AS open_invoices
      FROM patients p ORDER BY p.created_at DESC`).all();
    const list = rows.map((r) => {
      const d = sec.decrypt(r.data_enc);
      return {
        id: r.id,
        patientNo: r.patient_no,
        status: r.status,
        source: r.source,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        name: `${d.personal.nachname}, ${d.personal.vorname}`,
        birthDate: d.personal.geburtsdatum,
        phone: d.personal.telefon,
        insurance: d.insurance.art,
        riskCount: riskFlags(d).length,
        openInvoices: r.open_invoices,
      };
    });
    audit(req, 'patientenliste-angezeigt');
    res.json(list);
  });

  staffApi.post('/patients', (req, res) => {
    const { data, errors } = sanitizePatient(req.body?.patient);
    if (errors.length) return res.status(422).json({ error: 'Bitte prüfen Sie die Angaben.', details: errors });
    const result = tx(db, () => {
      const no = nextNumber(db, 'P');
      const info = db.prepare('INSERT INTO patients(patient_no, status, source, data_enc) VALUES (?, ?, ?, ?)')
        .run(no, 'aktiv', 'praxis', sec.encrypt(data));
      return { id: Number(info.lastInsertRowid), patientNo: no };
    });
    audit(req, 'patient-angelegt', result.patientNo);
    res.status(201).json(result);
  });

  staffApi.get('/patients/:id', (req, res) => {
    const p = loadPatient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    audit(req, 'patient-angezeigt', p.row.patient_no);
    res.json({
      id: p.row.id,
      patientNo: p.row.patient_no,
      status: p.row.status,
      source: p.row.source,
      createdAt: p.row.created_at,
      updatedAt: p.row.updated_at,
      data: p.data,
      consent: p.consent,
      risks: riskFlags(p.data),
    });
  });

  staffApi.put('/patients/:id', (req, res) => {
    const p = loadPatient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    const { data, errors } = sanitizePatient(req.body?.patient);
    if (errors.length) return res.status(422).json({ error: 'Bitte prüfen Sie die Angaben.', details: errors });
    db.prepare("UPDATE patients SET data_enc = ?, updated_at = datetime('now') WHERE id = ?").run(sec.encrypt(data), p.row.id);
    audit(req, 'patient-bearbeitet', p.row.patient_no);
    res.json({ ok: true });
  });

  staffApi.patch('/patients/:id/status', (req, res) => {
    const status = req.body?.status;
    if (!['neu', 'aktiv', 'archiviert'].includes(status)) return res.status(400).json({ error: 'Ungültiger Status.' });
    const p = db.prepare('SELECT id, patient_no FROM patients WHERE id = ?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    db.prepare("UPDATE patients SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, p.id);
    audit(req, `status-${status}`, p.patient_no);
    res.json({ ok: true });
  });

  // DSGVO Art. 15/20: Datenauskunft / Export
  staffApi.get('/patients/:id/export', requireRole('admin', 'arzt'), (req, res) => {
    const p = loadPatient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    const invoices = db.prepare('SELECT number, invoice_date, total_cents, status, data_enc FROM invoices WHERE patient_id = ?').all(p.row.id)
      .map((r) => ({ number: r.number, date: r.invoice_date, totalCents: r.total_cents, status: r.status, ...sec.decrypt(r.data_enc) }));
    const prescriptions = db.prepare('SELECT number, rx_date, data_enc FROM prescriptions WHERE patient_id = ?').all(p.row.id)
      .map((r) => ({ number: r.number, date: r.rx_date, ...sec.decrypt(r.data_enc) }));
    audit(req, 'datenexport', p.row.patient_no);
    res.set('Content-Disposition', `attachment; filename="${p.row.patient_no}-datenauskunft.json"`);
    res.json({ exportedAt: new Date().toISOString(), patientNo: p.row.patient_no, createdAt: p.row.created_at, data: p.data, consent: p.consent, invoices, prescriptions });
  });

  // DSGVO Art. 17: Löschung (gesetzliche Aufbewahrungspflichten beachten!)
  staffApi.delete('/patients/:id', requireRole('admin'), (req, res) => {
    const p = db.prepare('SELECT id, patient_no FROM patients WHERE id = ?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    if (req.body?.confirm !== p.patient_no) return res.status(400).json({ error: 'Zur Bestätigung bitte die Patientennummer angeben.' });
    db.prepare('DELETE FROM patients WHERE id = ?').run(p.id);
    audit(req, 'patient-geloescht', p.patient_no);
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Rechnungen
  // -------------------------------------------------------------------------
  staffApi.get('/billing/catalog', (req, res) => {
    res.json({ catalog: billing.CATALOG, pointValue: billing.POINT_VALUE, threshold: billing.THRESHOLD_FACTOR, maxFactor: billing.MAX_FACTOR });
  });

  staffApi.get('/patients/:id/invoices', (req, res) => {
    const rows = db.prepare('SELECT id, number, invoice_date, total_cents, status FROM invoices WHERE patient_id = ? ORDER BY id DESC').all(Number(req.params.id));
    res.json(rows.map((r) => ({ id: r.id, number: r.number, date: r.invoice_date, totalCents: r.total_cents, status: r.status })));
  });

  staffApi.post('/patients/:id/invoices', requireRole('admin', 'arzt', 'empfang'), (req, res) => {
    const p = db.prepare('SELECT id, patient_no FROM patients WHERE id = ?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    const { errors, invoice, totalCents } = billing.buildInvoice(req.body);
    if (errors.length) return res.status(422).json({ error: 'Rechnung unvollständig.', details: errors });
    const result = tx(db, () => {
      const number = nextNumber(db, 'RE');
      const info = db.prepare('INSERT INTO invoices(patient_id, number, invoice_date, total_cents, data_enc, created_by) VALUES (?, ?, ?, ?, ?, ?)')
        .run(p.id, number, invoice.date, totalCents, sec.encrypt(invoice), req.staff.id);
      return { id: Number(info.lastInsertRowid), number };
    });
    audit(req, 'rechnung-erstellt', `${result.number} (${p.patient_no})`);
    res.status(201).json(result);
  });

  staffApi.get('/invoices', (req, res) => {
    const rows = db.prepare(`SELECT i.id, i.number, i.invoice_date, i.total_cents, i.status, p.id AS pid, p.patient_no, p.data_enc
      FROM invoices i JOIN patients p ON p.id = i.patient_id ORDER BY i.id DESC LIMIT 500`).all();
    res.json(rows.map((r) => {
      const d = sec.decrypt(r.data_enc);
      return { id: r.id, number: r.number, date: r.invoice_date, totalCents: r.total_cents, status: r.status, patientId: r.pid, patientNo: r.patient_no, patientName: `${d.personal.nachname}, ${d.personal.vorname}` };
    }));
  });

  staffApi.get('/invoices/:id', (req, res) => {
    const r = db.prepare('SELECT i.*, s.display_name AS author FROM invoices i LEFT JOIN staff s ON s.id = i.created_by WHERE i.id = ?').get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });
    const p = loadPatient(r.patient_id);
    audit(req, 'rechnung-angezeigt', r.number);
    res.json({
      id: r.id, number: r.number, status: r.status, totalCents: r.total_cents, author: r.author,
      ...sec.decrypt(r.data_enc),
      patient: { id: p.row.id, patientNo: p.row.patient_no, personal: p.data.personal, insurance: p.data.insurance },
      praxis,
    });
  });

  staffApi.patch('/invoices/:id/status', (req, res) => {
    const status = req.body?.status;
    if (!['offen', 'bezahlt', 'storniert'].includes(status)) return res.status(400).json({ error: 'Ungültiger Status.' });
    const r = db.prepare('SELECT id, number, status FROM invoices WHERE id = ?').get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Rechnung nicht gefunden.' });
    if (r.status === 'storniert') return res.status(409).json({ error: 'Stornierte Rechnungen können nicht mehr geändert werden.' });
    db.prepare('UPDATE invoices SET status = ? WHERE id = ?').run(status, r.id);
    audit(req, `rechnung-${status}`, r.number);
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Rezepte (nur Zahnärzt:innen dürfen verordnen)
  // -------------------------------------------------------------------------
  staffApi.get('/patients/:id/prescriptions', (req, res) => {
    const rows = db.prepare('SELECT id, number, rx_date, data_enc FROM prescriptions WHERE patient_id = ? ORDER BY id DESC').all(Number(req.params.id));
    res.json(rows.map((r) => {
      const d = sec.decrypt(r.data_enc);
      return { id: r.id, number: r.number, date: r.rx_date, type: d.type, drugs: d.items.map((i) => i.drug) };
    }));
  });

  staffApi.post('/patients/:id/prescriptions', requireRole('admin', 'arzt'), (req, res) => {
    const p = db.prepare('SELECT id, patient_no FROM patients WHERE id = ?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Patient nicht gefunden.' });
    const { errors, prescription } = billing.buildPrescription(req.body);
    if (errors.length) return res.status(422).json({ error: 'Rezept unvollständig.', details: errors });
    const result = tx(db, () => {
      const number = nextNumber(db, 'RZ');
      const info = db.prepare('INSERT INTO prescriptions(patient_id, number, rx_date, data_enc, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(p.id, number, prescription.date, sec.encrypt(prescription), req.staff.id);
      return { id: Number(info.lastInsertRowid), number };
    });
    audit(req, 'rezept-erstellt', `${result.number} (${p.patient_no})`);
    res.status(201).json(result);
  });

  staffApi.get('/prescriptions/:id', (req, res) => {
    const r = db.prepare('SELECT r.*, s.display_name AS author FROM prescriptions r LEFT JOIN staff s ON s.id = r.created_by WHERE r.id = ?').get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Rezept nicht gefunden.' });
    const p = loadPatient(r.patient_id);
    audit(req, 'rezept-angezeigt', r.number);
    res.json({
      id: r.id, number: r.number, author: r.author,
      ...sec.decrypt(r.data_enc),
      patient: { id: p.row.id, patientNo: p.row.patient_no, personal: p.data.personal, insurance: p.data.insurance },
      praxis,
    });
  });

  // -------------------------------------------------------------------------
  // Verwaltung: Mitarbeitende & Protokoll
  // -------------------------------------------------------------------------
  staffApi.get('/staff', requireRole('admin'), (req, res) => {
    res.json(db.prepare('SELECT id, username, display_name AS displayName, role, active, created_at AS createdAt FROM staff ORDER BY id').all());
  });

  staffApi.post('/staff', requireRole('admin'), (req, res) => {
    const username = cleanText(req.body?.username, 40);
    const displayName = cleanText(req.body?.displayName, 80);
    const role = req.body?.role;
    const password = req.body?.password;
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Benutzername: 3–40 Zeichen (Buchstaben, Ziffern, . _ -).' });
    if (!displayName) return res.status(400).json({ error: 'Bitte einen Namen angeben.' });
    if (!ROLES.includes(role)) return res.status(400).json({ error: 'Ungültige Rolle.' });
    const problem = sec.passwordProblems(password);
    if (problem) return res.status(400).json({ error: problem });
    try {
      db.prepare('INSERT INTO staff(username, display_name, role, password_hash) VALUES (?, ?, ?, ?)').run(username, displayName, role, sec.hashPassword(password));
    } catch {
      return res.status(409).json({ error: 'Benutzername bereits vergeben.' });
    }
    audit(req, 'mitarbeiter-angelegt', username);
    res.status(201).json({ ok: true });
  });

  staffApi.patch('/staff/:id', requireRole('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (id === req.staff.id) return res.status(400).json({ error: 'Das eigene Konto kann nicht deaktiviert werden.' });
    const active = req.body?.active ? 1 : 0;
    const r = db.prepare('UPDATE staff SET active = ? WHERE id = ?').run(active, id);
    if (!r.changes) return res.status(404).json({ error: 'Benutzer nicht gefunden.' });
    if (!active) for (const [k, s] of sessions) if (s.staffId === id) sessions.delete(k);
    audit(req, active ? 'mitarbeiter-aktiviert' : 'mitarbeiter-deaktiviert', String(id));
    res.json({ ok: true });
  });

  staffApi.get('/audit', requireRole('admin'), (req, res) => {
    res.json(db.prepare(`SELECT a.ts, a.action, a.target, a.ip, s.display_name AS staff
      FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id ORDER BY a.id DESC LIMIT 300`).all());
  });

  staffApi.get('/stats', (req, res) => {
    const one = (sql) => db.prepare(sql).get().n;
    res.json({
      newRegistrations: one("SELECT COUNT(*) AS n FROM patients WHERE status = 'neu'"),
      activePatients: one("SELECT COUNT(*) AS n FROM patients WHERE status = 'aktiv'"),
      openInvoices: one("SELECT COUNT(*) AS n FROM invoices WHERE status = 'offen'"),
      openAmountCents: db.prepare("SELECT COALESCE(SUM(total_cents),0) AS n FROM invoices WHERE status = 'offen'").get().n,
      prescriptionsMonth: one("SELECT COUNT(*) AS n FROM prescriptions WHERE rx_date >= date('now','start of month')"),
    });
  });

  api.use(staffApi);
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Nicht gefunden.' }));

  // Statische Dateien; Praxisbereich nie cachen
  app.use('/admin', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

  // Fehlerbehandlung: keine internen Details nach außen geben
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Anfrage zu groß.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Ungültige Anfrage.' });
    logger.error('[fehler]', err);
    res.status(500).json({ error: 'Interner Fehler.' });
  });

  app.locals.db = db;
  return app;
}

function ensureInitialAdmin(db, logger) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM staff').get().n;
  if (count > 0) return;
  const username = process.env.ADMIN_USER || 'admin';
  let password = process.env.ADMIN_PASSWORD;
  let generated = false;
  if (!password || sec.passwordProblems(password)) {
    password = crypto.randomBytes(9).toString('base64url') + 'Aa1';
    generated = true;
  }
  db.prepare('INSERT INTO staff(username, display_name, role, password_hash) VALUES (?, ?, ?, ?)')
    .run(username, 'Praxisverwaltung', 'admin', sec.hashPassword(password));
  logger.log('\n==============================================================');
  logger.log(' Erstes Administrator-Konto angelegt');
  logger.log(`   Benutzer: ${username}`);
  logger.log(generated ? `   Passwort: ${password}   (bitte nach dem ersten Login ändern!)` : '   Passwort: aus ADMIN_PASSWORD');
  logger.log('==============================================================\n');
}

module.exports = { createApp };
