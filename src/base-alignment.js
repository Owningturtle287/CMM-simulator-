import { alignmentAxes, alignmentFields, datumAlignment, alignmentReferences, availableAlignmentReferences,
  defaultAlignment, manualAlignmentFromPoints, savedAlignment, suggestedAlignmentAxes } from './alignment.js';
import { icon } from './icons.js';
import { datumTypes, fitDatum, sameFixture } from './datum-features.js';
import { formatInches } from './calibration.js';
import { featureAnalysis, serialFeature } from './feature-fit.js';
import { measuredDatums } from './measured-features.js';

const rowIcons = { spatial: 'cube', planar: 'rotarySettings', x: 'target', y: 'target', z: 'height' };

function datumRow([id, { label }]) {
  const axes = alignmentAxes[id];
  return `<div class="base-datum">
    <span class="base-datum-icon">${icon(rowIcons[id])}</span>
    <div>
      <div class="base-datum-label">
        <label for="base-${id}">${label}</label>
        ${axes ? `<select id="base-${id}Axis" aria-label="${label} axis"><option value=""></option>${axes.map(axis =>
          `<option value="${axis}">${axis} axis</option>`).join('')}</select>` : ''}
      </div>
      <select id="base-${id}" aria-label="${label} reference"></select>
    </div>
  </div>`;
}

export function baseAlignmentLayout() {
  return `<dialog id="base-alignment-dialog" aria-labelledby="base-alignment-title">
    <form id="base-alignment-form">
      <header class="base-alignment-head">
        <div>${icon('axes')}<h2 id="base-alignment-title">Base Alignment</h2></div>
        <button type="button" id="base-alignment-close" class="icon-button" aria-label="Close base alignment">${icon('cross')}</button>
      </header>
      <div class="base-alignment-body">
        <div class="base-alignment-identity">
          <label>Alignment name <input id="base-name" maxlength="64"></label>
          <div class="base-alignment-tools">
            <button type="button" id="base-special" aria-expanded="false" aria-controls="base-special-options">Special</button>
            <button type="button" id="base-comment-toggle" aria-expanded="false" aria-controls="base-comment-area">Comment</button>
          </div>
        </div>
        <div class="base-alignment-options" id="base-special-options" hidden>
          <button type="button" id="base-fixture">${icon('cube')} Use placed part frame</button>
          <p>XY zero at the part center. Z zero at the granite.</p>
        </div>
        <label class="base-alignment-options" id="base-comment-area" hidden>Alignment comment
          <textarea id="base-comment" rows="2" maxlength="640"></textarea>
        </label>
        <details class="base-measured-datums" id="base-measured-datums">
          <summary>Datum features from probed points</summary>
          <div class="base-fit-controls">
            <label>Feature type <select id="base-fit-type">${Object.entries(datumTypes).map(([id, type]) => `<option value="${id}">${type.label}</option>`).join('')}</select></label>
            <label>Feature name <input id="base-fit-name" maxlength="48" placeholder="Optional"></label>
            <button type="button" id="base-fit-add">Add datum</button>
          </div>
          <p id="base-fit-help"></p>
          <div id="base-fit-points" class="base-fit-points" role="group" aria-label="Touches for datum fitting"></div>
          <div class="base-fit-library">
            <label>Defined datums <select id="base-fit-library"></select></label>
            <button type="button" id="base-fit-remove">Remove datum</button>
          </div>
        </details>
        <div class="base-alignment-datums">${Object.entries(alignmentFields).map(datumRow).join('')}</div>
        <div class="base-alignment-run">
          <div>
            <label><input type="checkbox" id="base-manual"> Manual Alignment</label>
            <fieldset>
              <legend>Execute During Run As</legend>
              <label title="Resolve the nominal references when starting an inspection"><input type="checkbox" id="base-automatic"> Automatic Measurement</label>
              <label title="Use the selected origin as zero in the results"><input type="checkbox" id="base-zero"> Set base alignment to zero</label>
            </fieldset>
          </div>
          <button type="button" id="base-execute">${icon('play')} <span>Execute Manual Run Now</span></button>
        </div>
      </div>
      <footer class="base-alignment-footer">
        <p id="base-alignment-status" role="status"></p>
        <div><button type="submit" class="base-alignment-ok">OK</button><button type="button" id="base-reset">Reset</button></div>
      </footer>
    </form>
  </dialog>`;
}

export function setupBaseAlignment(machine, apply, viewMachine) {
  const dialog = document.querySelector('#base-alignment-dialog');
  const get = id => dialog.querySelector('#base-' + id);
  const datums = Object.keys(alignmentFields);
  const textFields = ['name', 'comment', ...datums, 'spatialAxis', 'planarAxis'];
  const preferences = ['manual', 'automatic', 'zero'];
  const status = get('alignment-status');
  const execute = get('execute').querySelector('span');
  const instruction = 'Touch the part top to capture two points. Touch the origin first, then a point along +X. Reopen Base Alignment to apply them.';
  let plan, draft, capture, datumDraft = [];
  const manualAxes = new Set();
  const savedDatums = () => [...datumDraft, ...measuredDatums(plan)];
  const fits = () => savedDatums().filter(datum => !machine.part || sameFixture(datum.fixture, machine.part));
  const touches = () => (plan.surfacePoints ?? []).filter(point => sameFixture(point.fixture, machine.part));
  const referenceFrame = () => datumAlignment(draft, plan.features, machine.part, fits());

  function populateFits() {
    const points = get('fit-points');
    points.replaceChildren();
    for (const [index, point] of touches().entries()) {
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.value = index;
      const xyz = [point.x, point.y, point.z].map(formatInches).join('  ');
      label.append(check, document.createTextNode(`Point ${index + 1}  ·  ${xyz} in`));
      points.append(label);
    }
    const library = get('fit-library');
    library.replaceChildren(new Option('Select datum', ''), ...datumDraft.map(datum => new Option(datum.name, datum.id)));
    get('fit-remove').disabled = !datumDraft.length;
    updateFitHelp();
  }

  function updateFitHelp() {
    const type = get('fit-type').value;
    const minimum = datumTypes[type].minimum;
    get('fit-help').textContent = touches().length
      ? ['cylinder','cone'].includes(type) ? 'Select six or more wall touches at two separated heights.'
        : type === 'point' ? 'Select one captured touch.'
        : `Select ${minimum} or more captured touches for this feature.`
      : 'Touch the placed workpiece in machine view to collect datum points.';
  }

  get('fit-type').addEventListener('change', updateFitHelp);
  get('fit-add').addEventListener('click', () => {
    const available = touches();
    const selected = [...get('fit-points').querySelectorAll('input:checked')].map(input => available[Number(input.value)]);
    const type = get('fit-type').value;
    const analysed = type === 'cone' ? featureAnalysis(selected) : null;
    const geometry = analysed?.type === 'cone' ? serialFeature(analysed) : fitDatum(type, selected);
    if (!geometry) return feedback('Select enough distinct touches for a stable datum fit.');
    const name = get('fit-name').value.trim() || `${datumTypes[type].label} ${datumDraft.length + 1}`;
    const datum = { ...geometry, name, id: 'datum:' + crypto.randomUUID(), fixture: selected[0].fixture };
    datumDraft.push(datum);
    draft.preset = false;
    get('fit-name').value = '';
    populateFits();
    populate();
    get('fit-library').value = datum.id;
    feedback(`${name} added. Assign it to the rotation or origin fields below.`);
  });
  get('fit-remove').addEventListener('click', () => {
    const id = get('fit-library').value;
    if (!id) return;
    datumDraft = datumDraft.filter(datum => datum.id !== id);
    if (datums.some(field => draft[field] === id)) draft.measured = null;
    for (const field of datums) if (draft[field] === id) {
      draft[field] = '';
      manualAxes.delete(field + 'Axis');
    }
    populateFits();
    populate();
    feedback('Datum removed.');
  });

  function fillAxes() {
    const choices = { ...draft };
    for (const axis of ['spatialAxis', 'planarAxis']) if (!manualAxes.has(axis)) choices[axis] = '';
    const suggested = suggestedAlignmentAxes(choices, plan.features, machine.part, fits());
    for (const [axis, value] of Object.entries(suggested)) {
      if (!manualAxes.has(axis)) get(axis).value = draft[axis] = value;
    }
  }

  function populate() {
    const byId = new Map(savedDatums().map(datum => [datum.id, datum.name]));
    const available = fits();
    for (const field of datums) {
      const choices = availableAlignmentReferences(field, plan.features, available);
      const assigned = draft[field];
      if (assigned && !choices.includes(assigned)) choices.push(assigned);
      get(field).replaceChildren(new Option('', ''), ...choices.map(ref =>
        new Option(alignmentReferences[ref] ?? byId.get(ref) ?? 'Saved datum', ref)));
    }
    for (const key of textFields) get(key).value = draft[key];
    for (const key of preferences) get(key).checked = draft[key];
    fillAxes();
  }

  function feedback(message = '') {
    execute.textContent = capture ? 'Apply recorded touches' : 'Execute Manual Run Now';
    get('automatic').disabled = draft.manual;
    const ready = draft.manual && draft.measured || referenceFrame();
    const offline = !machine.part && (ready || draft.preset || draft.measured ||
      draft.spatial && draft.x && draft.y && draft.z);
    status.textContent = message || (capture ? instruction : offline ? 'Saved alignment · place the workpiece to use it on the machine.' : ready
      ? draft.manual ? 'Recorded alignment ready' : draft.preset ? 'Placed part frame selected' : 'Datum assignment ready'
      : 'Choose a spatial datum and three origins. Add planar rotation when the part needs clocking.');
  }

  function finish(message) {
    if (!draft.manual) draft.measured = referenceFrame() ?? (!machine.part ? draft.measured : null);
    apply(savedAlignment(draft), message, datumDraft);
    capture = null;
    dialog.close();
  }

  function toggle(button, section, open = section.hidden) {
    section.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  for (const key of textFields) {
    get(key).addEventListener(get(key).tagName === 'SELECT' ? 'change' : 'input', () => {
      draft[key] = get(key).value;
      if (key !== 'name' && key !== 'comment') {
        draft.preset = false;
        draft.measured = null;
        if (key.endsWith('Axis')) {
          if (draft[key]) manualAxes.add(key);
          else manualAxes.delete(key);
        } else if (key === 'spatial' || key === 'planar') {
          manualAxes.delete(key + 'Axis');
        }
        fillAxes();
      }
      feedback();
    });
  }
  for (const key of preferences) {
    get(key).addEventListener('change', () => {
      draft[key] = get(key).checked;
      if (key === 'manual') {
        draft.measured = null;
        if (!draft.manual) capture = null;
      }
      feedback();
    });
  }

  get('special').addEventListener('click', () => toggle(get('special'), get('special-options')));
  get('comment-toggle').addEventListener('click', () => {
    toggle(get('comment-toggle'), get('comment-area'));
    if (!get('comment-area').hidden) get('comment').focus();
  });
  get('fixture').addEventListener('click', () => {
    capture = null;
    draft = { ...defaultAlignment(), name: draft.name, comment: draft.comment,
      automatic: draft.automatic, zero: draft.zero, preset: true };
    populate();
    toggle(get('special'), get('special-options'), false);
    feedback();
  });
  get('reset').addEventListener('click', () => {
    draft = defaultAlignment();
    manualAxes.clear();
    capture = null;
    populate();
    feedback('Alignment draft reset.');
  });
  get('alignment-close').addEventListener('click', () => dialog.close());
  get('alignment-form').addEventListener('submit', event => {
    event.preventDefault();
    finish('Base alignment settings saved.');
  });

  get('execute').addEventListener('click', () => {
    if (machine.plan || machine.qualification?.state === 'manual' || !machine.part || !machine.drives || machine.stopped || !machine.loaded) {
      feedback('Place a part, enable the drives and mount a stylus. Finish any active motion or qualification.');
      return;
    }
    if (!capture) {
      const measured = referenceFrame();
      if (measured && !draft.preset) {
        draft.manual = true;
        draft.measured = measured;
        finish('Manual base alignment set from datum features.');
        return;
      }
      draft.manual = true;
      draft.preset = false;
      draft.measured = null;
      capture = { plan, draft, datums: datumDraft, previousPoints: new Set(machine.points) };
      machine.report(instruction);
      dialog.close();
      viewMachine();
      return;
    }
    const points = machine.points.filter(point => !capture.previousPoints.has(point)).reverse();
    const measured = manualAlignmentFromPoints(points, machine.part);
    if (!measured) {
      feedback('Two distinct measurement touches on the part top are required. Use View machine to record the touches.');
      return;
    }
    draft.measured = measured;
    finish('Manual base alignment set from recorded touches.');
  });

  return {
    open(current) {
      plan = current;
      if (capture?.plan !== current) capture = null;
      draft = capture ? capture.draft : savedAlignment(current.alignment);
      manualAxes.clear();
      for (const axis of ['spatialAxis', 'planarAxis']) if (draft[axis]) manualAxes.add(axis);
      datumDraft = capture ? capture.datums : structuredClone(current.datums ?? []);
      if (!draft.name) draft.name = current.name.trim();
      populate();
      populateFits();
      toggle(get('special'), get('special-options'), false);
      toggle(get('comment-toggle'), get('comment-area'), Boolean(draft.comment));
      feedback();
      dialog.showModal();
    },
  };
}
