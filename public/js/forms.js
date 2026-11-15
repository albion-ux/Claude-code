'use strict';

/* Gemeinsame Formular-Helfer für Online-Anmeldung und Praxisbereich.
   Felder werden aus dem Server-Schema (/api/schema) erzeugt. */
window.PraxisForms = (() => {
  const el = (tag, attrs = {}, ...children) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(c));
    return n;
  };

  function renderSection(section, values = {}, prefix = section.key) {
    const grid = el('div', { class: 'form-grid' });
    let lastGroup = null;
    let checks = null;
    for (const [name, f] of Object.entries(section.fields)) {
      const id = `${prefix}-${name}`;
      const fname = `${prefix}.${name}`;
      const v = values[name];
      if (f.type === 'bool') {
        if (f.group !== lastGroup || !checks) {
          if (f.group) grid.append(el('h3', { class: 'group-title', text: f.group }));
          checks = el('div', { class: 'checks span-2' });
          grid.append(checks);
          lastGroup = f.group;
        }
        checks.append(el('label', { class: 'check', for: id },
          el('input', { type: 'checkbox', id, name: fname, checked: v === true }), el('span', { text: f.label })));
        continue;
      }
      checks = null; lastGroup = null;
      const wrap = el('div', { class: 'field' + (f.span === 2 || f.type === 'textarea' ? ' span-2' : ''), 'data-field': fname });
      const labelText = [f.label, f.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: '*' }) : null];
      let input;
      if (f.type === 'enum' && f.options.length <= 4 && !f.select) {
        wrap.append(el('span', { class: 'label', id: id + '-l' }, ...labelText));
        input = el('div', { class: 'chips', role: 'radiogroup', 'aria-labelledby': id + '-l' });
        f.options.forEach((opt, i) => {
          input.append(el('label', { class: 'chip-radio' },
            el('input', { type: 'radio', name: fname, value: opt, checked: v === opt, required: f.required && i === 0 }),
            el('span', { text: (f.optionLabels && f.optionLabels[i]) || cap(opt) })));
        });
        wrap.append(input);
      } else {
        wrap.append(el('label', { for: id }, ...labelText));
        if (f.type === 'enum') {
          input = el('select', { class: 'input', id, name: fname, required: f.required },
            el('option', { value: '', text: 'Bitte wählen' }),
            f.options.map((opt, i) => el('option', { value: opt, selected: v === opt, text: (f.optionLabels && f.optionLabels[i]) || cap(opt) })));
        } else if (f.type === 'textarea') {
          input = el('textarea', { class: 'input', id, name: fname, maxlength: f.max, rows: 3 });
          input.value = v || '';
        } else {
          input = el('input', {
            class: 'input', id, name: fname, type: f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : 'text',
            maxlength: f.type === 'date' ? null : f.max, required: f.required, pattern: f.pattern, value: v || '',
            autocomplete: autocomplete(name), inputmode: name === 'plz' ? 'numeric' : null,
            max: f.past ? new Date().toISOString().slice(0, 10) : null,
          });
        }
        wrap.append(input);
      }
      grid.append(wrap);
    }
    return grid;
  }

  function autocomplete(name) {
    return { vorname: 'given-name', nachname: 'family-name', geburtsdatum: 'bday', strasse: 'street-address', plz: 'postal-code', ort: 'address-level2', telefon: 'tel', email: 'email', titel: 'honorific-prefix' }[name] || null;
  }

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function collect(root, section, prefix = section.key) {
    const out = {};
    for (const [name, f] of Object.entries(section.fields)) {
      const fname = `${prefix}.${name}`;
      if (f.type === 'bool') out[name] = !!root.querySelector(`[name="${fname}"]`)?.checked;
      else if (f.type === 'enum' && root.querySelector(`input[type=radio][name="${fname}"]`)) out[name] = root.querySelector(`[name="${fname}"]:checked`)?.value || '';
      else out[name] = root.querySelector(`[name="${fname}"]`)?.value.trim() || '';
    }
    return out;
  }

  /** Clientseitige Prüfung (Server prüft zusätzlich). */
  function validate(root, section, values, prefix = section.key) {
    root.querySelectorAll('.field-error').forEach((n) => n.remove());
    root.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
    const errors = [];
    for (const [name, f] of Object.entries(section.fields)) {
      const v = values[name];
      let msg = null;
      if (f.required && !v) msg = 'Pflichtfeld';
      else if (v && f.pattern && !new RegExp(f.pattern).test(v)) msg = f.patternHint || 'Ungültiges Format';
      else if (v && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) msg = 'Ungültige E-Mail-Adresse';
      else if (v && f.past && v > new Date().toISOString().slice(0, 10)) msg = 'Datum liegt in der Zukunft';
      if (msg) {
        errors.push(`${f.label}: ${msg}`);
        const wrap = root.querySelector(`[data-field="${prefix}.${name}"]`);
        if (wrap) {
          wrap.querySelectorAll('input, select, textarea').forEach((i) => i.setAttribute('aria-invalid', 'true'));
          wrap.append(el('div', { class: 'field-error', text: msg }));
        }
      }
    }
    return errors;
  }

  function displayValue(f, v) {
    if (f.type === 'bool') return v ? 'Ja' : 'Nein';
    if (v === '' || v == null) return '–';
    if (f.type === 'enum' && f.optionLabels) return f.optionLabels[f.options.indexOf(v)] || v;
    if (f.type === 'date') return formatDate(v);
    return String(v);
  }

  function formatDate(iso) {
    if (!iso) return '–';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}.${m}.${y}`;
  }

  return { el, renderSection, collect, validate, displayValue, formatDate };
})();
