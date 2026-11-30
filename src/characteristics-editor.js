import { characteristicSpecs, classicGroups, sizeGroups } from './characteristic-catalog.js';
import { allowedCharacteristicFeature, characteristicFeatures, evaluateCharacteristic, previewCharacteristic } from './characteristics.js';
import { workspaceFrame } from './alignment.js';
import { formatMeasurement } from './calibration.js';
import { icon } from './icons.js';
import { paintFeatureThumbnail } from './feature-thumbnail.js';

const menus = [['size', 'Size', 'range'], ['classic', 'Form and Location', 'toleranceFrame']];
const signedAxes = { auto: 'Automatic', x: 'X', y: 'Y', z: 'Z' };

export function characteristicRibbon() {
  return `<div class="ribbon-group characteristic-ribbon"><div>${menus.map(([id, name, glyph]) =>
    `<button type="button" class="ribbon-tool" data-characteristic-menu="${id}" aria-expanded="false" aria-controls="characteristic-${id}-menu">
      ${icon(glyph)}<span>${name}</span>${icon('chevron')}
    </button>`).join('')}</div></div>`;
}

export function characteristicMenus() {
  const layout = (id, name, groups) => `<section id="characteristic-${id}-menu" class="characteristic-menu" aria-label="${name} characteristics" hidden>
    ${Object.entries(groups).map(([group, specs], i) => `<details name="${id}-characteristic-groups" ${id === 'classic' && i === 0 ? 'open' : ''}>
      <summary>${group}</summary>
      <div>${specs.map(spec => `<button type="button" data-add-characteristic="${spec.id}">${spec.name}</button>`).join('')}</div>
    </details>`).join('')}
  </section>`;
  return layout('size', 'Size', sizeGroups) + layout('classic', 'Form and Location', classicGroups);
}

export function characteristicLayout() {
  return `<dialog id="characteristic-dialog" aria-labelledby="characteristic-title">
    <form id="characteristic-form" novalidate>
      <header class="base-alignment-head">
        <div><span id="characteristic-glyph"></span><h2 id="characteristic-title"></h2></div>
        <button type="button" id="characteristic-close" class="icon-button" aria-label="Close characteristic">${icon('cross')}</button>
      </header>
      <div class="characteristic-body">
        <label class="characteristic-field">Characteristic name<input name="name" maxlength="64" required></label>
        <p id="characteristic-help"></p>
        <div id="characteristic-fields"></div>
        <fieldset>
          <legend>Specification <span id="characteristic-units"></span></legend>
          <div class="characteristic-specifications" id="characteristic-tolerances"></div>
        </fieldset>
        <details id="characteristic-values" hidden><summary>Individual results</summary><ul></ul></details>
        <details class="characteristic-comment"><summary>Comment</summary><textarea name="comment" rows="2" maxlength="640" aria-label="Characteristic comment"></textarea></details>
      </div>
      <footer class="base-alignment-footer characteristic-footer">
        <section class="characteristic-actual" aria-label="Characteristic result">
          <h3>Actual</h3><output id="characteristic-actual" aria-live="polite">—</output>
          <p id="characteristic-result" role="status"></p>
        </section>
        <div><button id="characteristic-delete" type="button" hidden>Delete</button><button type="submit" class="base-alignment-ok">OK</button></div>
        <p id="characteristic-error" role="alert"></p>
      </footer>
    </form>
  </dialog>`;
}

const number = (key, label) => `<label class="characteristic-field">${label}<input type="number" name="${key}" step="any" inputmode="none" aria-label="${label}"></label>`;
const select = (key, label, options) => `<label class="characteristic-field">${label}<select name="${key}" aria-label="${label}">${Object.entries(options).map(([key, text]) => `<option value="${key}">${text}</option>`).join('')}</select></label>`;
const records = (key, title) => `<fieldset class="characteristic-choices" data-choices="${key}"><legend>${title}</legend><div></div></fieldset>`;
const selection = (key, title) => `<div class="characteristic-geometry-picker">
  ${select(key, title, {})}
  <div class="characteristic-geometry-thumbnail" data-feature-preview="${key}" role="img" hidden></div>
</div>`;
const group = (title, body) => `<fieldset><legend>${title}</legend><div class="characteristic-fields-grid">${body}</div></fieldset>`;

function extraFields(spec) {
  let html = '';
  const options = [];
  const includeTouches = spec.first?.length === 1 && spec.first[0] === 'point' || spec.id === 'two-distance';
  const geometry = (key, label, types, optional = false) => {
    options.push({ key, types, optional, includeTouches });
    return selection(key, label);
  };
  if (!spec.results && !spec.resultInput && !spec.pattern && (spec.first === null || spec.first.length)) {
    html += group('Geometry',
      geometry('first', Object.hasOwn(spec, 'second') ? 'Feature 1' : 'Feature', spec.first) +
      (Object.hasOwn(spec, 'second') ? geometry('second', 'Feature 2', spec.second, spec.secondOptional) : ''));
  }
  if (spec.datums) {
    let datum = '';
    for (let index = 1; index <= spec.datums; index++) {
      const optional = index > (spec.requiredDatums ?? 0);
      const label = ['Primary', 'Secondary', 'Tertiary'][index - 1] + ' datum';
      datum += geometry('datum' + index, optional ? label + ' (optional)' : label, spec.datumTypes, optional);
      if (spec.constrained) datum += select('relation' + index, 'Datum ' + index + ' relation', { parallel: 'Parallel to', perpendicular: 'Perpendicular to' });
    }
    html += group('Datums', datum);
  }
  if (spec.pattern) html += records('members', 'Pattern members (in the selected alignment)');
  if (spec.results) html += records('inputs', 'Source characteristics');
  if (spec.resultInput) {
    html += group('Value source',
      select('operation', 'Calculation', { manual: 'Enter actual', absolute: 'Absolute value', sum: 'Sum', difference: 'Difference' }) +
      select('unit', 'Dimension', { in: 'Length', '°': 'Angle', number: 'Number' }) + number('input', 'Entered actual'));
    html += records('inputs', 'Source characteristics');
  }
  if ((!spec.results && !spec.resultInput) && (spec.pattern || spec.first === null || spec.first.length)) {
    let settings = select('alignment', 'Alignment', { base: 'Base Alignment', machine: 'CMM coordinates' });
    if (spec.axis) settings += select('axis', spec.id === 'position' ? 'Tolerance zone axis' : 'Direction / axis', signedAxes);
    if (spec.id === 'simple') settings += select('mode', 'Output', { full: '3D distance', axis: 'Signed axis distance', plane: 'Projected radius', angle: 'Projected angle' });
    if (spec.caliper) {
      const sides = { center: 'Center', min: 'Minimum', max: 'Maximum' };
      settings += select('side1', 'Feature 1 extent', sides) + select('side2', 'Feature 2 extent', sides);
    }
    if (spec.sector) settings += number('start', 'Start angle (°)') + number('sweep', 'Sweep angle (°)');
    if (spec.referenceLength) settings += number('referenceLength', 'Reference length (in)');
    if (spec.referenceWidth) settings += number('referenceWidth', 'Reference width (in)');
    if (spec.referenceAngle) settings += number('sectorAngle', 'Sector angle (°)') + number('overlap', 'Overlap (%)');
    if (spec.basicAngle) settings += number('basicAngle', 'Basic angle (°)');
    if (spec.component) settings += select('component', 'Output', { x: 'X', y: 'Y', z: 'Z', radius: 'Polar radius', angle: 'Polar angle', height: 'Polar height' });
    html += group('Evaluation', settings);
  }
  if (spec.position) html += group('Nominal location (in)', ['x','y','z'].map(axis => number(axis, axis.toUpperCase())).join(''));
  return { html, options };
}

function emptyEntry(plan, machine, type) {
  const spec = characteristicSpecs[type];
  const checks = plan.characteristics ?? [];
  let suffix = 1;
  while (checks.some(entry => entry.name === spec.name + ' ' + suffix)) suffix++;
  return { id: 'check:' + crypto.randomUUID(), type, name: spec.name + ' ' + suffix,
    alignment: workspaceFrame(plan, machine.part) ? 'base' : 'machine', axis: 'auto', start: 0, sweep: 360, sectorAngle: 120, overlap: 50,
    unit: 'in', operation: 'manual',
  };
}

export function setupCharacteristics(machine, workstation, planForEditor, changed) {
  const dialog = document.querySelector('#characteristic-dialog');
  const form = dialog.querySelector('form');
  const get = id => dialog.querySelector('#characteristic-' + id);
  const input = key => form.elements.namedItem(key);
  const ribbon = [...workstation.querySelectorAll('[data-characteristic-menu]')];
  const popups = [...workstation.querySelectorAll('.characteristic-menu')];
  const list = workstation.querySelector('#inspection-custom-checks');
  let plan, features, entry, spec, editing;

  function closeMenu() {
    for (const button of ribbon) button.setAttribute('aria-expanded', 'false');
    for (const menu of popups) menu.hidden = true;
  }
  for (const [index, button] of ribbon.entries()) button.addEventListener('click', () => {
    const wasOpen = !popups[index].hidden;
    closeMenu();
    if (wasOpen) return;
    popups[index].hidden = false;
    button.setAttribute('aria-expanded', 'true');
    popups[index].querySelector('summary').focus();
  });
  for (const menu of popups) menu.addEventListener('click', event => {
    const action = event.target.closest('[data-add-characteristic]');
    if (!action) return;
    closeMenu();
    open(action.dataset.addCharacteristic);
  });
  workstation.addEventListener('pointerdown', event => {
    if (!event.target.closest('.characteristic-menu, [data-characteristic-menu]')) closeMenu();
  });
  workstation.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || popups.every(menu => menu.hidden)) return;
    event.preventDefault();
    const button = ribbon.find(button => button.getAttribute('aria-expanded') === 'true');
    closeMenu();
    button?.focus();
  });
  workstation.addEventListener('close', closeMenu);

  function choices(key, values, selected) {
    const target = form.querySelector(`[data-choices="${key}"] > div`);
    if (!target) return;
    for (const value of values) {
      const { id, name } = value;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = id;
      box.name = key;
      box.checked = selected?.includes(id) ?? false;
      const label = document.createElement('label');
      label.append(box, name);
      if (key === 'members') {
        const preview = document.createElement('span');
        preview.className = 'characteristic-geometry-thumbnail';
        preview.setAttribute('role', 'img');
        const updatePreview = () => paintFeatureThumbnail(preview, box.checked ? value : null);
        box.addEventListener('change', updatePreview);
        updatePreview();
        label.append(preview);
      }
      target.append(label);
    }
    if (!values.length) target.textContent = key === 'inputs' ? 'Create a source characteristic first.' : 'Measure compatible features first.';
  }

  function populateGeometry(options) {
    for (const { key, types, optional, includeTouches } of options) {
      const select = input(key);
      const matches = [...features.values()].filter(feature => allowedCharacteristicFeature(feature, types, includeTouches && !key.startsWith('datum')));
      select.add(new Option(matches.length && optional ? 'None' : matches.length ? 'Select feature' : 'No compatible features', ''));
      for (const value of matches) select.add(new Option(value.name, value.id));
      if (entry[key] && !matches.some(value => value.id === entry[key])) select.add(new Option('Referenced geometry unavailable', entry[key]));
      select.value = entry[key] ?? '';
      const preview = form.querySelector(`[data-feature-preview="${key}"]`);
      const updatePreview = () => paintFeatureThumbnail(preview, features.get(select.value));
      select.addEventListener('change', updatePreview);
      updatePreview();
    }
  }

  function open(type, id, rename = false) {
    if (dialog.open) return;
    plan = planForEditor();
    const previous = id ? plan.characteristics?.find(check => check.id === id) : null;
    if (id && !previous) return;
    entry = previous ?? emptyEntry(plan, machine, type);
    editing = Boolean(previous);
    spec = characteristicSpecs[entry.type];
    features = characteristicFeatures(plan, machine.part);
    const { html, options } = extraFields(spec);
    get('title').textContent = spec.name;
    get('glyph').innerHTML = icon(spec.gdt ? 'toleranceFrame' : 'range');
    get('help').textContent = spec.help ?? spec.unavailable ?? '';
    get('help').hidden = !get('help').textContent;
    get('fields').innerHTML = html;
    get('tolerances').innerHTML = spec.gdt ? number('upper', 'Tolerance') :
      number('nominal', 'Nominal') + number('upper', 'Upper tolerance') + number('lower', 'Lower tolerance');
    for (const control of form.elements) {
      if (control.name && Object.hasOwn(entry, control.name) && control.type !== 'checkbox') control.value = entry[control.name];
    }
    if (input('alignment') && !workspaceFrame(plan, machine.part) && entry.alignment !== 'base') input('alignment').options[0].disabled = true;
    populateGeometry(options);
    if (spec.pattern) choices('members', [...features.values()].filter(feature => allowedCharacteristicFeature(feature, spec.first)), entry.members);
    if (spec.results || spec.resultInput) choices('inputs', (plan.characteristics ?? []).filter(check => check.id !== entry.id), entry.inputs);
    get('delete').hidden = !editing;
    get('error').textContent = '';
    updateActual();
    dialog.showModal();
    if (rename) input('name').focus();
  }

  function read() {
    const values = { id: entry.id, type: entry.type };
    for (const control of form.elements) {
      if (!control.name || control.type === 'checkbox') continue;
      if (control.type === 'number') {
        if (Number.isFinite(control.valueAsNumber)) values[control.name] = control.valueAsNumber;
      } else if (control.value) values[control.name] = control.value.trim();
    }
    for (const key of ['inputs', 'members']) {
      const items = [...form.querySelectorAll(`[name="${key}"]:checked`)].map(box => box.value);
      if (items.length) values[key] = items;
    }
    return values;
  }

  function updateActual() {
    const draft = read();
    if (spec.resultInput) {
      const manual = draft.operation === 'manual';
      input('input').closest('label').hidden = input('unit').closest('label').hidden = !manual;
      form.querySelector('[data-choices=inputs]').hidden = manual;
    }
    const result = evaluateCharacteristic(plan, machine.part, draft, features);
    const unit = result.unit ?? (spec.resultInput ? draft.unit : draft.mode === 'angle' ? '°' : spec.unit) ?? 'in';
    get('units').textContent = unit === 'number' ? '' : '(' + unit + ')';
    get('actual').value = previewCharacteristic(result);
    const status = get('result');
    status.textContent = result.issue || (result.pass === true ? 'Within tolerance' : result.pass === false ? 'Outside tolerance' : '');
    if (!result.issue && spec.gdt && !status.textContent) status.textContent = 'Evaluated from sampled geometry.';
    status.className = result.pass === true ? 'result-pass' : result.pass === false ? 'result-fail' : '';
    const results = get('values');
    results.hidden = result.values.length <= 1;
    const list = results.querySelector('ul');
    list.replaceChildren();
    if (!results.hidden) for (const row of result.values) {
      const item = document.createElement('li');
      item.textContent = row.label + ' · ' + formatMeasurement(row.value);
      list.append(item);
    }
  }

  form.addEventListener('input', () => {
    get('error').textContent = '';
    updateActual();
  });
  get('close').addEventListener('click', () => dialog.close());
  get('delete').addEventListener('click', () => {
    plan.characteristics = plan.characteristics.filter(check => check.id !== entry.id);
    dialog.close();
    changed('Characteristic deleted.');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const draft = read();
    if (!draft.name) {
      get('error').textContent = 'Enter a characteristic name.';
      input('name').focus();
      return;
    }
    if (spec.gdt && draft.upper < 0 || draft.upper < draft.lower) {
      get('error').textContent = spec.gdt ? 'Enter a nonnegative tolerance.' : 'Upper tolerance must be at least the lower tolerance.';
      return;
    }
    if (!editing && (plan.characteristics ?? []).length >= 150) {
      get('error').textContent = 'This plan has 150 characteristics. Delete a characteristic to add another.';
      return;
    }
    plan.characteristics = editing ? plan.characteristics.map(check => check.id === draft.id ? draft : check) :
      [...(plan.characteristics ?? []), draft];
    dialog.close();
    changed('Characteristic saved.');
  });

  return {
    closeMenu,
    open: (id, rename) => open(null, id, rename),
    setRunning(running) {
      for (const button of ribbon) if (button.disabled !== running) button.disabled = running;
      if (running && popups.some(menu => !menu.hidden)) closeMenu();
    },
    render(current) {
      const checks = current.characteristics ?? [];
      list.hidden = !checks.length;
      list.replaceChildren();
      if (!checks.length) return;
      const available = characteristicFeatures(current, machine.part);
      for (const check of checks) {
        const result = evaluateCharacteristic(current, machine.part, check, available);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'inspection-measured-row characteristic-row';
        row.dataset.editCharacteristic = check.id;
        row.setAttribute('aria-haspopup', 'dialog');
        row.setAttribute('aria-controls', 'inspection-context');
        row.setAttribute('aria-label', check.name);
        const lamp = result.pass === false ? 'fault' : result.values.length ? 'ready' : 'motion';
        row.innerHTML = `<i class="inspection-lamp" data-state="${lamp}" aria-hidden="true"></i>${icon(characteristicSpecs[check.type].gdt ? 'toleranceFrame' : 'range')}`;
        const name = document.createElement('span');
        name.textContent = check.name;
        const value = document.createElement('small');
        value.textContent = previewCharacteristic(result);
        if (result.issue) value.title = result.issue;
        row.append(name, value);
        list.append(row);
      }
    },
  };
}
