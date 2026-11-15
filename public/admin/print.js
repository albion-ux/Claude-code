'use strict';

/* Druckansicht für Rechnungen (GOZ-konforme Angaben) und Rezepte. */
(async () => {
  const { el, formatDate } = window.PraxisForms;
  const doc = document.getElementById('doc');
  document.getElementById('print-btn').addEventListener('click', () => window.print());
  document.getElementById('close-btn').addEventListener('click', () => window.close());

  const q = new URLSearchParams(location.search);
  const type = q.get('type');
  const id = Number(q.get('id'));
  const euro = (c) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const num = (n, d = 1) => Number(n).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

  let data;
  try {
    const res = await fetch(`/api/${type === 'rx' ? 'prescriptions' : 'invoices'}/${id}`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Fehler');
    data = await res.json();
  } catch (e) {
    doc.innerHTML = '';
    doc.append(el('div', { class: 'container' }, el('div', { class: 'alert alert-error', text: `Dokument konnte nicht geladen werden: ${e.message}` })));
    return;
  }

  const P = data.praxis;
  const pers = data.patient.personal;
  const fullName = `${pers.anrede && pers.anrede !== 'Keine Angabe' && pers.anrede !== 'Divers' ? pers.anrede + ' ' : ''}${pers.titel ? pers.titel + ' ' : ''}${pers.vorname} ${pers.nachname}`;

  const letterhead = () => el('div', { class: 'letterhead' },
    el('div', {}, el('div', { class: 'pname', text: P.name }), el('div', { text: `${P.zahnarzt} · ${P.fachgebiet}` })),
    el('div', { class: 'small', }, P.strasse, el('br'), `${P.plz} ${P.ort}`, el('br'), `Tel. ${P.telefon}`, el('br'), P.email));

  const address = (infoRows) => el('div', { class: 'addr-block' },
    el('div', {},
      el('div', { class: 'sender-line', text: `${P.name} · ${P.strasse} · ${P.plz} ${P.ort}` }),
      el('div', {}, fullName, el('br'), pers.strasse, el('br'), `${pers.plz} ${pers.ort}`)),
    el('table', { class: 'info-table' }, el('tbody', {}, infoRows.map(([k, v]) => el('tr', {}, el('td', { text: k }), el('td', { text: v }))))));

  const footer = () => el('div', { class: 'footer' },
    el('span', { text: `${P.name} · ${P.strasse} · ${P.plz} ${P.ort}` }),
    el('span', { text: `${P.bank} · IBAN ${P.iban} · BIC ${P.bic}` }));

  doc.innerHTML = '';
  if (type === 'rx') renderRx(); else renderInvoice();

  function renderInvoice() {
    document.title = `Rechnung ${data.number}`;
    const due = new Date(data.date); due.setDate(due.getDate() + (P.zahlungsziel_tage || 30));
    const sheet = el('div', { class: 'sheet' });
    if (data.status === 'storniert') sheet.append(el('div', { class: 'watermark', text: 'STORNIERT' }));
    sheet.append(letterhead(), address([
      ['Rechnungs-Nr.', data.number], ['Rechnungsdatum', formatDate(data.date)], ['Patienten-Nr.', data.patient.patientNo],
      ['Geburtsdatum', formatDate(pers.geburtsdatum)], ['Versicherung', data.patient.insurance.kasse || data.patient.insurance.art || '–'],
    ]));
    sheet.append(el('h1', { text: 'Liquidation nach GOZ / GOÄ' }));
    sheet.append(el('p', {}, `Behandelte Person: ${pers.vorname} ${pers.nachname}, geb. ${formatDate(pers.geburtsdatum)}`, data.diagnosis ? el('br') : null, data.diagnosis ? `Diagnose: ${data.diagnosis}` : null));

    const tbody = el('tbody');
    data.items.forEach((it) => {
      tbody.append(el('tr', {},
        el('td', { text: formatDate(it.date) }), el('td', { text: it.tooth || '' }),
        el('td', { text: it.kind === 'frei' ? (it.code || '–') : `${it.kind === 'goae' ? 'GOÄ ' : ''}${it.code}` }),
        el('td', {}, it.text, it.justification ? el('div', { class: 'small', text: `Begründung: ${it.justification}` }) : null),
        el('td', { class: 'num', text: String(it.count) }),
        el('td', { class: 'num', text: it.kind === 'frei' ? '' : num(it.factor) }),
        el('td', { class: 'num', text: euro(it.amountCents) })));
    });
    sheet.append(el('table', { class: 'lines' },
      el('thead', {}, el('tr', {}, ['Datum', 'Zahn', 'Gebühr-Nr.', 'Leistung', 'Anz.', 'Faktor', 'Betrag'].map((t, i) => el('th', { class: i >= 4 ? 'num' : '', text: t })))), tbody));

    const honorar = data.items.filter((i) => i.kind !== 'frei').reduce((s, i) => s + i.amountCents, 0);
    const auslagen = data.totalCents - honorar;
    sheet.append(el('div', { class: 'sum' }, el('table', {}, el('tbody', {},
      el('tr', {}, el('td', { text: 'Honorar (GOZ/GOÄ)' }), el('td', { class: 'num', text: euro(honorar) })),
      auslagen ? el('tr', {}, el('td', { text: 'Material- & Laborkosten' }), el('td', { class: 'num', text: euro(auslagen) })) : null,
      el('tr', { class: 'grand' }, el('td', { text: 'Rechnungsbetrag' }), el('td', { class: 'num', text: euro(data.totalCents) }))))));

    sheet.append(el('p', {}, el('br'),
      `Bitte überweisen Sie den Rechnungsbetrag bis zum ${due.toLocaleDateString('de-DE')} unter Angabe der Rechnungsnummer ${data.number}.`, el('br'),
      'Zahnärztliche Heilbehandlungen sind gemäß § 4 Nr. 14 UStG von der Umsatzsteuer befreit.'));
    if (data.note) sheet.append(el('p', { text: data.note }));
    sheet.append(el('p', { text: 'Mit freundlichen Grüßen' }), el('p', { text: P.zahnarzt }), footer());
    doc.append(sheet);
  }

  function renderRx() {
    document.title = `Rezept ${data.number}`;
    const sheet = el('div', { class: 'sheet rx-sheet' });
    sheet.append(letterhead());
    const isPriv = data.type === 'privat';
    sheet.append(el('div', { class: 'rx-box' },
      el('div', { class: 'addr-block' },
        el('div', {},
          el('strong', { text: isPriv ? 'Privatrezept' : 'Grünes Rezept – Empfehlung' }), el('br'),
          `${pers.nachname}, ${pers.vorname}`, el('br'), `geb. ${formatDate(pers.geburtsdatum)}`, el('br'),
          `${pers.strasse}, ${pers.plz} ${pers.ort}`, el('br'),
          `Kostenträger: ${data.patient.insurance.kasse || (data.patient.insurance.art === 'selbstzahler' ? 'Selbstzahler' : '–')}`),
        el('table', { class: 'info-table' }, el('tbody', {},
          el('tr', {}, el('td', { text: 'Datum' }), el('td', { text: formatDate(data.date) })),
          el('tr', {}, el('td', { text: 'Rezept-Nr.' }), el('td', { text: data.number })),
          el('tr', {}, el('td', { text: 'Patienten-Nr.' }), el('td', { text: data.patient.patientNo }))))),
      el('div', { class: 'rx', text: 'Rp.' }),
      data.items.map((it) => el('div', { class: 'rx-item' },
        el('strong', { text: `${it.drug}${it.strength ? ' ' + it.strength : ''}` }), it.quantity ? ` · ${it.quantity}` : '', it.autIdem ? ' · aut idem' : '',
        it.dosage ? el('div', { text: `S: ${it.dosage}` }) : null)),
      data.note ? el('p', {}, el('br'), el('em', { text: data.note })) : null,
      el('div', { class: 'stamp' }, el('div', {}, `${P.zahnarzt}`, el('br'), 'Unterschrift / Praxisstempel'))));
    if (!isPriv) sheet.append(el('p', { class: 'small', text: 'Das grüne Rezept ist eine ärztliche Empfehlung für nicht verschreibungspflichtige Arzneimittel. Die Kosten sind in der Regel selbst zu tragen.' }));
    doc.append(sheet);
  }
})();
