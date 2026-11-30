import { formatInches, millimetersPerInch as inch } from './calibration.js';
import {
  faceName,
  borePositions,
  faceCoordinates,
  maxPatternCount,
  prismDatum,
  holeFits,
  newBody,
  newPart,
  partFace,
  partFaces,
  placePart,
  disposePart,
  shapes,
  validPart,
} from './part-model.js';
import { createPartView } from './part-view.js';
import { icon } from './icons.js';

const catalogKey = 'accura.parts.v1';
const shapeOptions = Object.entries(shapes)
  .map(([key, shape]) => `<option value="${key}">${shape.label}</option>`)
  .join('');
const length = (label, id, value = '') =>
  `<label>${label}<input id="${id}" type="number" step="any" inputmode="decimal" value="${value}"></label>`;

export function partEditorLayout() {
  return `<dialog id="part-editor" aria-labelledby="part-title"><div class="part-shell">
    <header class="part-header"><h2 id="part-title">Part workshop <small>in</small></h2>
      <button id="part-close" type="button">View machine</button></header>
    <div class="part-toolbar">
      <label>Part name <input id="part-name" maxlength="64"></label>
      <button id="part-new" type="button">${icon('document')} New</button>
      <button id="part-save" type="button">${icon('save')} Save</button>
      <label>Saved parts<select id="part-saved"></select></label>
      <button id="part-open" type="button">Open</button><button id="part-delete" type="button">Delete</button>
    </div>
    <div class="part-content">
      <section class="part-viewport" id="part-viewport" aria-label="Part preview">
        <div class="part-view-tools"><button id="part-grid" type="button" aria-pressed="false">Grid</button><button id="part-fit" type="button">${icon('expand')} Fit</button></div>
      </section>
      <div class="part-panel">
        <div class="part-tabs" aria-label="Part tools">
          <button type="button" data-part-tab="shape" aria-pressed="true">Shape</button>
          <button type="button" data-part-tab="hole" aria-pressed="false">Holes</button>
          <button type="button" data-part-tab="mate" aria-pressed="false">Mate</button>
          <button type="button" data-part-tab="place" aria-pressed="false">Place</button>
        </div>
        <div class="part-controls">
          <div class="part-selection"><label>Body<select id="part-body"></select></label><label>Face<select id="part-face"></select></label></div>
          <section data-part-pane="shape">
            <label>Primitive <select id="part-shape">${shapeOptions}</select></label>
            <div id="part-dimensions"><div id="part-sizes" class="part-fields"></div>
              <button id="part-remove-body" type="button">Remove body</button></div>
          </section>
          <section data-part-pane="hole" hidden>
            <form id="part-hole-form">
              <div class="part-fields">
                <label>Hole<select id="part-bores"></select></label>
                <label>Coordinates<select id="part-datum"><option value="corner">Part origin</option><option value="center">Face center</option></select></label>
                ${length('U (in)', 'part-hole-u')}${length('V (in)', 'part-hole-v')}
                ${length('Diameter (in)', 'part-hole-diameter', '0.250000')}
                <label>Termination<select id="part-hole-type"><option value="through">Through</option><option value="blind">Blind</option></select></label>
                <div id="part-depth-field" hidden>${length('Blind depth (in)', 'part-hole-depth', '0.500000')}</div>
                <button type="button" id="part-center-hole">Center on face</button>
              </div>
              <details class="part-hole-options">
                <summary>Counterbore</summary>
                <label class="part-check"><input id="part-counterbore" type="checkbox"> Add counterbore</label>
                <div id="part-counterbore-fields" class="part-fields" hidden>
                  ${length('Counterbore Ø (in)', 'part-counter-diameter', '0.375000')}
                  ${length('Counterbore depth (in)', 'part-counter-depth', '0.125000')}
                </div>
              </details>
              <label>Pattern<select id="part-pattern"><option value="">Single</option><option value="linear">Linear array</option><option value="polar">Polar array</option></select></label>
              <div id="part-pattern-fields" hidden>
                <div class="part-fields">
                  <label>Count<input id="part-pattern-count" type="number" min="2" max="${maxPatternCount}" step="1" value="4"></label>
                  <div id="part-linear-u">${length('U spacing (in)', 'part-step-u', '0.500000')}</div>
                  <div id="part-linear-v">${length('V spacing (in)', 'part-step-v', '0.000000')}</div>
                  <div id="part-polar-radius">${length('Radius (in)', 'part-radius', '0.625000')}</div>
                  <div id="part-polar-angle">${length('Start angle (°)', 'part-angle', '0')}</div>
                  <div id="part-polar-sweep">${length('Sweep (°)', 'part-sweep', '360')}</div>
                </div>
                <div class="part-skip"><span>Tap a position to skip it</span><div id="part-skip-positions" aria-label="Pattern positions"></div></div>
              </div>
              <div class="part-hole-actions"><button type="submit" id="part-drill">Add hole</button><button type="button" id="part-remove-hole">Remove hole</button></div>
            </form>
          </section>
          <section data-part-pane="mate" hidden>
            <h3>Add a body to the selected face</h3>
            <form id="part-mate-form">
              <label>Shape to add <select id="part-mate-type">${shapeOptions}</select></label>
              <label>Mating face <select id="part-mate-source"></select></label>
              <div class="part-fields">${length('Offset U (in)', 'part-mate-u')}${length('Offset V (in)', 'part-mate-v')}
                ${length('Rotation (°)', 'part-mate-twist', '0')}</div>
              <button type="submit">Mate faces</button>
            </form>
          </section>
          <section data-part-pane="place" hidden>
            <h3>Place on the CMM</h3>
            <form id="part-place-form">
              <div class="part-fields">${length('Center X (in)', 'part-place-x', '17.716535')}${length('Center Y (in)', 'part-place-y', '25.787402')}</div>
              <button type="submit">Place on granite</button><button type="button" id="part-remove">Clear granite</button>
            </form>
          </section>
        </div>
      </div>
    </div>
    <footer id="part-status" role="status"></footer>
  </div></dialog>`;
}

export function setupPartEditor(machine, close) {
  const dialog = document.querySelector('#part-editor');
  const $ = (id) => dialog.querySelector('#part-' + id);
  let design = newPart(),
    key = '',
    index = 0,
    face = 'top',
    u = 0,
    v = 0,
    view;
  let pane = 'shape',
    pending,
    pendingResult = true,
    skips = new Set();
  let datumPreference = 'corner';
  let catalog = [];
  try {
    const stored = JSON.parse(localStorage.getItem(catalogKey));
    if (Array.isArray(stored))
      catalog = stored
        .map((entry) => {
          for (const body of entry?.design?.bodies ?? [])
            for (const hole of body.holes ?? []) {
              if (
                !hole.through &&
                !hole.counterbore &&
                !hole.pattern &&
                !holeFits(body, hole) &&
                holeFits(body, { ...hole, through: true })
              )
                hole.through = true;
            }
          return entry;
        })
        .filter((item) => typeof item?.id === 'string' && validPart(item.design));
  } catch {}
  const body = () => design.bodies[index];
  const value = (id) => $(id).valueAsNumber * inch;
  const set = (id, val) => {
    $(id).value = formatInches(val);
  };
  const status = (text) => {
    $('status').textContent = text;
  };

  function store(next) {
    try {
      localStorage.setItem(catalogKey, JSON.stringify(next));
      catalog = next;
      return true;
    } catch {
      status('This browser could not save the part catalog.');
      return false;
    }
  }
  function list() {
    const selected = $('saved').value;
    $('saved').replaceChildren(
      new Option('Choose saved part', ''),
      ...catalog.map((entry) => new Option(entry.design.name, entry.id)),
    );
    $('saved').value = catalog.some((entry) => entry.id === selected) ? selected : key;
    $('open').disabled = $('delete').disabled = !$('saved').value;
  }
  function flush() {
    if (pending) {
      clearTimeout(pending.timer);
      const { apply } = pending;
      pending = null;
      pendingResult = apply();
    }
    return pendingResult;
  }
  function queue(apply) {
    if (pending) clearTimeout(pending.timer);
    pending = { apply, timer: setTimeout(flush, 110) };
  }
  function showPane(name) {
    if (!flush()) {
      if (pane === 'shape') for (const [id] of shapes[body().type].fields) set('size-' + id, body().size[id]);
      else if (pane === 'hole') loadHole(body().holes[$('bores').value]);
      pendingResult = true;
      status('Kept the last valid dimensions.');
    }
    pane = name;
    for (const tab of dialog.querySelectorAll('[data-part-tab]'))
      tab.setAttribute('aria-pressed', String(tab.dataset.partTab === name));
    for (const section of dialog.querySelectorAll('[data-part-pane]'))
      section.hidden = section.dataset.partPane !== name;
    refreshPreview();
  }

  function basis() {
    return faceCoordinates(body(), face, $('datum').value === 'corner');
  }
  function setCenter(u, v) {
    const coordinates = basis();
    set('hole-u', u - coordinates.u);
    set('hole-v', (v - coordinates.v) * coordinates.direction);
  }
  function draftHole() {
    const coordinates = basis();
    const hole = {
      face,
      u: value('hole-u') + coordinates.u,
      v: value('hole-v') * coordinates.direction + coordinates.v,
      diameter: value('hole-diameter'),
      depth: value('hole-depth'),
      through: $('hole-type').value === 'through',
    };
    if ($('counterbore').checked)
      hole.counterbore = { diameter: value('counter-diameter'), depth: value('counter-depth') };
    const type = $('pattern').value;
    if (type) {
      const count = $('pattern-count').valueAsNumber;
      const common = { type, count, skip: [...skips].filter((i) => i <= count).sort((a, b) => a - b) };
      hole.pattern =
        type === 'linear'
          ? { ...common, stepU: value('step-u'), stepV: value('step-v') * coordinates.direction }
          : {
              ...common,
              radius: value('radius'),
              angle: $('angle').valueAsNumber * coordinates.direction,
              sweep: $('sweep').valueAsNumber * coordinates.direction,
            };
    }
    return hole;
  }
  function skipButtons() {
    const count = $('pattern-count').valueAsNumber;
    $('skip-positions').replaceChildren();
    if (!Number.isInteger(count) || count < 2 || count > maxPatternCount) return;
    for (let i = 1; i <= count; i++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.position = i;
      button.textContent = i;
      button.setAttribute('aria-label', 'Pattern position ' + i);
      button.setAttribute('aria-pressed', String(!skips.has(i)));
      $('skip-positions').append(button);
    }
  }
  function holeButtons() {
    const selected = $('bores').value !== '';
    $('drill').hidden = selected;
    $('drill').textContent = $('pattern').value ? 'Add pattern' : 'Add hole';
    $('remove-hole').disabled = !selected;
    $('remove-hole').textContent =
      selected && body().holes[Number($('bores').value)].pattern ? 'Remove pattern' : 'Remove hole';
    $('depth-field').hidden = $('hole-type').value !== 'blind';
    $('counterbore-fields').hidden = !$('counterbore').checked;
    const type = $('pattern').value;
    $('pattern-fields').hidden = !type;
    for (const name of ['linear-u', 'linear-v']) $(name).hidden = type !== 'linear';
    for (const name of ['polar-radius', 'polar-angle', 'polar-sweep']) $(name).hidden = type !== 'polar';
  }
  function refreshPreview() {
    if (!view) return;
    if (pane !== 'hole') {
      view.select(index, face, u, v);
      return;
    }
    const hole = draftHole();
    const points = borePositions(hole, true);
    view.select(index, face, u, v, points, holeFits(body(), hole));
  }
  function loadHole(hole) {
    if (hole) ({ face, u, v } = hole);
    const current = hole ?? { u, v, diameter: 0.25 * inch, depth: 0.5 * inch, through: true };
    const coordinates = basis();
    setCenter(current.u, current.v);
    set('hole-diameter', current.diameter);
    set('hole-depth', current.depth);
    $('hole-type').value = current.through ? 'through' : 'blind';
    $('counterbore').checked = Boolean(current.counterbore);
    set('counter-diameter', current.counterbore?.diameter ?? 0.375 * inch);
    set('counter-depth', current.counterbore?.depth ?? 0.125 * inch);
    $('pattern').value = current.pattern?.type ?? '';
    $('pattern-count').value = current.pattern?.count ?? 4;
    set('step-u', current.pattern?.stepU ?? 0.5 * inch);
    set('step-v', (current.pattern?.stepV ?? 0) * coordinates.direction);
    set('radius', current.pattern?.radius ?? 0.625 * inch);
    $('angle').value = (current.pattern?.angle ?? 0) * coordinates.direction;
    $('sweep').value = current.pattern ? (current.pattern.sweep ?? 360) * coordinates.direction : 360;
    skips = new Set(current.pattern?.skip ?? []);
    $('face').value = face;
    skipButtons();
    holeButtons();
    refreshPreview();
  }
  function holeOptionLabel(hole, i) {
    return `${i + 1} · ${faceName(hole.face)} · Ø${formatInches(hole.diameter)} in${hole.pattern ? ' · ' + hole.pattern.type : ''}`;
  }
  function controls() {
    $('name').value = design.name;
    $('body').replaceChildren(
      ...design.bodies.map((piece, i) => new Option(`${i + 1} · ${shapes[piece.type].label}`, i)),
    );
    $('body').value = index;
    $('face').replaceChildren(...partFaces(body()).map((id) => new Option(faceName(id), id)));
    $('face').value = face;
    $('shape').value = body().type;
    $('shape').disabled = Boolean(
      body().holes.length || body().mate || design.bodies.some((piece) => piece.mate?.parent === index),
    );
    $('remove-body').disabled = !index;
    $('sizes').innerHTML = shapes[body().type].fields
      .map(([id, label]) => length(label + ' (in)', 'part-size-' + id, formatInches(body().size[id])))
      .join('');
    const origin = Boolean(prismDatum(body()));
    $('datum').options[0].disabled = !origin;
    $('datum').value = origin ? datumPreference : 'center';
    $('bores').replaceChildren(
      new Option('New hole or pattern', ''),
      ...body().holes.map((hole, i) => new Option(holeOptionLabel(hole, i), i)),
    );
    set('mate-u', u);
    set('mate-v', v);
    loadHole();
  }
  function rebuild(fit = false) {
    if (!partFaces(body()).includes(face)) {
      face = partFaces(body())[0];
      u = v = 0;
    }
    view?.rebuild(design, fit);
    controls();
  }
  function select(nextIndex, point) {
    flush();
    pendingResult = true;
    index = nextIndex;
    ({ face, u, v } = point);
    controls();
    status(`Body ${index + 1} · ${faceName(face)} selected`);
  }
  function reset(next, id = '') {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    pendingResult = true;
    design = structuredClone(next);
    key = id;
    index = u = v = 0;
    face = partFaces(body())[0];
    rebuild(true);
    list();
  }
  function bounded() {
    if (!validPart(design)) {
      status('Check the dimensions and keep holes inside the selected face.');
      return false;
    }
    return true;
  }
  function replace(next, fit = false) {
    const previous = design;
    design = next;
    if (!bounded()) {
      design = previous;
      return false;
    }
    try {
      rebuild(fit);
      return true;
    } catch {
      design = previous;
      rebuild(fit);
      status('This change could not be modeled. Move the bore away from an edge or another hole.');
      return false;
    }
  }

  for (const tab of dialog.querySelectorAll('[data-part-tab]'))
    tab.addEventListener('click', () => showPane(tab.dataset.partTab));
  $('close').onclick = () => {
    if (flush()) dialog.close();
  };
  dialog.addEventListener('cancel', (event) => {
    if (!flush()) event.preventDefault();
  });
  dialog.addEventListener('close', close);
  $('name').oninput = () => {
    design.name = $('name').value;
  };
  $('new').onclick = () => {
    reset(newPart());
    status('New part created.');
  };
  $('save').onclick = () => {
    if (!flush() || !bounded()) return;
    const id = key || crypto.randomUUID();
    const entry = { id, design: structuredClone({ ...design, name: design.name.trim() }) };
    if (!store([...catalog.filter((item) => item.id !== id), entry])) return;
    key = id;
    list();
    $('saved').value = id;
    list();
    status(`Saved ${entry.design.name}`);
  };
  $('saved').onchange = list;
  $('open').onclick = () => {
    const entry = catalog.find((item) => item.id === $('saved').value);
    if (entry) {
      reset(entry.design, entry.id);
      status(`Opened ${entry.design.name}`);
    }
  };
  $('delete').onclick = () => {
    const id = $('saved').value;
    if (!window.confirm('Delete this saved part?')) return;
    if (store(catalog.filter((item) => item.id !== id))) {
      if (id === key) key = '';
      list();
      status('Saved part deleted.');
    }
  };
  $('body').onchange = () =>
    select(Number($('body').value), { face: partFaces(design.bodies[Number($('body').value)])[0], u: 0, v: 0 });
  $('face').onchange = () => select(index, { face: $('face').value, u: 0, v: 0 });
  $('fit').onclick = () => {
    if (flush()) {
      view.rebuild(design, true);
      refreshPreview();
    }
  };
  $('grid').onclick = () => {
    const on = $('grid').getAttribute('aria-pressed') !== 'true';
    $('grid').setAttribute('aria-pressed', String(on));
    view.setGrid(on);
  };
  $('shape').onchange = () => {
    design.bodies[index] = newBody($('shape').value);
    face = partFaces(body())[0];
    u = v = 0;
    rebuild(true);
  };
  function liveUpdate(next) {
    if (!validPart(next)) {
      status('Enter dimensions that fit the body and any existing holes.');
      return false;
    }
    try {
      view.rebuild(next, false, true);
    } catch {
      status('This change could not be modeled. Check edges and spacing.');
      return false;
    }
    design = next;
    if (pane === 'shape') setCenter(u, v);
    if (!partFaces(body()).includes(face)) {
      face = partFaces(body())[0];
      u = v = 0;
      $('face').replaceChildren(...partFaces(body()).map((id) => new Option(faceName(id), id)));
      $('face').value = face;
      setCenter(u, v);
    }
    refreshPreview();
    status('Dimensions updated.');
    return true;
  }
  $('dimensions').oninput = () => {
    queue(() => {
      const next = structuredClone(design);
      for (const [id] of shapes[body().type].fields) next.bodies[index].size[id] = value('size-' + id);
      return liveUpdate(next);
    });
  };
  $('remove-body').onclick = () => {
    const descendants = new Set([index]);
    for (const [i, piece] of design.bodies.entries()) if (descendants.has(piece.mate?.parent)) descendants.add(i);
    if (descendants.size > 1 && !window.confirm('Remove this body and the bodies attached to it?')) return;
    const positions = new Map();
    const parts = [];
    for (const [i, piece] of design.bodies.entries()) {
      if (descendants.has(i)) continue;
      positions.set(i, parts.length);
      parts.push(
        piece.mate ? { ...piece, mate: { ...piece.mate, parent: positions.get(piece.mate.parent) } } : piece,
      );
    }
    design.bodies = parts;
    index = u = v = 0;
    face = partFaces(body())[0];
    rebuild(true);
  };
  $('datum').onchange = () => {
    const previous = faceCoordinates(body(), face, datumPreference === 'corner');
    const currentU = value('hole-u') + previous.u,
      currentV = value('hole-v') * previous.direction + previous.v;
    datumPreference = $('datum').value;
    if (previous.direction !== basis().direction) {
      for (const id of ['step-v', 'angle', 'sweep']) {
        const control = $(id);
        if (Number.isFinite(control.valueAsNumber)) control.value = String(-control.valueAsNumber);
      }
    }
    setCenter(currentU, currentV);
    refreshPreview();
  };
  $('center-hole').onclick = () => {
    setCenter(0, 0);
    holeChange();
  };
  $('bores').onchange = () => {
    flush();
    pendingResult = true;
    loadHole(body().holes[$('bores').value]);
  };
  function holeChange() {
    holeButtons();
    refreshPreview();
    const id = $('bores').value;
    if (id === '') return;
    queue(() => {
      const next = structuredClone(design);
      const hole = draftHole();
      next.bodies[index].holes[Number(id)] = hole;
      if (!liveUpdate(next)) return false;
      ({ u, v } = hole);
      $('bores').selectedOptions[0].textContent = holeOptionLabel(hole, Number(id));
      holeButtons();
      return true;
    });
  }
  $('hole-form').oninput = (event) => {
    if (event.target === $('bores') || event.target === $('datum')) return;
    if (event.target === $('pattern-count')) {
      const count = $('pattern-count').valueAsNumber;
      if (Number.isInteger(count) && count >= 2 && count <= maxPatternCount) {
        skips = new Set([...skips].filter((i) => i <= count));
        if (skips.size === count) skips.delete(count);
      }
      skipButtons();
    }
    holeChange();
  };
  $('skip-positions').onclick = (event) => {
    const button = event.target.closest('button[data-position]');
    if (!button) return;
    const position = Number(button.dataset.position);
    if (skips.has(position)) skips.delete(position);
    else if (skips.size < $('pattern-count').valueAsNumber - 1) skips.add(position);
    button.setAttribute('aria-pressed', String(!skips.has(position)));
    holeChange();
  };
  $('hole-form').onsubmit = (event) => {
    event.preventDefault();
    if ($('bores').value !== '' || !flush()) return;
    const hole = draftHole();
    if (!holeFits(body(), hole)) {
      status('Check hole positions, spacing, diameter, and depths against the selected face.');
      return;
    }
    const next = structuredClone(design);
    next.bodies[index].holes.push(hole);
    if (replace(next)) {
      $('bores').value = body().holes.length - 1;
      loadHole(hole);
      status(hole.pattern ? 'Hole pattern added.' : `Hole cut on ${faceName(face)}.`);
    }
  };
  $('remove-hole').onclick = () => {
    const id = $('bores').value;
    if (id === '') return;
    if (pending) clearTimeout(pending.timer);
    pending = null;
    pendingResult = true;
    const next = structuredClone(design);
    next.bodies[index].holes.splice(Number(id), 1);
    if (replace(next)) status('Hole or pattern removed.');
  };
  function mateSources() {
    $('mate-source').replaceChildren(
      ...partFaces(newBody($('mate-type').value))
        .filter((id) => id !== 'wall')
        .map((id) => new Option(faceName(id), id)),
    );
    $('mate-source').value = 'bottom';
  }
  $('mate-type').onchange = mateSources;
  mateSources();
  $('mate-form').onsubmit = (event) => {
    event.preventDefault();
    const mate = {
      parent: index,
      face,
      source: $('mate-source').value,
      u: value('mate-u'),
      v: value('mate-v'),
      twist: $('mate-twist').valueAsNumber,
    };
    const { maxU, maxV, round, radius } = partFace(body(), face);
    if (
      !Number.isFinite(mate.u) ||
      !Number.isFinite(mate.v) ||
      (round
        ? Math.hypot(mate.u, mate.v) > round
        : Math.abs(mate.u) > (radius ? Math.PI * radius : maxU) || Math.abs(mate.v) > maxV)
    ) {
      status('The mating point must be on the selected face.');
      return;
    }
    const next = structuredClone(design);
    next.bodies.push(newBody($('mate-type').value, mate));
    if (replace(next, true)) {
      select(next.bodies.length - 1, { face: partFaces(next.bodies.at(-1))[0], u: 0, v: 0 });
      showPane('shape');
      status('Faces mated. Set the dimensions of the new body.');
    }
  };

  function idle() {
    if (machine.plan || machine.qualification?.state === 'manual') {
      status('Finish machine motion before changing the part.');
      return false;
    }
    return true;
  }
  $('place-form').onsubmit = (event) => {
    event.preventDefault();
    if (!flush() || !idle() || !bounded()) return;
    const x = value('place-x'),
      y = value('place-y');
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      status('Enter numeric X and Y center coordinates.');
      return;
    }
    const placement = placePart(structuredClone(design), x, y);
    if (!machine.installPart(placement)) {
      disposePart(placement.group);
      status(machine.message);
      return;
    }
    dialog.close();
  };
  $('remove').onclick = () => {
    if (!idle()) return;
    machine.installPart(null);
    status('The granite is clear.');
  };

  return {
    open() {
      if (dialog.open) return;
      dialog.showModal();
      view ??= createPartView($('viewport'), select);
      rebuild(true);
      list();
      status('Select a face to place a hole or mate another body.');
    },
  };
}
