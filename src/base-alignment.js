import { alignmentAxes, alignmentFields, alignmentFrame, alignmentReferences, availableAlignmentReferences,
  defaultAlignment, manualAlignmentFromPoints, savedAlignment } from './alignment.js';
import { icon } from './icons.js';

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
  let plan, draft, capture;

  function populate() {
    for (const field of datums) {
      const choices = availableAlignmentReferences(field, plan.features);
      get(field).replaceChildren(new Option('', ''), ...choices.map(ref => new Option(alignmentReferences[ref], ref)));
    }
    for (const key of textFields) get(key).value = draft[key];
    for (const key of preferences) get(key).checked = draft[key];
  }

  function feedback(message = '') {
    execute.textContent = capture ? 'Apply recorded touches' : 'Execute Manual Run Now';
    get('automatic').disabled = draft.manual;
    const ready = alignmentFrame({ ...draft, automatic: true }, plan.features, machine.part);
    status.textContent = message || (capture ? instruction : ready
      ? draft.manual ? 'Recorded alignment ready' : draft.preset ? 'Placed part frame selected' : 'Datum assignment ready'
      : 'Choose datum references or open Special for the placed part frame.');
  }

  function finish(message) {
    if (!draft.manual) draft.measured = alignmentFrame({ ...draft, automatic: true }, plan.features, machine.part);
    apply(savedAlignment(draft), message);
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
      if (key !== 'name' && key !== 'comment') draft.preset = false;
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
      draft.manual = true;
      draft.preset = false;
      draft.measured = null;
      capture = { plan, draft, previousPoints: new Set(machine.points) };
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
      if (!draft.name) draft.name = current.name.trim();
      populate();
      toggle(get('special'), get('special-options'), false);
      toggle(get('comment-toggle'), get('comment-area'), Boolean(draft.comment));
      feedback();
      dialog.showModal();
    },
  };
}
