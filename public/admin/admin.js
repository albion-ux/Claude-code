'use strict';

/* Praxisbereich – Single-Page-App (Hash-Routing).
   Alle Daten werden ausschließlich per DOM-API (textContent) eingefügt -> kein XSS über Patientendaten. */
(() => {
  const { el, renderSection, collect, validate, displayValue, formatDate } = window.PraxisForms;
  const $ = (s, r = document) => r.querySelector(s);
  const main = () => $('#main');
  const euro = (c) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const ROLE_LABEL = { admin: 'Administration', arzt: 'Zahnarzt/Zahnärztin', empfang: 'Empfang' };
  const INS_LABEL = { gesetzlich: 'GKV', privat: 'PKV', selbstzahler: 'Selbstzahler' };
  const STATUS_BADGE = { neu: 'badge-new', aktiv: 'badge-ok', archiviert: 'badge-muted', offen: 'badge-info', bezahlt: 'badge-ok', storniert: 'badge-muted' };

  let me = null;
  let schema = null;

  // ------------------------------------------------------------------ API
  async function api(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'praxis-app' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/auth/login') { showLogin(me ? 'Ihre Sitzung ist abgelaufen. Bitte erneut anmelden.' : ''); me = null; throw new Error('401'); }
    if (!res.ok) { const err = new Error(data.error || 'Fehler'); err.details = data.details; throw err; }
    return data;
  }

  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg; t.classList.toggle('error', !!isError); t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200);
  }

  const errorBox = (err) => el('div', { class: 'alert alert-error' }, el('strong', { text: err.message }), err.details ? el('ul', {}, err.details.map((d) => el('li', { text: d }))) : null);

  // ------------------------------------------------------------------ Login
  function showLogin(msg) {
    $('#app-view').classList.add('hidden');
    $('#login-view').classList.remove('hidden');
    const a = $('#login-alert'); a.innerHTML = '';
    if (msg) a.append(el('div', { class: 'alert alert-info', text: msg }));
    $('#lu').focus();
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      me = await api('/auth/login', { method: 'POST', body: { username: f.username.value, password: f.password.value } });
      f.reset();
      startApp();
    } catch (err) {
      if (err.message === '401') return;
      $('#login-alert').innerHTML = '';
      $('#login-alert').append(el('div', { class: 'alert alert-error', text: err.message }));
    }
  });

  $('#logout-btn').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    me = null; main().innerHTML = ''; showLogin('Sie wurden abgemeldet.');
  });

  $('#menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#sidebar').addEventListener('click', (e) => { if (e.target.closest('a')) $('#sidebar').classList.remove('open'); });

  async function startApp() {
    $('#login-view').classList.add('hidden');
    $('#app-view').classList.remove('hidden');
    $('#user-name').textContent = me.displayName;
    $('#user-role').textContent = ROLE_LABEL[me.role] || me.role;
    document.querySelectorAll('.admin-only').forEach((n) => n.classList.toggle('hidden', me.role !== 'admin'));
    if (!schema) schema = await api('/schema');
    route();
  }

  // ------------------------------------------------------------------ Router
  window.addEventListener('hashchange', () => me && route());

  async function route() {
    const h = location.hash.replace(/^#/, '') || '/';
    const m = h.match(/^\/patient\/(\d+)/);
    const nav = m ? 'patients' : { '/': 'patients', '/rechnungen': 'invoices', '/team': 'staff', '/protokoll': 'audit', '/konto': 'account' }[h] || 'patients';
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
    main().innerHTML = '';
    main().append(el('p', { class: 'muted', text: 'Lädt …' }));
    try {
      if (m) await viewPatient(Number(m[1]));
      else if (h === '/rechnungen') await viewInvoices();
      else if (h === '/team') await viewStaff();
      else if (h === '/protokoll') await viewAudit();
      else if (h === '/konto') viewAccount();
      else await viewPatients();
    } catch (err) {
      if (err.message === '401') return;
      main().innerHTML = ''; main().append(errorBox(err));
    }
    refreshNewCount();
  }

  async function refreshNewCount() {
    try {
      const s = await api('/stats');
      const c = $('#nav-new-count');
      c.textContent = s.newRegistrations; c.classList.toggle('hidden', !s.newRegistrations);
    } catch { /* ignore */ }
  }

  function page(title, ...actions) {
    main().innerHTML = '';
    const bar = el('div', { class: 'topbar' }, el('h1', { text: title }), el('div', { class: 'actions' }, ...actions));
    main().append(bar);
    return main();
  }

  // ------------------------------------------------------------------ Patientenliste
  async function viewPatients() {
    const [list, stats] = await Promise.all([api('/patients'), api('/stats')]);
    const root = page('Patienten', el('button', { class: 'btn btn-primary', text: '+ Patient anlegen', onclick: () => openPatientForm() }));

    root.append(el('div', { class: 'stats' },
      stat('Neue Online-Anmeldungen', stats.newRegistrations),
      stat('Aktive Patienten', stats.activePatients),
      stat('Offene Rechnungen', `${stats.openInvoices} · ${euro(stats.openAmountCents)}`),
      stat('Rezepte diesen Monat', stats.prescriptionsMonth)));

    const search = el('input', { class: 'input', type: 'search', placeholder: 'Name, Patienten-Nr. oder Telefon …', 'aria-label': 'Suche' });
    const filter = el('select', { class: 'input', 'aria-label': 'Status' },
      el('option', { value: '', text: 'Alle (ohne Archiv)' }), el('option', { value: 'neu', text: 'Neu (Online)' }),
      el('option', { value: 'aktiv', text: 'Aktiv' }), el('option', { value: 'archiviert', text: 'Archiviert' }));
    root.append(el('div', { class: 'toolbar' }, search, filter));

    const tbody = el('tbody');
    root.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['Nr.', 'Name', 'Geburtsdatum', 'Versicherung', 'Hinweise', 'Status', 'Angelegt'].map((t) => el('th', { text: t })))), tbody)));

    const render = () => {
      const q = search.value.trim().toLowerCase();
      const st = filter.value;
      tbody.innerHTML = '';
      const rows = list.filter((p) => (st ? p.status === st : p.status !== 'archiviert'))
        .filter((p) => !q || [p.name, p.patientNo, p.phone].join(' ').toLowerCase().includes(q));
      if (!rows.length) tbody.append(el('tr', {}, el('td', { colspan: 7, class: 'empty', text: list.length ? 'Keine Treffer.' : 'Noch keine Patienten. Neue Online-Anmeldungen erscheinen hier automatisch.' })));
      rows.forEach((p) => {
        tbody.append(el('tr', { class: 'clickable', tabindex: 0, onclick: () => { location.hash = `#/patient/${p.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/patient/${p.id}`; } },
          el('td', { text: p.patientNo }),
          el('td', {}, el('strong', { text: p.name })),
          el('td', { text: formatDate(p.birthDate) }),
          el('td', {}, el('span', { class: 'badge', text: INS_LABEL[p.insurance] || '–' })),
          el('td', {}, p.riskCount ? el('span', { class: 'badge badge-danger', text: `⚠ ${p.riskCount} Risiko` }) : '', p.openInvoices ? el('span', { class: 'badge badge-info', text: ` ${p.openInvoices} offen` }) : ''),
          el('td', {}, el('span', { class: `badge ${STATUS_BADGE[p.status]}`, text: p.status === 'neu' ? 'Neu · Online' : p.status })),
          el('td', { text: formatDate(p.createdAt) })));
      });
    };
    search.addEventListener('input', render);
    filter.addEventListener('change', render);
    render();
  }

  const stat = (label, value) => el('div', { class: 'card stat' }, el('div', { class: 'label', text: label }), el('div', { class: 'value', text: String(value) }));

  // ------------------------------------------------------------------ Patientendetail
  async function viewPatient(id) {
    const p = await api(`/patients/${id}`);
    const d = p.data;
    const name = `${d.personal.titel ? d.personal.titel + ' ' : ''}${d.personal.vorname} ${d.personal.nachname}`;
    const canRx = me.role === 'admin' || me.role === 'arzt';

    main().innerHTML = '';
    main().append(el('p', {}, el('a', { href: '#/', text: '← Alle Patienten' })));
    const statusSel = el('select', { class: 'input', 'aria-label': 'Status', onchange: async (e) => {
      try { await api(`/patients/${id}/status`, { method: 'PATCH', body: { status: e.target.value } }); toast('Status aktualisiert'); route(); } catch (err) { toast(err.message, true); }
    } }, ['neu', 'aktiv', 'archiviert'].map((s) => el('option', { value: s, selected: p.status === s, text: s === 'neu' ? 'Neu (Online)' : s[0].toUpperCase() + s.slice(1) })));

    main().append(el('div', { class: 'patient-head' },
      el('div', {},
        el('h1', { text: name }),
        el('div', { class: 'meta' },
          el('span', { text: p.patientNo }), '·', el('span', { text: `geb. ${formatDate(d.personal.geburtsdatum)} (${age(d.personal.geburtsdatum)} J.)` }), '·',
          el('span', { class: 'badge', text: INS_LABEL[d.insurance.art] || '–' }),
          p.source === 'online' ? el('span', { class: 'badge badge-info', text: 'Online-Anmeldung' }) : null)),
      el('div', { class: 'actions' },
        statusSel,
        el('button', { class: 'btn btn-ghost btn-sm', text: 'Bearbeiten', onclick: () => openPatientForm(p) }),
        el('button', { class: 'btn btn-primary btn-sm', text: '+ Rechnung', onclick: () => openInvoiceForm(p) }),
        canRx ? el('button', { class: 'btn btn-primary btn-sm', text: '+ Rezept', onclick: () => openRxForm(p) }) : null)));

    if (p.risks.length) {
      main().append(el('div', { class: 'risk-panel', role: 'note' },
        el('h3', { text: '⚠ Medizinische Warnhinweise (Anamnese)' }),
        el('div', { class: 'chips' }, p.risks.map((r) => el('span', { text: r })))));
    }

    const tabs = [['stamm', 'Stammdaten'], ['anamnese', 'Anamnese'], ['rechnungen', 'Rechnungen'], ['rezepte', 'Rezepte'], ['dsgvo', 'Einwilligung & DSGVO']];
    const tabBar = el('div', { class: 'tabs', role: 'tablist' });
    const panel = el('div', { class: 'card' });
    main().append(tabBar, panel);
    const activate = async (key) => {
      [...tabBar.children].forEach((b) => { b.classList.toggle('active', b.dataset.k === key); b.setAttribute('aria-selected', b.dataset.k === key); });
      panel.innerHTML = '';
      if (key === 'stamm') panel.append(kvSection(schema.sections[0], d.personal), el('hr'), kvSection(schema.sections[1], d.insurance), el('hr'), kvSection(schema.sections[3], d.appointment));
      if (key === 'anamnese') panel.append(kvSection(schema.sections[2], d.anamnesis, true));
      if (key === 'rechnungen') await invoicesTab(p, panel);
      if (key === 'rezepte') await rxTab(p, panel, canRx);
      if (key === 'dsgvo') dsgvoTab(p, panel);
    };
    tabs.forEach(([k, label]) => tabBar.append(el('button', { class: 'tab', role: 'tab', 'data-k': k, text: label, onclick: () => activate(k) })));
    activate(sessionStorage.getItem('tab') || 'stamm');
    sessionStorage.removeItem('tab');
  }

  function age(iso) {
    if (!iso) return '?';
    const b = new Date(iso); const n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
    return a;
  }

  function kvSection(section, values = {}, highlight) {
    const dl = el('dl', { class: 'kv' });
    for (const [name, f] of Object.entries(section.fields)) {
      const v = values[name];
      if (f.type === 'bool' && !v) continue;
      const risky = highlight && ((f.risk && v === true) || (f.riskValues && f.riskValues.includes(v)));
      dl.append(el('dt', { text: f.label }), el('dd', { class: risky ? 'yes' : '', text: displayValue(f, v) }));
    }
    if (highlight) {
      const noneChecked = Object.entries(section.fields).filter(([, f]) => f.type === 'bool').every(([n]) => !values[n]);
      if (noneChecked) dl.prepend(el('dt', { text: 'Erkrankungen / Allergien' }), el('dd', { text: 'Keine angegeben' }));
    }
    return el('div', {}, el('h3', { text: section.label }), dl);
  }

  async function invoicesTab(p, panel) {
    const list = await api(`/patients/${p.id}/invoices`);
    panel.append(el('div', { class: 'toolbar' }, el('h3', { text: 'Rechnungen' }), el('span', { class: 'spacer' }), el('button', { class: 'btn btn-primary btn-sm', text: '+ Neue Rechnung', onclick: () => openInvoiceForm(p) })));
    if (p.data.insurance.art === 'gesetzlich') panel.append(el('div', { class: 'alert alert-info', text: 'Gesetzlich versichert: Kassenleistungen werden über die KZV abgerechnet. Hier nur Privatleistungen (z. B. PZR, Mehrkostenvereinbarung) in Rechnung stellen.' }));
    panel.append(invoiceTable(list, false));
  }

  function invoiceTable(list, withPatient) {
    if (!list.length) return el('div', { class: 'empty', text: 'Noch keine Rechnungen.' });
    const tbody = el('tbody');
    list.forEach((r) => {
      const sel = el('select', { class: 'input', 'aria-label': 'Status', disabled: r.status === 'storniert', onchange: async (e) => {
        if (e.target.value === 'storniert' && !confirm(`Rechnung ${r.number} wirklich stornieren? Dies kann nicht rückgängig gemacht werden.`)) { e.target.value = r.status; return; }
        try { await api(`/invoices/${r.id}/status`, { method: 'PATCH', body: { status: e.target.value } }); r.status = e.target.value; toast('Rechnungsstatus gespeichert'); if (r.status === 'storniert') e.target.disabled = true; } catch (err) { toast(err.message, true); e.target.value = r.status; }
      } }, ['offen', 'bezahlt', 'storniert'].map((s) => el('option', { value: s, selected: r.status === s, text: s })));
      tbody.append(el('tr', {},
        el('td', {}, el('strong', { text: r.number })),
        withPatient ? el('td', {}, el('a', { href: `#/patient/${r.patientId}`, text: r.patientName })) : null,
        el('td', { text: formatDate(r.date) }),
        el('td', { class: 'num', text: euro(r.totalCents) }),
        el('td', {}, sel),
        el('td', {}, el('a', { class: 'btn btn-ghost btn-sm', href: `/admin/print.html?type=invoice&id=${r.id}`, target: '_blank', text: 'Drucken / PDF' }))));
    });
    return el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, ['Nr.', withPatient ? 'Patient' : null, 'Datum', 'Betrag', 'Status', ''].filter((x) => x !== null).map((t) => el('th', { text: t, class: t === 'Betrag' ? 'num' : '' })))), tbody));
  }

  async function rxTab(p, panel, canRx) {
    const list = await api(`/patients/${p.id}/prescriptions`);
    panel.append(el('div', { class: 'toolbar' }, el('h3', { text: 'Rezepte' }), canRx ? el('button', { class: 'btn btn-primary btn-sm', text: '+ Neues Rezept', onclick: () => openRxForm(p) }) : el('span', { class: 'muted small', text: 'Nur Zahnärzt:innen können Rezepte ausstellen.' })));
    if (!list.length) { panel.append(el('div', { class: 'empty', text: 'Noch keine Rezepte.' })); return; }
    const tbody = el('tbody');
    list.forEach((r) => tbody.append(el('tr', {},
      el('td', {}, el('strong', { text: r.number })), el('td', { text: formatDate(r.date) }),
      el('td', {}, el('span', { class: 'badge', text: r.type === 'privat' ? 'Privatrezept' : 'Grünes Rezept' })),
      el('td', { text: r.drugs.join(', ') }),
      el('td', {}, el('a', { class: 'btn btn-ghost btn-sm', href: `/admin/print.html?type=rx&id=${r.id}`, target: '_blank', text: 'Drucken' })))));
    panel.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ['Nr.', 'Datum', 'Art', 'Präparate', ''].map((t) => el('th', { text: t })))), tbody)));
  }

  function dsgvoTab(p, panel) {
    const c = p.consent;
    panel.append(el('h3', { text: 'Einwilligungen' }));
    if (c) {
      const dl = el('dl', { class: 'kv' });
      for (const [name, f] of Object.entries(schema.consent)) dl.append(el('dt', { text: f.label.split('(')[0].trim() }), el('dd', { text: c[name] ? '✔ erteilt' : '✘ nicht erteilt' }));
      dl.append(el('dt', { text: 'Unterschrieben am' }), el('dd', { text: new Date(c.signedAt).toLocaleString('de-DE') }));
      panel.append(dl);
      if (c.signature) panel.append(el('p', {}, el('br'), el('img', { class: 'sig-preview', src: c.signature, alt: 'Unterschrift des Patienten' })));
    } else panel.append(el('p', { class: 'muted', text: 'In der Praxis angelegt – Einwilligung in Papierform.' }));
    panel.append(el('hr'), el('h3', { text: 'Betroffenenrechte' }));
    const acts = el('div', { class: 'actions' });
    if (me.role !== 'empfang') acts.append(el('a', { class: 'btn btn-ghost btn-sm', href: `/api/patients/${p.id}/export`, text: 'Datenauskunft exportieren (Art. 15 DSGVO)' }));
    if (me.role === 'admin') acts.append(el('button', { class: 'btn btn-danger btn-sm', text: 'Patient endgültig löschen', onclick: async () => {
      const conf = prompt(`Achtung: Gesetzliche Aufbewahrungsfristen (i. d. R. 10 Jahre, § 630f BGB) beachten!\n\nZum endgültigen Löschen inkl. Rechnungen und Rezepten die Patientennummer eingeben: ${p.patientNo}`);
      if (conf === null) return;
      try { await api(`/patients/${p.id}`, { method: 'DELETE', body: { confirm: conf.trim() } }); toast('Patient gelöscht'); location.hash = '#/'; } catch (err) { toast(err.message, true); }
    } }));
    panel.append(acts, el('p', { class: 'muted small', text: `Angelegt: ${new Date(p.createdAt + 'Z').toLocaleString('de-DE')} · Zuletzt geändert: ${new Date(p.updatedAt + 'Z').toLocaleString('de-DE')}` }));
  }

  // ------------------------------------------------------------------ Modal-Helfer
  function modal(title, body, onSave, saveLabel = 'Speichern') {
    const dlg = $('#modal');
    dlg.innerHTML = '';
    const alertBox = el('div', { role: 'alert' });
    const save = el('button', { class: 'btn btn-primary', type: 'submit', text: saveLabel });
    const form = el('form', { method: 'dialog', novalidate: true },
      el('div', { class: 'modal-head' }, el('h2', { text: title }), el('button', { type: 'button', class: 'close-x', 'aria-label': 'Schließen', text: '×', onclick: () => dlg.close() })),
      el('div', { class: 'modal-body' }, alertBox, body),
      el('div', { class: 'modal-foot' }, el('button', { type: 'button', class: 'btn btn-ghost', text: 'Abbrechen', onclick: () => dlg.close() }), save));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      alertBox.innerHTML = '';
      save.disabled = true;
      try { await onSave(form); dlg.close(); } catch (err) { if (err.message !== '401') { alertBox.append(errorBox(err)); dlg.querySelector('.modal-body').scrollTop = 0; } } finally { save.disabled = false; }
    });
    dlg.append(form);
    dlg.showModal();
    return form;
  }

  // ------------------------------------------------------------------ Patient anlegen/bearbeiten
  function openPatientForm(p) {
    const body = el('div');
    schema.sections.forEach((s) => body.append(el('h3', { text: s.label }), renderSection(s, p ? p.data[s.key] : {}, 'm-' + s.key), el('br')));
    modal(p ? 'Patientendaten bearbeiten' : 'Neuen Patienten anlegen', body, async (form) => {
      const data = {}; const errs = [];
      schema.sections.forEach((s) => { data[s.key] = collect(form, s, 'm-' + s.key); errs.push(...validate(form, s, data[s.key], 'm-' + s.key)); });
      if (errs.length) { const e = new Error('Bitte prüfen Sie die Angaben.'); e.details = errs; throw e; }
      if (p) { await api(`/patients/${p.id}`, { method: 'PUT', body: { patient: data } }); toast('Gespeichert'); route(); } else {
        const r = await api('/patients', { method: 'POST', body: { patient: data } });
        toast(`Patient ${r.patientNo} angelegt`); location.hash = `#/patient/${r.id}`;
      }
    });
  }

  // ------------------------------------------------------------------ Rechnung erstellen
  let catalogCache = null;
  async function openInvoiceForm(p) {
    if (!catalogCache) catalogCache = await api('/billing/catalog');
    const { catalog, pointValue, threshold } = catalogCache;
    const today = new Date().toISOString().slice(0, 10);
    const tbody = el('tbody');
    const totalEl = el('strong', { text: euro(0) });

    const calc = (row) => {
      const kind = row.dataset.kind;
      const count = Math.max(1, parseInt(row.querySelector('[name=count]').value, 10) || 1);
      let cents = 0;
      if (kind === 'frei') cents = Math.round(Number(row.querySelector('[name=unitEuro]').value.replace(',', '.')) * 100) * count || 0;
      else {
        const pts = parseInt(row.querySelector('[name=points]').value, 10) || 0;
        const f = Math.round(Number(row.querySelector('[name=factor]').value.replace(',', '.')) * 10) / 10 || 0;
        cents = Math.round(pts * pointValue[kind] * f) * count;
        row.querySelector('[name=justification]').classList.toggle('hidden', !(f > threshold));
      }
      row.querySelector('.amount').textContent = euro(cents);
      return cents;
    };
    const recalc = () => { totalEl.textContent = euro([...tbody.children].reduce((s, r) => s + calc(r), 0)); };

    const addRow = (item) => {
      const kind = item.kind;
      const inp = (name, val, cls, extra = {}) => el('input', { class: 'input ' + (cls || ''), name, value: val ?? '', ...extra });
      const row = el('tr', { 'data-kind': kind },
        el('td', {}, inp('date', today, '', { type: 'date' })),
        el('td', { class: 'w-tooth' }, inp('tooth', '', '', { placeholder: 'z. B. 36', 'aria-label': 'Zahn' })),
        el('td', { class: 'w-code' }, inp('code', item.code, '', { 'aria-label': 'Ziffer', readonly: kind !== 'frei' })),
        el('td', {}, inp('text', item.text, '', { 'aria-label': 'Leistung' }),
          kind !== 'frei' ? inp('justification', '', 'hidden', { placeholder: `Begründung (Faktor > ${String(threshold).replace('.', ',')})`, 'aria-label': 'Begründung' }) : null),
        el('td', { class: 'w-n' }, inp('count', 1, '', { type: 'number', min: 1, max: 99, 'aria-label': 'Anzahl' })),
        kind === 'frei'
          ? el('td', { class: 'w-f' }, inp('unitEuro', '', '', { placeholder: '€', inputmode: 'decimal', 'aria-label': 'Einzelbetrag' }))
          : el('td', { class: 'w-f' }, inp('factor', '2,3', '', { inputmode: 'decimal', 'aria-label': 'Faktor' }), el('input', { type: 'hidden', name: 'points', value: item.points })),
        el('td', { class: 'num amount' }),
        el('td', {}, el('button', { type: 'button', class: 'close-x', 'aria-label': 'Position entfernen', text: '×', onclick: () => { row.remove(); recalc(); } })));
      tbody.append(row);
      recalc();
    };
    tbody.addEventListener('input', recalc);

    const picker = el('select', { class: 'input', 'aria-label': 'Leistung hinzufügen' },
      el('option', { value: '', text: '+ Leistung aus Katalog hinzufügen …' }),
      catalog.map((c, i) => el('option', { value: i, text: `${c.kind === 'goae' ? 'GOÄ' : 'GOZ'} ${c.code} – ${c.text} (${c.points} P.)` })));
    picker.addEventListener('change', () => { if (picker.value !== '') addRow(catalog[picker.value]); picker.value = ''; });

    const body = el('div', {},
      el('div', { class: 'form-grid' },
        el('div', { class: 'field' }, el('label', { text: 'Rechnungsdatum' }), el('input', { class: 'input', type: 'date', name: 'invDate', value: today })),
        el('div', { class: 'field' }, el('label', { text: 'Patient' }), el('input', { class: 'input', value: `${p.data.personal.vorname} ${p.data.personal.nachname} (${p.patientNo})`, readonly: true })),
        el('div', { class: 'field span-2' }, el('label', { text: 'Diagnose / Behandlungsanlass' }), el('input', { class: 'input', name: 'diagnosis', maxlength: 500 }))),
      el('br'),
      el('div', { class: 'toolbar' }, picker, el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: '+ Freie Position (Material/Labor)', onclick: () => addRow({ kind: 'frei', code: '', text: '' }) })),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data items-table' },
        el('thead', {}, el('tr', {}, ['Datum', 'Zahn', 'Ziffer', 'Leistung', 'Anz.', 'Faktor / €', 'Betrag', ''].map((t) => el('th', { text: t })))), tbody)),
      el('div', { class: 'total-row' }, el('span', { text: 'Gesamtbetrag:' }), totalEl),
      el('div', { class: 'field' }, el('label', { text: 'Hinweis auf der Rechnung (optional)' }), el('input', { class: 'input', name: 'note', maxlength: 500 })),
      el('p', { class: 'muted small', text: `Punktwerte: GOZ ${String(pointValue.goz).replace('.', ',')} ct, GOÄ ${String(pointValue.goae).replace('.', ',')} ct. Beträge werden serverseitig nachgerechnet. Katalog-Punktzahlen sind Beispielwerte – vor Produktivbetrieb prüfen.` }));

    modal('Neue Rechnung (GOZ/GOÄ)', body, async (form) => {
      const items = [...tbody.children].map((row) => {
        const v = (n) => row.querySelector(`[name=${n}]`)?.value;
        return { kind: row.dataset.kind, date: v('date'), tooth: v('tooth'), code: v('code'), text: v('text'), count: v('count'), factor: v('factor'), points: v('points'), unitEuro: v('unitEuro'), justification: v('justification') };
      });
      const r = await api(`/patients/${p.id}/invoices`, { method: 'POST', body: { date: form.invDate.value, diagnosis: form.diagnosis.value, note: form.note.value, items } });
      toast(`Rechnung ${r.number} erstellt`);
      window.open(`/admin/print.html?type=invoice&id=${r.id}`, '_blank');
      sessionStorage.setItem('tab', 'rechnungen'); route();
    }, 'Rechnung erstellen');
  }

  // ------------------------------------------------------------------ Rezept erstellen
  function openRxForm(p) {
    const allergy = p.risks.filter((r) => /allerg|Penicillin|Betäubung|Schmerzmittel|Latex|Jod|Metalle|Schwanger|Blutverdünn|Blutgerinnung|Nieren/i.test(r));
    const item = (i) => el('div', { class: 'card', 'data-item': i },
      el('div', { class: 'form-grid' },
        el('div', { class: 'field span-2' }, el('label', { text: `Präparat ${i + 1}${i === 0 ? ' *' : ''}` }), el('input', { class: 'input', name: 'drug', placeholder: 'z. B. Ibuprofen 600 mg Filmtabletten', maxlength: 160 })),
        el('div', { class: 'field' }, el('label', { text: 'Stärke' }), el('input', { class: 'input', name: 'strength', maxlength: 60 })),
        el('div', { class: 'field' }, el('label', { text: 'Menge / Packung' }), el('input', { class: 'input', name: 'quantity', placeholder: 'N1, 10 St.', maxlength: 60 })),
        el('div', { class: 'field span-2' }, el('label', { text: 'Dosierung / Anwendung' }), el('input', { class: 'input', name: 'dosage', placeholder: 'z. B. bei Bedarf 1-0-1, max. 3 Tbl./Tag', maxlength: 200 })),
        el('label', { class: 'check span-2' }, el('input', { type: 'checkbox', name: 'autIdem' }), el('span', { text: 'aut idem (kein Austausch durch Generikum)' }))));
    const body = el('div', {},
      allergy.length ? el('div', { class: 'alert alert-warn' }, el('strong', { text: 'Bitte beachten (Anamnese): ' }), allergy.join(' · ')) : null,
      el('div', { class: 'form-grid' },
        el('div', { class: 'field' }, el('label', { text: 'Rezeptart' }), el('select', { class: 'input', name: 'type' }, el('option', { value: 'privat', text: 'Privatrezept' }), el('option', { value: 'gruen', text: 'Grünes Rezept (Empfehlung)' }))),
        el('div', { class: 'field' }, el('label', { text: 'Datum' }), el('input', { class: 'input', type: 'date', name: 'rxDate', value: new Date().toISOString().slice(0, 10) }))),
      el('br'), item(0), el('br'), item(1), el('br'), item(2), el('br'),
      el('div', { class: 'field' }, el('label', { text: 'Hinweis' }), el('input', { class: 'input', name: 'note', maxlength: 400 })),
      el('p', { class: 'muted small', text: 'Kassenrezepte für gesetzlich Versicherte sind als E-Rezept über die Telematikinfrastruktur (Praxisverwaltungssystem) auszustellen.' }));
    modal('Neues Rezept', body, async (form) => {
      const items = [...form.querySelectorAll('[data-item]')].map((c) => ({
        drug: c.querySelector('[name=drug]').value, strength: c.querySelector('[name=strength]').value, quantity: c.querySelector('[name=quantity]').value,
        dosage: c.querySelector('[name=dosage]').value, autIdem: c.querySelector('[name=autIdem]').checked,
      })).filter((i) => i.drug || i.dosage);
      const r = await api(`/patients/${p.id}/prescriptions`, { method: 'POST', body: { type: form.type.value, date: form.rxDate.value, note: form.note.value, items } });
      toast(`Rezept ${r.number} erstellt`);
      window.open(`/admin/print.html?type=rx&id=${r.id}`, '_blank');
      sessionStorage.setItem('tab', 'rezepte'); route();
    }, 'Rezept ausstellen');
  }

  // ------------------------------------------------------------------ Rechnungen gesamt
  async function viewInvoices() {
    const list = await api('/invoices');
    const root = page('Rechnungen');
    const sum = (st) => list.filter((r) => r.status === st).reduce((s, r) => s + r.totalCents, 0);
    root.append(el('div', { class: 'stats' }, stat('Rechnungen gesamt', list.length), stat('Offen', euro(sum('offen'))), stat('Bezahlt', euro(sum('bezahlt'))), stat('Storniert', list.filter((r) => r.status === 'storniert').length)));
    root.append(invoiceTable(list, true));
  }

  // ------------------------------------------------------------------ Mitarbeitende
  async function viewStaff() {
    const list = await api('/staff');
    const root = page('Mitarbeitende', el('button', { class: 'btn btn-primary', text: '+ Benutzer anlegen', onclick: openStaffForm }));
    const tbody = el('tbody');
    list.forEach((s) => tbody.append(el('tr', {},
      el('td', {}, el('strong', { text: s.displayName })), el('td', { text: s.username }), el('td', { text: ROLE_LABEL[s.role] }),
      el('td', {}, el('span', { class: `badge ${s.active ? 'badge-ok' : 'badge-muted'}`, text: s.active ? 'aktiv' : 'deaktiviert' })),
      el('td', {}, s.id === me.id ? el('span', { class: 'muted small', text: '(Sie)' }) : el('button', { class: 'btn btn-ghost btn-sm', text: s.active ? 'Deaktivieren' : 'Aktivieren', onclick: async () => {
        try { await api(`/staff/${s.id}`, { method: 'PATCH', body: { active: !s.active } }); toast('Gespeichert'); route(); } catch (err) { toast(err.message, true); }
      } })))));
    root.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ['Name', 'Benutzer', 'Rolle', 'Status', ''].map((t) => el('th', { text: t })))), tbody)));
    root.append(el('p', { class: 'muted small' }, el('br'), 'Rollen: Empfang = Patienten & Rechnungen · Zahnarzt/Zahnärztin = zusätzlich Rezepte & Datenexport · Administration = zusätzlich Benutzer, Protokoll & Löschung.'));
  }

  function openStaffForm() {
    const body = el('div', { class: 'form-grid' },
      el('div', { class: 'field' }, el('label', { text: 'Name' }), el('input', { class: 'input', name: 'displayName', required: true })),
      el('div', { class: 'field' }, el('label', { text: 'Benutzername' }), el('input', { class: 'input', name: 'username', required: true, autocomplete: 'off' })),
      el('div', { class: 'field' }, el('label', { text: 'Rolle' }), el('select', { class: 'input', name: 'role' }, Object.entries(ROLE_LABEL).map(([k, v]) => el('option', { value: k, text: v, selected: k === 'empfang' })))),
      el('div', { class: 'field' }, el('label', { text: 'Startpasswort (min. 12 Zeichen)' }), el('input', { class: 'input', name: 'password', type: 'password', autocomplete: 'new-password' })));
    modal('Benutzer anlegen', body, async (f) => {
      await api('/staff', { method: 'POST', body: { displayName: f.displayName.value, username: f.username.value, role: f.role.value, password: f.password.value } });
      toast('Benutzer angelegt'); route();
    });
  }

  // ------------------------------------------------------------------ Protokoll
  async function viewAudit() {
    const list = await api('/audit');
    const root = page('Zugriffsprotokoll');
    root.append(el('p', { class: 'muted', text: 'Die letzten 300 Zugriffe auf personenbezogene Daten (Nachweis gemäß Art. 5 Abs. 2 / Art. 32 DSGVO).' }));
    const tbody = el('tbody');
    list.forEach((a) => tbody.append(el('tr', {}, el('td', { text: new Date(a.ts + 'Z').toLocaleString('de-DE') }), el('td', { text: a.staff || '—' }), el('td', {}, el('span', { class: `badge ${a.action.includes('fehlgeschlagen') || a.action.includes('geloescht') ? 'badge-danger' : ''}`, text: a.action })), el('td', { text: a.target || '' }), el('td', { class: 'muted', text: a.ip || '' }))));
    root.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, ['Zeitpunkt', 'Benutzer', 'Aktion', 'Objekt', 'IP'].map((t) => el('th', { text: t })))), tbody)));
  }

  // ------------------------------------------------------------------ Konto
  function viewAccount() {
    const root = page('Mein Konto');
    const alertBox = el('div', { role: 'alert' });
    const form = el('form', { class: 'card', novalidate: true },
      el('h3', { text: 'Passwort ändern' }), alertBox,
      el('div', { class: 'form-grid' },
        el('div', { class: 'field span-2' }, el('label', { text: 'Aktuelles Passwort' }), el('input', { class: 'input', type: 'password', name: 'current', autocomplete: 'current-password' })),
        el('div', { class: 'field' }, el('label', { text: 'Neues Passwort' }), el('input', { class: 'input', type: 'password', name: 'next', autocomplete: 'new-password' })),
        el('div', { class: 'field' }, el('label', { text: 'Wiederholen' }), el('input', { class: 'input', type: 'password', name: 'repeat', autocomplete: 'new-password' }))),
      el('p', { class: 'muted small', text: 'Mindestens 12 Zeichen mit Groß- und Kleinbuchstaben sowie Ziffern.' }),
      el('button', { class: 'btn btn-primary', type: 'submit', text: 'Passwort ändern' }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); alertBox.innerHTML = '';
      if (form.next.value !== form.repeat.value) { alertBox.append(el('div', { class: 'alert alert-error', text: 'Die Passwörter stimmen nicht überein.' })); return; }
      try { await api('/auth/password', { method: 'POST', body: { current: form.current.value, next: form.next.value } }); form.reset(); alertBox.append(el('div', { class: 'alert alert-info', text: 'Passwort geändert. Andere Sitzungen wurden abgemeldet.' })); } catch (err) { if (err.message !== '401') alertBox.append(errorBox(err)); }
    });
    root.append(el('div', { class: 'grid grid-2' }, form, el('div', { class: 'card' }, el('h3', { text: 'Angemeldet als' }), el('p', {}, el('strong', { text: me.displayName }), el('br'), `${me.username} · ${ROLE_LABEL[me.role]}`))));
  }

  // ------------------------------------------------------------------ Start
  (async () => {
    try { me = await api('/auth/me'); startApp(); } catch { /* -> Login wird angezeigt */ }
  })();
})();
