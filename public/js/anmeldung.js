'use strict';

/* Mehrstufige Online-Anmeldung. Gesundheitsdaten werden bewusst NICHT im
   Browser (localStorage) zwischengespeichert. */
document.addEventListener('DOMContentLoaded', async () => {
  const { el, renderSection, collect, validate, displayValue } = window.PraxisForms;
  const form = document.getElementById('reg-form');
  const stepsBox = document.getElementById('steps');
  const progress = document.getElementById('progress');
  const alertBox = document.getElementById('form-alert');
  const btnBack = document.getElementById('btn-back');
  const btnNext = document.getElementById('btn-next');

  let schema;
  try {
    schema = await (await fetch('/api/schema')).json();
  } catch {
    stepsBox.innerHTML = '';
    stepsBox.append(el('div', { class: 'alert alert-error', text: 'Das Formular konnte nicht geladen werden. Bitte versuchen Sie es später erneut oder rufen Sie uns an.' }));
    return;
  }

  const sections = schema.sections;
  const values = {};
  const stepEls = [];
  let current = 0;
  let signature = null;

  // Schritte aufbauen
  stepsBox.innerHTML = '';
  sections.forEach((s) => {
    const step = el('fieldset', { class: 'step-panel hidden' });
    step.append(el('legend', { class: 'sr-only', text: s.label }), el('h2', { text: s.label }), el('p', { class: 'muted', text: s.intro || '' }), renderSection(s));
    stepsBox.append(step);
    stepEls.push(step);
  });
  const finalStep = el('fieldset', { class: 'step-panel hidden' });
  stepsBox.append(finalStep);
  stepEls.push(finalStep);

  [...sections.map((s) => s.label), 'Einwilligung'].forEach((label) => progress.append(el('li', {}, el('span', { text: label }))));

  // Versicherungs-Felder dynamisch ein-/ausblenden
  const toggleInsurance = () => {
    const art = form.querySelector('[name="insurance.art"]:checked')?.value;
    const haupt = form.querySelector('[name="insurance.hauptversicherter"]:checked')?.value;
    const show = (name, on) => form.querySelector(`[data-field="insurance.${name}"]`)?.classList.toggle('hidden', !on);
    show('kasse', art && art !== 'selbstzahler');
    show('versichertennummer', art && art !== 'selbstzahler');
    show('hauptversicherter', art && art !== 'selbstzahler');
    show('hauptversicherter_name', haupt === 'andere' && art !== 'selbstzahler');
  };
  form.addEventListener('change', toggleInsurance);
  toggleInsurance();

  function buildFinalStep() {
    finalStep.innerHTML = '';
    finalStep.append(el('legend', { class: 'sr-only', text: 'Einwilligung' }), el('h2', { text: 'Zusammenfassung & Einwilligung' }),
      el('p', { class: 'muted', text: 'Bitte prüfen Sie Ihre Angaben. Mit „Zurück“ können Sie jederzeit korrigieren.' }));

    const summary = el('div', { class: 'summary' });
    sections.forEach((s) => {
      const dl = el('dl');
      for (const [name, f] of Object.entries(s.fields)) {
        const v = values[s.key][name];
        if (f.type === 'bool' && !v) continue;
        if (v === '' || v == null) continue;
        dl.append(el('dt', { text: f.label }), el('dd', { text: displayValue(f, v) }));
      }
      if (!dl.children.length) dl.append(el('dt', { text: 'Keine Angaben' }), el('dd', { text: '' }));
      summary.append(el('h3', { text: s.label }), dl);
    });
    finalStep.append(el('details', { class: 'card', open: false }, el('summary', { text: 'Ihre Angaben anzeigen' }), summary));

    const consent = el('div', { class: 'checks', 'data-consent': '' });
    for (const [name, f] of Object.entries(schema.consent)) {
      consent.append(el('label', { class: 'check span-2' },
        el('input', { type: 'checkbox', name: `consent.${name}`, required: f.required }),
        el('span', {}, f.label, f.required ? el('span', { class: 'req', text: ' *' }) : null)));
    }
    consent.classList.add('span-2');
    finalStep.append(el('div', { class: 'form-grid' }, el('div', { class: 'span-2' }, el('br'), consent)));

    // Unterschrift
    const canvas = el('canvas', { 'aria-label': 'Unterschriftenfeld' });
    const hint = el('span', { class: 'hint', text: 'Hier mit Maus oder Finger unterschreiben' });
    const box = el('div', { class: 'signature-box' }, canvas, hint);
    const clear = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Unterschrift löschen' });
    finalStep.append(el('div', { class: 'field' }, el('br'), el('span', { class: 'label' }, 'Unterschrift', el('span', { class: 'req', text: '*' })), box), el('p', {}, clear));
    setupSignature(canvas, hint, clear);
  }

  function setupSignature(canvas, hint, clearBtn) {
    const ctx = canvas.getContext('2d');
    let drawing = false; let strokes = 0;
    // Größe erst bestimmen, wenn das Feld sichtbar ist (und bei Größenänderung neu)
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = r.width * ratio; canvas.height = r.height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#10201d';
      signature = null; strokes = 0; hint.classList.remove('hidden');
    };
    let lastWidth = 0;
    new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w && w !== lastWidth) { lastWidth = w; resize(); }
    }).observe(canvas);
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); drawing = true; canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); hint.classList.add('hidden'); });
    canvas.addEventListener('pointermove', (e) => { if (!drawing) return; ctx.lineTo(...pos(e)); ctx.stroke(); strokes++; });
    const end = () => { if (!drawing) return; drawing = false; if (strokes > 5) signature = canvas.toDataURL('image/png'); };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    clearBtn.addEventListener('click', () => { ctx.clearRect(0, 0, canvas.width, canvas.height); signature = null; strokes = 0; hint.classList.remove('hidden'); });
  }

  function show(i) {
    current = i;
    stepEls.forEach((s, idx) => s.classList.toggle('hidden', idx !== i));
    [...progress.children].forEach((li, idx) => { li.classList.toggle('done', idx < i); li.classList.toggle('active', idx === i); li.toggleAttribute('aria-current', idx === i); });
    btnBack.classList.toggle('hidden', i === 0);
    btnNext.textContent = i === stepEls.length - 1 ? 'Verbindlich absenden' : 'Weiter';
    alertBox.innerHTML = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showErrors(list, title = 'Bitte prüfen Sie Ihre Angaben:') {
    alertBox.innerHTML = '';
    alertBox.append(el('div', { class: 'alert alert-error' }, el('strong', { text: title }), el('ul', {}, list.map((e) => el('li', { text: e })))));
    alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  btnBack.addEventListener('click', () => show(Math.max(0, current - 1)));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (current < sections.length) {
      const s = sections[current];
      values[s.key] = collect(form, s);
      const errs = validate(stepEls[current], s, values[s.key]);
      if (errs.length) return showErrors(errs);
      if (current === sections.length - 1) buildFinalStep();
      return show(current + 1);
    }

    // Absenden
    const consent = {};
    for (const name of Object.keys(schema.consent)) consent[name] = !!form.querySelector(`[name="consent.${name}"]`)?.checked;
    const errs = [];
    for (const [name, f] of Object.entries(schema.consent)) if (f.required && !consent[name]) errs.push('Bitte bestätigen: ' + f.label.split('(')[0].trim());
    if (!signature) errs.push('Bitte unterschreiben Sie im Unterschriftenfeld.');
    if (errs.length) return showErrors(errs);
    consent.signature = signature;

    btnNext.disabled = true; btnNext.textContent = 'Wird gesendet …';
    try {
      const res = await fetch('/api/registrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patient: values, consent, website: form.website.value }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { showErrors(body.details || [body.error || 'Unbekannter Fehler'], body.error || 'Fehler'); return; }
      document.getElementById('wizard').classList.add('hidden');
      const ok = document.getElementById('success');
      document.getElementById('ref-code').textContent = body.reference || '';
      ok.classList.remove('hidden'); ok.focus();
      window.scrollTo({ top: 0 });
      form.reset();
    } catch {
      showErrors(['Keine Verbindung zum Server. Bitte versuchen Sie es erneut.'], 'Übertragung fehlgeschlagen');
    } finally {
      btnNext.disabled = false; btnNext.textContent = 'Verbindlich absenden';
    }
  });

  show(0);
});
