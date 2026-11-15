'use strict';

/**
 * Zentrale Felddefinition für Patientendaten.
 * Wird serverseitig zur Validierung genutzt und an das Frontend ausgeliefert,
 * damit Anmeldeformular und Bearbeitungsmaske im Praxisbereich identisch sind.
 *
 * Feldtypen: text | textarea | email | tel | date | enum | bool
 * risk: true  -> wird im Praxisbereich als medizinischer Warnhinweis hervorgehoben
 * span: 1|2   -> Spaltenbreite im Formular-Raster
 */
const PATIENT_SCHEMA = [
  {
    key: 'personal',
    label: 'Persönliche Daten',
    intro: 'Ihre Kontaktdaten benötigen wir für die Terminvergabe und die Abrechnung.',
    fields: {
      anrede: { label: 'Anrede', type: 'enum', options: ['Frau', 'Herr', 'Divers', 'Keine Angabe'], required: true },
      titel: { label: 'Titel', type: 'text', max: 30 },
      vorname: { label: 'Vorname', type: 'text', max: 80, required: true },
      nachname: { label: 'Nachname', type: 'text', max: 80, required: true },
      geburtsdatum: { label: 'Geburtsdatum', type: 'date', required: true, past: true },
      beruf: { label: 'Beruf', type: 'text', max: 80 },
      strasse: { label: 'Straße und Hausnummer', type: 'text', max: 120, required: true, span: 2 },
      plz: { label: 'PLZ', type: 'text', max: 10, required: true, pattern: '^[0-9]{4,5}$', patternHint: '4–5 Ziffern' },
      ort: { label: 'Ort', type: 'text', max: 80, required: true },
      telefon: { label: 'Telefon / Mobil', type: 'tel', max: 40, required: true },
      email: { label: 'E-Mail', type: 'email', max: 120 },
    },
  },
  {
    key: 'insurance',
    label: 'Versicherung',
    intro: 'Angaben zu Ihrer Kranken- bzw. Zusatzversicherung.',
    fields: {
      art: { label: 'Versicherungsart', type: 'enum', options: ['gesetzlich', 'privat', 'selbstzahler'], optionLabels: ['Gesetzlich versichert', 'Privat versichert', 'Selbstzahler'], required: true, span: 2 },
      kasse: { label: 'Krankenkasse / Versicherung', type: 'text', max: 120 },
      versichertennummer: { label: 'Versichertennummer', type: 'text', max: 30 },
      hauptversicherter: { label: 'Hauptversicherte Person', type: 'enum', options: ['selbst', 'andere'], optionLabels: ['Ich selbst', 'Eine andere Person (z. B. Elternteil)'] },
      hauptversicherter_name: { label: 'Name der hauptversicherten Person', type: 'text', max: 120 },
      zusatzversicherung: { label: 'Zahnzusatzversicherung (falls vorhanden)', type: 'text', max: 120, span: 2 },
    },
  },
  {
    key: 'anamnesis',
    label: 'Gesundheitsfragebogen',
    intro: 'Ihre Angaben helfen uns, Sie sicher zu behandeln. Bitte kreuzen Sie alles Zutreffende an. Die Daten werden verschlüsselt gespeichert und unterliegen der ärztlichen Schweigepflicht.',
    fields: {
      grund: { label: 'Grund Ihres Besuchs / aktuelle Beschwerden', type: 'textarea', max: 1000, span: 2 },
      hausarzt: { label: 'Hausarzt / Hausärztin', type: 'text', max: 120 },
      letzte_behandlung: { label: 'Letzter Zahnarztbesuch (ca.)', type: 'text', max: 60 },
      herz_kreislauf: { label: 'Herz-Kreislauf-Erkrankung', type: 'bool', risk: true, group: 'Erkrankungen' },
      bluthochdruck: { label: 'Bluthochdruck', type: 'bool', risk: true, group: 'Erkrankungen' },
      herzschrittmacher: { label: 'Herzschrittmacher / Defibrillator', type: 'bool', risk: true, group: 'Erkrankungen' },
      endokarditis: { label: 'Herzklappenersatz / Endokarditis-Risiko', type: 'bool', risk: true, group: 'Erkrankungen' },
      diabetes: { label: 'Diabetes', type: 'bool', risk: true, group: 'Erkrankungen' },
      blutgerinnung: { label: 'Blutgerinnungsstörung', type: 'bool', risk: true, group: 'Erkrankungen' },
      asthma: { label: 'Asthma / Lungenerkrankung', type: 'bool', risk: true, group: 'Erkrankungen' },
      epilepsie: { label: 'Epilepsie / Krampfanfälle', type: 'bool', risk: true, group: 'Erkrankungen' },
      schilddruese: { label: 'Schilddrüsenerkrankung', type: 'bool', risk: true, group: 'Erkrankungen' },
      osteoporose: { label: 'Osteoporose / Bisphosphonat-Therapie', type: 'bool', risk: true, group: 'Erkrankungen' },
      infektion: { label: 'Infektionskrankheit (z. B. Hepatitis, HIV, Tbc)', type: 'bool', risk: true, group: 'Erkrankungen' },
      nieren_leber: { label: 'Nieren- oder Lebererkrankung', type: 'bool', risk: true, group: 'Erkrankungen' },
      krebs: { label: 'Tumorerkrankung / Strahlen- oder Chemotherapie', type: 'bool', risk: true, group: 'Erkrankungen' },
      rheuma: { label: 'Rheuma / Autoimmunerkrankung', type: 'bool', risk: true, group: 'Erkrankungen' },
      weitere_erkrankungen: { label: 'Weitere Erkrankungen / Operationen', type: 'textarea', max: 1000, span: 2 },
      blutverduenner: { label: 'Ich nehme blutverdünnende Medikamente ein', type: 'bool', risk: true, group: 'Medikamente', span: 2 },
      medikamente: { label: 'Regelmäßig eingenommene Medikamente (Name, Dosierung)', type: 'textarea', max: 1000, span: 2 },
      allergie_penicillin: { label: 'Penicillin / Antibiotika', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergie_lokalanaesthesie: { label: 'Betäubungsmittel (Lokalanästhesie)', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergie_latex: { label: 'Latex', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergie_jod: { label: 'Jod / Kontrastmittel', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergie_metalle: { label: 'Metalle (z. B. Nickel)', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergie_schmerzmittel: { label: 'Schmerzmittel (z. B. ASS, Ibuprofen)', type: 'bool', risk: true, group: 'Allergien & Unverträglichkeiten' },
      allergien_sonstige: { label: 'Sonstige Allergien', type: 'textarea', max: 600, span: 2 },
      schwanger: { label: 'Schwangerschaft', type: 'enum', options: ['nicht zutreffend', 'nein', 'ja', 'unsicher'], riskValues: ['ja', 'unsicher'] },
      raucher: { label: 'Rauchen Sie?', type: 'enum', options: ['nein', 'gelegentlich', 'ja'] },
      zahnarztangst: { label: 'Haben Sie Angst vor der Behandlung?', type: 'enum', options: ['keine', 'etwas', 'deutlich', 'stark'], riskValues: ['stark'] },
    },
  },
  {
    key: 'appointment',
    label: 'Terminwunsch',
    intro: 'Optional: Teilen Sie uns mit, wann Sie am besten Zeit haben. Wir melden uns zur Bestätigung.',
    fields: {
      wunschzeit: { label: 'Bevorzugte Zeit', type: 'enum', options: ['egal', 'vormittags', 'nachmittags', 'abends'], optionLabels: ['Egal', 'Vormittags', 'Nachmittags', 'Abends (Di & Do)'] },
      kontaktweg: { label: 'Bevorzugter Kontaktweg', type: 'enum', options: ['telefon', 'email'], optionLabels: ['Telefon', 'E-Mail'] },
      bemerkung: { label: 'Bemerkung', type: 'textarea', max: 1000, span: 2 },
    },
  },
];

const CONSENT_FIELDS = {
  datenschutz: { label: 'Ich habe die Datenschutzhinweise gelesen und willige in die Verarbeitung meiner Gesundheitsdaten zum Zweck der Behandlung und Abrechnung ein (Art. 9 Abs. 2 lit. a DSGVO).', required: true },
  richtigkeit: { label: 'Ich versichere, dass meine Angaben vollständig und richtig sind. Änderungen meines Gesundheitszustands teile ich der Praxis mit.', required: true },
  recall: { label: 'Ich möchte an Vorsorge- und Prophylaxetermine erinnert werden (jederzeit widerrufbar).', required: false },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SIGNATURE_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

function cleanText(v, max) {
  if (v === undefined || v === null) return '';
  // Steuerzeichen entfernen (außer Zeilenumbruch / Tab)
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

function isValidDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Validiert und normalisiert Patientendaten. Unbekannte Felder werden verworfen.
 * @returns {{data: object, errors: string[]}}
 */
function sanitizePatient(input) {
  const data = {};
  const errors = [];
  const src = input && typeof input === 'object' ? input : {};

  for (const section of PATIENT_SCHEMA) {
    const sIn = src[section.key] && typeof src[section.key] === 'object' ? src[section.key] : {};
    const out = {};
    for (const [name, f] of Object.entries(section.fields)) {
      const raw = sIn[name];
      let val;
      switch (f.type) {
        case 'bool':
          val = raw === true || raw === 'true' || raw === 'on' || raw === 1;
          break;
        case 'enum':
          val = f.options.includes(raw) ? raw : '';
          break;
        case 'date': {
          const s = cleanText(raw, 10);
          if (s && !isValidDate(s)) errors.push(`${f.label}: ungültiges Datum`);
          else if (s && f.past && s > new Date().toISOString().slice(0, 10)) errors.push(`${f.label}: darf nicht in der Zukunft liegen`);
          val = isValidDate(s) ? s : '';
          break;
        }
        case 'email': {
          const s = cleanText(raw, f.max || 120).toLowerCase();
          if (s && !EMAIL_RE.test(s)) errors.push(`${f.label}: ungültige E-Mail-Adresse`);
          val = s;
          break;
        }
        case 'textarea':
          val = cleanText(raw, f.max || 2000);
          break;
        default:
          val = cleanText(raw, f.max || 200);
      }
      if (f.pattern && val && !new RegExp(f.pattern).test(val)) errors.push(`${f.label}: ${f.patternHint || 'ungültiges Format'}`);
      if (f.required && (val === '' || val === false)) errors.push(`${f.label} ist ein Pflichtfeld`);
      out[name] = val;
    }
    data[section.key] = out;
  }
  return { data, errors };
}

function sanitizeConsent(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  const errors = [];
  for (const [name, f] of Object.entries(CONSENT_FIELDS)) {
    out[name] = src[name] === true || src[name] === 'true' || src[name] === 'on';
    if (f.required && !out[name]) errors.push('Bitte bestätigen Sie: ' + f.label.split('(')[0].trim());
  }
  const sig = typeof src.signature === 'string' ? src.signature : '';
  if (!sig || !SIGNATURE_RE.test(sig) || sig.length > 250_000) errors.push('Bitte unterschreiben Sie das Formular.');
  else out.signature = sig;
  out.signedAt = new Date().toISOString();
  return { data: out, errors };
}

/** Liefert medizinische Warnhinweise für die Praxisansicht. */
function riskFlags(patientData) {
  const flags = [];
  for (const section of PATIENT_SCHEMA) {
    const s = patientData[section.key] || {};
    for (const [name, f] of Object.entries(section.fields)) {
      if (f.risk && s[name] === true) flags.push(f.label);
      if (f.riskValues && f.riskValues.includes(s[name])) flags.push(`${f.label}: ${s[name]}`);
    }
  }
  return flags;
}

module.exports = { PATIENT_SCHEMA, CONSENT_FIELDS, sanitizePatient, sanitizeConsent, riskFlags, cleanText, isValidDate };
