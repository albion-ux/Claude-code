'use strict';

const { cleanText, isValidDate } = require('./schema');

/**
 * Punktwerte (Cent je Punkt)
 * GOZ: 5,62421 Cent | GOÄ: 5,82873 Cent
 * Hinweis: Die Punktzahlen im Katalog sind Beispielwerte zur Demonstration und
 * müssen vor dem Produktivbetrieb mit der aktuellen GOZ/GOÄ abgeglichen werden.
 */
const POINT_VALUE = { goz: 5.62421, goae: 5.82873 };
const MAX_FACTOR = { goz: 3.5, goae: 3.5 };
const THRESHOLD_FACTOR = 2.3; // Begründungspflicht oberhalb des Schwellenwerts

const CATALOG = [
  { kind: 'goae', code: 'Ä1', text: 'Beratung, auch telefonisch', points: 80 },
  { kind: 'goz', code: '0010', text: 'Eingehende Untersuchung', points: 100 },
  { kind: 'goz', code: '0030', text: 'Heil- und Kostenplan', points: 200 },
  { kind: 'goz', code: '0070', text: 'Vitalitätsprüfung', points: 50 },
  { kind: 'goz', code: '0080', text: 'Oberflächenanästhesie', points: 30 },
  { kind: 'goz', code: '0090', text: 'Infiltrationsanästhesie', points: 60 },
  { kind: 'goz', code: '0100', text: 'Leitungsanästhesie', points: 70 },
  { kind: 'goz', code: '1000', text: 'Mundhygienestatus und Unterweisung', points: 200 },
  { kind: 'goz', code: '1040', text: 'Professionelle Zahnreinigung, je Zahn', points: 28 },
  { kind: 'goz', code: '2000', text: 'Fissurenversiegelung, je Zahn', points: 90 },
  { kind: 'goz', code: '2060', text: 'Kompositfüllung, einflächig (Adhäsivtechnik)', points: 738 },
  { kind: 'goz', code: '2080', text: 'Kompositfüllung, zweiflächig (Adhäsivtechnik)', points: 764 },
  { kind: 'goz', code: '2100', text: 'Kompositfüllung, dreiflächig (Adhäsivtechnik)', points: 953 },
  { kind: 'goz', code: '2410', text: 'Aufbereitung eines Wurzelkanals', points: 392 },
  { kind: 'goz', code: '3000', text: 'Entfernung eines einwurzeligen Zahnes', points: 110 },
  { kind: 'goz', code: '3010', text: 'Entfernung eines mehrwurzeligen Zahnes', points: 150 },
  { kind: 'goz', code: '4050', text: 'Entfernung harter und weicher Beläge, einwurzelig', points: 10 },
  { kind: 'goz', code: '4055', text: 'Entfernung harter und weicher Beläge, mehrwurzelig', points: 13 },
  { kind: 'goz', code: '5000', text: 'Vollkrone (Tangentialpräparation)', points: 1322 },
  { kind: 'goz', code: '9010', text: 'Implantatinsertion, je Implantat', points: 1545 },
];

function feeCents(kind, points, factor, count) {
  return Math.round(points * POINT_VALUE[kind] * factor) * count;
}

/**
 * Validiert Rechnungspositionen und berechnet Beträge serverseitig neu.
 * Clientseitig übermittelte Beträge für GOZ/GOÄ werden ignoriert.
 */
function buildInvoice(input) {
  const errors = [];
  const src = input && typeof input === 'object' ? input : {};
  const date = isValidDate(src.date) ? src.date : new Date().toISOString().slice(0, 10);
  const rawItems = Array.isArray(src.items) ? src.items.slice(0, 60) : [];
  const items = [];

  rawItems.forEach((it, i) => {
    const n = i + 1;
    const kind = ['goz', 'goae', 'frei'].includes(it.kind) ? it.kind : 'frei';
    const count = Math.max(1, Math.min(99, parseInt(it.count, 10) || 1));
    const item = {
      kind,
      code: cleanText(it.code, 12),
      text: cleanText(it.text, 200),
      tooth: cleanText(it.tooth, 20),
      date: isValidDate(it.date) ? it.date : date,
      count,
    };
    if (!item.text) errors.push(`Position ${n}: Leistungsbeschreibung fehlt`);
    if (kind === 'frei') {
      const amount = Math.round(Number(String(it.unitEuro).replace(',', '.')) * 100);
      if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) errors.push(`Position ${n}: ungültiger Betrag`);
      item.unitCents = Number.isFinite(amount) ? amount : 0;
      item.amountCents = item.unitCents * count;
    } else {
      const points = parseInt(it.points, 10);
      const factor = Math.round(Number(String(it.factor).replace(',', '.')) * 10) / 10;
      if (!Number.isInteger(points) || points <= 0 || points > 20000) errors.push(`Position ${n}: ungültige Punktzahl`);
      if (!Number.isFinite(factor) || factor < 1 || factor > MAX_FACTOR[kind]) errors.push(`Position ${n}: Steigerungsfaktor muss zwischen 1,0 und ${MAX_FACTOR[kind].toLocaleString('de-DE')} liegen`);
      item.points = points || 0;
      item.factor = factor || 1;
      item.justification = cleanText(it.justification, 300);
      if (factor > THRESHOLD_FACTOR && !item.justification) errors.push(`Position ${n}: Faktor über ${THRESHOLD_FACTOR.toLocaleString('de-DE')} erfordert eine Begründung (§ 5 Abs. 2 GOZ)`);
      item.amountCents = feeCents(kind, item.points, item.factor, count);
    }
    items.push(item);
  });

  if (items.length === 0) errors.push('Die Rechnung enthält keine Positionen.');
  const totalCents = items.reduce((s, it) => s + it.amountCents, 0);
  return {
    errors,
    invoice: {
      date,
      diagnosis: cleanText(src.diagnosis, 500),
      note: cleanText(src.note, 500),
      items,
    },
    totalCents,
  };
}

function buildPrescription(input) {
  const errors = [];
  const src = input && typeof input === 'object' ? input : {};
  const type = ['privat', 'gruen'].includes(src.type) ? src.type : 'privat';
  const items = (Array.isArray(src.items) ? src.items : []).slice(0, 3).map((it, i) => {
    const item = {
      drug: cleanText(it.drug, 160),
      strength: cleanText(it.strength, 60),
      quantity: cleanText(it.quantity, 60),
      dosage: cleanText(it.dosage, 200),
      autIdem: it.autIdem === true,
    };
    if (!item.drug) errors.push(`Verordnung ${i + 1}: Präparat fehlt`);
    return item;
  }).filter((it) => it.drug || it.dosage);
  if (items.length === 0) errors.push('Bitte mindestens ein Präparat angeben.');
  return {
    errors,
    prescription: {
      type,
      date: isValidDate(src.date) ? src.date : new Date().toISOString().slice(0, 10),
      items,
      note: cleanText(src.note, 400),
    },
  };
}

module.exports = { CATALOG, POINT_VALUE, THRESHOLD_FACTOR, MAX_FACTOR, buildInvoice, buildPrescription, feeCents };
