import { formatInches, millimetersPerInch as inch } from './calibration.js';
import {
  faceName,
  attachPart,
  borePositions,
  faceCoordinates,
  maxPatternCount,
  patternSize,
  prismDatum,
  holeFits,
  newBody,
  newPart,
  partFaces,
  placePart,
  disposePart,
  shapes,
  validPart,
} from './part-model.js';
import { createPartView } from './part-view.js';
import { icon } from './icons.js';
import { partThumbnail } from './part-thumbnail.js';

const catalogKey = 'accura.parts.v1';
const shapeOptions = Object.entries(shapes)
  .map(([key, shape]) => `<option value="${key}">${shape.label}</option>`)
  .join('');
const length = (label, id, value = '') =>
  `<label>${label}<input id="${id}" type="number" step="any" inputmode="none" value="${value}"></label>`;

const axisText = (axis, suffix) =>
  `<span data-part-axis="${axis}" data-axis-suffix="${suffix}">${axis === 'first' ? 'X' : 'Y'}${suffix}</span>`;
const axisLength = (axis, suffix, id, value) => length(axisText(axis, suffix), id, value);
const cloneId = 'clone-body';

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
          <button type="button" data-part-tab="import" aria-pressed="false">Import</button>
        </div>
        <div class="part-controls">
          <div class="part-selection" id="part-selection"><label>Body<select id="part-body"></select></label><label>Face<select id="part-face"></select></label></div>
          <section data-part-pane="shape">
            <label>Primitive <select id="part-shape">${shapeOptions}</select></label>
            <div id="part-dimensions"><div id="part-sizes" class="part-fields"></div>
              <div class="part-inline-actions"><button id="part-clone-body" type="button">Clone body</button><button id="part-remove-body" type="button">Remove body</button></div></div>
          </section>
          <section data-part-pane="hole" hidden>
            <form id="part-hole-form">
              <div class="part-fields">
                <label>Hole<select id="part-bores"></select></label>
                <label>Coordinates<select id="part-datum"><option value="corner">Part origin</option><option value="center">Face center</option></select></label>
                ${axisLength('first', ' (in)', 'part-hole-u')}${axisLength('second', ' (in)', 'part-hole-v')}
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
              <label>Pattern<select id="part-pattern"><option value="">Single</option><option value="linear">Linear array</option><option value="matrix">Matrix array</option><option value="polar">Polar array</option></select></label>
              <div id="part-pattern-fields" hidden>
                <div class="part-fields">
                  <label id="part-count-field">Count<input id="part-pattern-count" type="number" inputmode="none" min="2" max="${maxPatternCount}" step="1" value="4"></label>
                  <label id="part-column-field" hidden>${axisText('first', ' count')}<input id="part-columns" type="number" inputmode="none" min="2" max="12" step="1" value="2"></label>
                  <label id="part-row-field" hidden>${axisText('second', ' count')}<input id="part-rows" type="number" inputmode="none" min="2" max="12" step="1" value="2"></label>
                  <div id="part-linear-u">${axisLength('first', ' spacing (in)', 'part-step-u', '0.500000')}</div>
                  <div id="part-linear-v">${axisLength('second', ' spacing (in)', 'part-step-v', '0.000000')}</div>
                  <div id="part-polar-radius">${length('Radius (in)', 'part-radius', '0.625000')}</div>
                  <div id="part-polar-angle">${length('Start angle (°)', 'part-angle', '0')}</div>
                  <div id="part-polar-sweep">${length('Sweep (°)', 'part-sweep', '360')}</div>
                </div>
                <div class="part-skip"><span id="part-skip-caption">Tap a position to skip it</span><div id="part-skip-positions" aria-label="Pattern positions"></div></div>
              </div>
              <div class="part-hole-actions"><button type="submit" id="part-drill">Add hole</button><button type="button" id="part-clone-hole">Clone hole</button><button type="button" id="part-remove-hole">Remove hole</button></div>
            </form>
          </section>
          <section data-part-pane="mate" hidden>
            <h3>Saved part toolbox</h3>
            <div id="part-toolbox" class="part-toolbox" aria-label="Saved parts available for mating"></div>
            <p id="part-toolbox-empty" class="part-note" hidden>Save a part to add it to the toolbox.</p>
            <form id="part-mate-form">
              <label>Base body mating face<select id="part-mate-source"></select></label>
              <label class="part-check"><input id="part-mate-snap" type="checkbox" checked> Snap face centers</label>
              <div class="part-fields">${axisLength('first', ' offset (in)', 'part-mate-u')}${axisLength('second', ' offset (in)', 'part-mate-v')}
                ${length('Rotation (°)', 'part-mate-twist', '0')}</div>
              <button type="submit">Mate faces</button>
            </form>
          </section>
          <section data-part-pane="import" hidden>
            <form id="part-import-form">
              <label>3D file<input id="part-import-file" type="file" accept=".stl,.obj,.ply" required></label>
              <div class="part-fields">
                <label>File units<select id="part-import-units"><option value="in">Inches</option><option value="mm">Millimeters</option><option value="cm">Centimeters</option><option value="m">Meters</option></select></label>
                <label>File up axis<select id="part-import-up"><option value="z">Z up</option><option value="y">Y up</option></select></label>
              </div>
              <button id="part-import-submit" type="submit">Import mesh</button>
              <p class="part-note">STL, OBJ, or PLY with faces. Select the units used when the file was exported.</p>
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
  let datumPreference = 'corner',
    mateChoice = cloneId,
    clonedBody = null,
    clonedHole = null;
  const thumbnails = new WeakMap();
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
    if (pane === 'mate') renderToolbox();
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
    set('hole-u', (u - coordinates.u) * coordinates.xSign);
    set('hole-v', (v - coordinates.v) * coordinates.ySign);
  }

  function updateAxisLabels() {
    const [first, second] = basis().axes;
    for (const label of dialog.querySelectorAll('[data-part-axis]')) {
      const axis = label.dataset.partAxis === 'first' ? first : second;
      label.textContent = axis + label.dataset.axisSuffix;
    }
  }
  function patternCount() {
    return patternSize({
      type: $('pattern').value,
      count: $('pattern-count').valueAsNumber,
      columns: $('columns').valueAsNumber,
      rows: $('rows').valueAsNumber,
    });
  }
  function draftHole() {
    const { u, v, xSign, ySign } = basis();
    const hole = {
      face,
      u: value('hole-u') * xSign + u,
      v: value('hole-v') * ySign + v,
      diameter: value('hole-diameter'),
      depth: value('hole-depth'),
      through: $('hole-type').value === 'through',
    };
    if ($('counterbore').checked)
      hole.counterbore = { diameter: value('counter-diameter'), depth: value('counter-depth') };
    const type = $('pattern').value;
    if (type) {
      const count = patternCount();
      const skip = [...skips].filter((i) => i <= count).sort((a, b) => a - b);
      const stepU = value('step-u') * xSign,
        stepV = value('step-v') * ySign;
      if (type === 'linear') hole.pattern = { type, count, stepU, stepV, skip };
      else if (type === 'matrix')
        hole.pattern = {
          type,
          columns: $('columns').valueAsNumber,
          rows: $('rows').valueAsNumber,
          stepU,
          stepV,
          skip,
        };
      else {
        const direction = xSign * ySign,
          zeroAngle = xSign < 0 ? 180 : 0;
        hole.pattern = {
          type,
          count,
          radius: value('radius'),
          angle: zeroAngle + $('angle').valueAsNumber * direction,
          sweep: $('sweep').valueAsNumber * direction,
          skip,
        };
      }
    }
    return hole;
  }
  function skipButtons() {
    const count = patternCount();
    const positions = $('skip-positions');
    const matrix = $('pattern').value === 'matrix';
    positions.replaceChildren();
    positions.classList.toggle('part-matrix-positions', matrix);
    if (matrix) positions.style.setProperty('--part-matrix-columns', $('columns').valueAsNumber);
    $('skip-caption').textContent =
      count > maxPatternCount ? `Up to ${maxPatternCount} positions per pattern` : 'Tap a position to skip it';
    if (!Number.isInteger(count) || count < 2 || count > maxPatternCount) return;
    for (let i = 1; i <= count; i++) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.position = i;
      button.textContent = i;
      button.setAttribute('aria-label', 'Pattern position ' + i);
      button.setAttribute('aria-pressed', String(!skips.has(i)));
      positions.append(button);
    }
  }
  function holeButtons() {
    const selected = $('bores').value !== '';
    $('drill').hidden = selected;
    $('drill').textContent = $('pattern').value ? 'Add pattern' : 'Add hole';
    $('remove-hole').disabled = !selected;
    $('clone-hole').disabled = !selected;
    $('remove-hole').textContent =
      selected && body().holes[Number($('bores').value)].pattern ? 'Remove pattern' : 'Remove hole';
    $('depth-field').hidden = $('hole-type').value !== 'blind';
    $('counterbore-fields').hidden = !$('counterbore').checked;
    const type = $('pattern').value;
    $('pattern-fields').hidden = !type;
    for (const name of ['linear-u', 'linear-v']) $(name).hidden = type !== 'linear' && type !== 'matrix';
    $('count-field').hidden = type === 'matrix';
    $('column-field').hidden = $('row-field').hidden = type !== 'matrix';
    for (const name of ['polar-radius', 'polar-angle', 'polar-sweep']) $(name).hidden = type !== 'polar';
  }
  function refreshPreview() {
    if (!view || design.mesh) return;
    if (pane !== 'hole') {
      if (pane === 'mate') {
        const { xSign, ySign } = faceCoordinates(body(), face, false);
        view.select(index, face, value('mate-u') * xSign, value('mate-v') * ySign);
        return;
      }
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
    $('columns').value = current.pattern?.columns ?? 2;
    $('rows').value = current.pattern?.rows ?? 2;
    set('step-u', current.pattern?.stepU == null ? 0.5 * inch : current.pattern.stepU * coordinates.xSign);
    set('step-v', current.pattern?.stepV == null ? 0.5 * inch : current.pattern.stepV * coordinates.ySign);
    set('radius', current.pattern?.radius ?? 0.625 * inch);
    const direction = coordinates.xSign * coordinates.ySign;
    const zeroAngle = coordinates.xSign < 0 ? 180 : 0;
    $('angle').value = current.pattern?.angle == null ? 0 : (current.pattern.angle - zeroAngle) * direction;
    $('sweep').value = current.pattern?.sweep == null ? 360 : current.pattern.sweep * direction;
    skips = new Set(current.pattern?.skip ?? []);
    $('face').value = face;
    updateAxisLabels();
    skipButtons();
    holeButtons();
    refreshPreview();
  }
  function holeOptionLabel(hole, i) {
    return `${i + 1} · ${faceName(hole.face)} · Ø${formatInches(hole.diameter)} in${hole.pattern ? ' · ' + hole.pattern.type : ''}`;
  }
  function controls() {
    $('name').value = design.name;
    const imported = Boolean(design.mesh);
    $('selection').hidden = imported;
    for (const tab of dialog.querySelectorAll('[data-part-tab]'))
      tab.disabled = imported && ['shape', 'hole', 'mate'].includes(tab.dataset.partTab);
    if (imported) return;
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
    resetMateOffsets();
    if (pane === 'mate') renderToolbox();
    loadHole(clonedHole ? { ...clonedHole, face, u, v } : null);
  }
  function rebuild(fit = false) {
    if (!design.mesh && !partFaces(body()).includes(face)) {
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
    clonedBody = null;
    clonedHole = null;
    key = id;
    index = u = v = 0;
    face = design.mesh ? 'top' : partFaces(body())[0];
    rebuild(true);
    if (design.mesh) showPane('place');
    else if (pane === 'import' || pane === 'place') showPane('shape');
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
    if (pane === 'mate') renderToolbox();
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
      if (pane === 'mate') renderToolbox();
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
    const currentU = value('hole-u') * previous.xSign + previous.u,
      currentV = value('hole-v') * previous.ySign + previous.v;
    datumPreference = $('datum').value;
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
    clonedHole = null;
    loadHole(body().holes[$('bores').value]);
  };
  function holeChange() {
    holeButtons();
    refreshPreview();
    const id = $('bores').value;
    if (id === '') {
      if (clonedHole) clonedHole = draftHole();
      return;
    }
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
    if (['pattern-count', 'pattern', 'columns', 'rows'].some((id) => event.target === $(id))) {
      if (event.target === $('pattern')) {
        const type = $('pattern').value;
        if (type === 'linear' && value('step-v') === 0.5 * inch) set('step-v', 0);
        if (type === 'matrix' && value('step-v') === 0) set('step-v', 0.5 * inch);
      }
      const count = patternCount();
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
    else if (skips.size < patternCount() - 1) skips.add(position);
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
    clonedHole = null;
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
  $('clone-hole').onclick = () => {
    if (!flush()) return;
    clonedHole = structuredClone(draftHole());
    $('bores').value = '';
    loadHole(clonedHole);
    status('Hole copied. Choose another location, then add it.');
  };

  function cloneSource() {
    return { name: 'Clone selected body', bodies: [{ ...(clonedBody ?? body()), mate: null }] };
  }

  function mateSource() {
    return mateChoice === cloneId ? cloneSource() : catalog.find((item) => item.id === mateChoice && !item.design.mesh)?.design;
  }

  function showSourceFaces() {
    const source = mateSource();
    const current = $('mate-source').value;
    const faces = source ? partFaces(source.bodies[0]).filter((face) => face !== 'wall') : [];
    $('mate-source').replaceChildren(...faces.map((face) => new Option(faceName(face), face)));
    $('mate-source').value = faces.includes(current)
      ? current
      : faces.includes('bottom')
        ? 'bottom'
        : (faces[0] ?? '');
  }

  const thumbnailWatcher = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const tile = entry.target;
        const item = catalog.find((record) => record.id === tile.dataset.part);
        if (!item) {
          thumbnailWatcher.unobserve(tile);
          continue;
        }
        if (!thumbnails.has(item.design)) thumbnails.set(item.design, partThumbnail(item.design));
        const src = thumbnails.get(item.design);
        if (src) {
          tile.querySelector('img').src = src;
          tile.querySelector('img').hidden = false;
        }
        thumbnailWatcher.unobserve(tile);
      }
    },
    { root: $('toolbox') },
  );

  function renderToolbox() {
    const editable = catalog.filter((item) => !item.design.mesh);
    if (mateChoice !== cloneId && !editable.some((item) => item.id === mateChoice)) mateChoice = cloneId;
    const toolbox = $('toolbox');
    for (const child of toolbox.children) thumbnailWatcher.unobserve(child);
    toolbox.replaceChildren();
    $('toolbox-empty').hidden = Boolean(editable.length);
    for (const { id, design: source } of [{ id: cloneId, design: cloneSource() }, ...editable]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'part-brick';
      button.dataset.part = id;
      button.setAttribute('aria-pressed', String(id === mateChoice));
      const image = document.createElement('img');
      image.alt = '';
      image.hidden = true;
      const picture = document.createElement('span');
      picture.className = 'part-brick-picture';
      picture.innerHTML = icon('cube');
      picture.append(image);
      const name = document.createElement('span');
      name.textContent = source.name;
      button.append(picture, name);
      toolbox.append(button);
      if (id === cloneId) {
        const template = clonedBody ?? body();
        if (!thumbnails.has(template)) thumbnails.set(template, partThumbnail(source));
        const src = thumbnails.get(template);
        if (src) {
          image.src = src;
          image.hidden = false;
        }
      } else thumbnailWatcher.observe(button);
    }
    showSourceFaces();
  }

  $('toolbox').onclick = (event) => {
    const button = event.target.closest('button[data-part]');
    if (!button) return;
    mateChoice = button.dataset.part;
    if (mateChoice === cloneId) {
      clonedBody = structuredClone(body());
      status(`Copied body ${index + 1}. Choose the target face and mate the copy.`);
      renderToolbox();
      $('toolbox').firstElementChild.focus();
      return;
    }
    for (const tile of $('toolbox').children) tile.setAttribute('aria-pressed', String(tile === button));
    showSourceFaces();
  };

  function resetMateOffsets() {
    const { xSign, ySign } = faceCoordinates(body(), face, false);
    const snap = $('mate-snap').checked;
    $('mate-u').disabled = $('mate-v').disabled = snap;
    set('mate-u', snap ? 0 : u * xSign);
    set('mate-v', snap ? 0 : v * ySign);
  }
  $('mate-snap').onchange = () => {
    resetMateOffsets();
    refreshPreview();
  };
  for (const id of ['mate-u', 'mate-v']) $(id).oninput = refreshPreview;
  $('clone-body').onclick = () => {
    if (!flush()) return;
    clonedBody = structuredClone(body());
    mateChoice = cloneId;
    showPane('mate');
    status(`Copied body ${index + 1}. Choose the target face and mate the copy.`);
  };
  $('mate-form').onsubmit = (event) => {
    event.preventDefault();
    const source = mateSource();
    if (!source) return;
    const { xSign, ySign } = faceCoordinates(body(), face, false);
    const snap = $('mate-snap').checked;
    const mate = {
      parent: index,
      face,
      source: $('mate-source').value,
      u: snap ? 0 : value('mate-u') * xSign,
      v: snap ? 0 : value('mate-v') * ySign,
      twist: $('mate-twist').valueAsNumber,
    };
    const next = attachPart(design, source, mate);
    if (!next) {
      status('Choose a point on the target face. Assemblies hold up to 16 bodies.');
      return;
    }
    clonedHole = null;
    const newIndex = design.bodies.length;
    if (replace(next, true)) {
      select(newIndex, { face: partFaces(next.bodies[newIndex])[0], u: 0, v: 0 });
      showPane('shape');
      status(`Mated ${source.name}.`);
    }
  };

  function idle() {
    if (machine.plan || machine.qualification?.state === 'manual') {
      status('Finish machine motion before changing the part.');
      return false;
    }
    return true;
  }
  $('import-form').onsubmit = async (event) => {
    event.preventDefault();
    if (!flush()) return;
    const input = $('import-file');
    const file = input.files[0];
    if (!file) return;
    $('import-submit').disabled = true;
    const previousDesign = design;
    const options = { units: $('import-units').value, up: $('import-up').value };
    try {
      const { importPartMesh, maxMeshFileSize } = await import('./mesh-import.js');
      if (file.size > maxMeshFileSize) throw new Error('The file is larger than 32 MB.');
      const next = importPartMesh(file.name, await file.arrayBuffer(), options);
      if (design !== previousDesign || !dialog.open) return;
      reset(next);
      input.value = '';
      status(`Imported ${next.name} · ${next.mesh.triangles.toLocaleString()} triangles. Choose where to place it.`);
    } catch (error) {
      status(error instanceof Error ? error.message : 'The mesh could not be read.');
    } finally {
      $('import-submit').disabled = false;
    }
  };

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
      status(design.mesh ? 'Imported mesh ready to place on the granite.' : 'Select a face to place a hole or mate another body.');
    },
  };
}
