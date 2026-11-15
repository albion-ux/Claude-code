'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.ADMIN_PASSWORD = 'Test-Passwort-123';
process.env.DATA_KEY = 'a'.repeat(64);
const { createApp } = require('../server/app');

let server; let base; let dir; let cookie = '';
const quiet = { log() {}, error() {}, warn() {} };

async function req(method, url, body, headers = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'praxis-app', Cookie: cookie, ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}

const patient = {
  personal: { anrede: 'Herr', vorname: 'Max', nachname: 'Muster', geburtsdatum: '1980-01-02', strasse: 'Weg 1', plz: '12345', ort: 'Berlin', telefon: '0301', email: 'max@example.org' },
  insurance: { art: 'privat' },
  anamnesis: { allergie_penicillin: true, schwanger: 'nein' },
  appointment: {},
};
const SIG = 'data:image/png;base64,iVBORw0KGgo=';

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'praxis-test-'));
  const app = createApp({ dataDir: dir, logger: quiet });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Online-Anmeldung: Validierung und Einwilligung', async () => {
  const bad = await req('POST', '/api/registrations', { patient: { personal: {} }, consent: {} });
  assert.strictEqual(bad.status, 422);
  assert.ok(bad.body.details.length > 3);
  const ok = await req('POST', '/api/registrations', { patient, consent: { datenschutz: true, richtigkeit: true, signature: SIG } });
  assert.strictEqual(ok.status, 201);
  assert.match(ok.body.reference, /^P-\d{4}-0001$/);
});

test('Gesundheitsdaten liegen nur verschlüsselt in der Datenbank', () => {
  const raw = fs.readFileSync(path.join(dir, 'praxis.db'));
  assert.ok(!raw.includes('Muster'));
  assert.ok(!raw.includes('max@example.org'));
});

test('Praxisbereich erfordert Login und CSRF-Header', async () => {
  assert.strictEqual((await req('GET', '/api/patients')).status, 401);
  assert.strictEqual((await req('POST', '/api/auth/login', { username: 'admin', password: 'falsch' })).status, 401);
  const login = await req('POST', '/api/auth/login', { username: 'admin', password: 'Test-Passwort-123' });
  assert.strictEqual(login.status, 200);
  const noCsrf = await req('PATCH', '/api/patients/1/status', { status: 'aktiv' }, { 'X-Requested-With': '' });
  assert.strictEqual(noCsrf.status, 403);
});

test('Patient, Warnhinweise, Rechnung (serverseitig berechnet) und Rezept', async () => {
  const list = await req('GET', '/api/patients');
  assert.strictEqual(list.body[0].name, 'Muster, Max');
  const p = await req('GET', `/api/patients/${list.body[0].id}`);
  assert.ok(p.body.risks.includes('Penicillin / Antibiotika'));

  const inv = await req('POST', '/api/patients/1/invoices', { items: [
    { kind: 'goz', code: '0010', text: 'Eingehende Untersuchung', points: 100, factor: '2,3', count: 1, amountCents: 1 },
    { kind: 'frei', text: 'Material', unitEuro: '10,50', count: 2 },
  ] });
  assert.strictEqual(inv.status, 201);
  const detail = await req('GET', `/api/invoices/${inv.body.id}`);
  assert.strictEqual(detail.body.totalCents, 1294 + 2100);

  const high = await req('POST', '/api/patients/1/invoices', { items: [{ kind: 'goz', code: '0010', text: 'x', points: 100, factor: 3.5 }] });
  assert.strictEqual(high.status, 422, 'Faktor > 2,3 ohne Begründung muss abgelehnt werden');

  const rx = await req('POST', '/api/patients/1/prescriptions', { type: 'privat', items: [{ drug: 'Ibuprofen 600', dosage: '1-0-1' }] });
  assert.strictEqual(rx.status, 201);
});

test('Empfang darf keine Rezepte ausstellen', async () => {
  await req('POST', '/api/staff', { username: 'empfang1', displayName: 'Empfang', role: 'empfang', password: 'Empfang-Pass-2026' });
  cookie = '';
  await req('POST', '/api/auth/login', { username: 'empfang1', password: 'Empfang-Pass-2026' });
  const rx = await req('POST', '/api/patients/1/prescriptions', { items: [{ drug: 'X' }] });
  assert.strictEqual(rx.status, 403);
});
