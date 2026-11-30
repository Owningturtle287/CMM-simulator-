import { formatInches, millimetersPerInch as inch } from './calibration.js';
import {
  faceName,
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
    <header class="part-header"><div><h2 id="part-title">Part workshop</h2><small>Model and place parts · inches</small></div>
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
        <div class="part-view-hint">Tap a face to work on it · Drag to orbit</div>
        <button id="part-fit" type="button">${icon('expand')} Fit</button>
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
            <h3>Body dimensions</h3><label>Primitive <select id="part-shape">${shapeOptions}</select></label>
            <form id="part-dimensions"><div id="part-sizes" class="part-fields"></div>
              <button type="submit">Apply dimensions</button><button id="part-remove-body" type="button">Remove body</button></form>
          </section>
          <section data-part-pane="hole" hidden>
            <h3>Drill the selected face</h3>
            <form id="part-hole-form">
              <label>Hole<select id="part-bores"></select></label>
              <div class="part-fields">${length('Offset U (in)', 'part-hole-u')}${length('Offset V (in)', 'part-hole-v')}
                ${length('Diameter (in)', 'part-hole-diameter', '0.250000')}${length('Depth (in)', 'part-hole-depth', '0.500000')}</div>
              <label class="part-check"><input id="part-through" type="checkbox" checked> Through hole</label>
              <button type="submit" id="part-drill">Add hole</button><button type="button" id="part-remove-hole">Remove hole</button>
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
  let catalog = [];
  try {
    const stored = JSON.parse(localStorage.getItem(catalogKey));
    if (Array.isArray(stored))
      catalog = stored.filter((item) => typeof item?.id === 'string' && validPart(item.design));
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
  function showPane(name) {
    for (const tab of dialog.querySelectorAll('[data-part-tab]'))
      tab.setAttribute('aria-pressed', String(tab.dataset.partTab === name));
    for (const pane of dialog.querySelectorAll('[data-part-pane]')) pane.hidden = pane.dataset.partPane !== name;
  }
  function holeButtons() {
    const selected = $('bores').value !== '';
    $('drill').textContent = selected ? 'Update hole' : 'Add hole';
    $('remove-hole').disabled = !selected;
    $('hole-depth').disabled = $('through').checked;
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
    $('bores').replaceChildren(
      new Option('New hole', ''),
      ...body().holes.map(
        (hole, i) => new Option(`${i + 1} · ${faceName(hole.face)} · Ø${formatInches(hole.diameter)} in`, i),
      ),
    );
    for (const tab of ['hole', 'mate']) {
      set(tab + '-u', u);
      set(tab + '-v', v);
    }
    holeButtons();
    view?.select(index, face, u, v);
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
    index = nextIndex;
    ({ face, u, v } = point);
    controls();
    status(`Body ${index + 1} · ${faceName(face)} selected`);
  }
  function reset(next, id = '') {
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
  $('close').onclick = () => dialog.close();
  dialog.addEventListener('close', close);
  $('name').oninput = () => {
    design.name = $('name').value;
  };
  $('new').onclick = () => {
    reset(newPart());
    status('New part created.');
  };
  $('save').onclick = () => {
    if (!bounded()) return;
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
  $('fit').onclick = () => rebuild(true);
  $('shape').onchange = () => {
    design.bodies[index] = newBody($('shape').value);
    face = partFaces(body())[0];
    u = v = 0;
    rebuild(true);
  };
  $('dimensions').onsubmit = (event) => {
    event.preventDefault();
    const next = structuredClone(design);
    for (const [id] of shapes[body().type].fields) next.bodies[index].size[id] = value('size-' + id);
    if (replace(next, true)) status('Dimensions applied.');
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
  $('through').onchange = holeButtons;
  $('bores').onchange = () => {
    if ($('bores').value !== '') {
      const hole = body().holes[Number($('bores').value)];
      ({ face, u, v } = hole);
      $('face').value = face;
      set('hole-u', u);
      set('hole-v', v);
      set('hole-diameter', hole.diameter);
      set('hole-depth', hole.depth);
      $('through').checked = hole.through;
      view?.select(index, face, u, v);
    }
    holeButtons();
  };
  $('hole-form').onsubmit = (event) => {
    event.preventDefault();
    const hole = {
      face,
      u: value('hole-u'),
      v: value('hole-v'),
      diameter: value('hole-diameter'),
      depth: value('hole-depth'),
      through: $('through').checked,
    };
    if (!holeFits(body(), hole)) {
      status('The bore must fit inside the selected face. Check offsets and diameter.');
      return;
    }
    const next = structuredClone(design);
    const holes = next.bodies[index].holes;
    if ($('bores').value === '') holes.push(hole);
    else holes[Number($('bores').value)] = hole;
    if (replace(next)) status(`Hole cut on ${faceName(face)}.`);
  };
  $('remove-hole').onclick = () => {
    const next = structuredClone(design);
    next.bodies[index].holes.splice(Number($('bores').value), 1);
    if (replace(next)) status('Hole removed.');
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
    if (!idle() || !bounded()) return;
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
