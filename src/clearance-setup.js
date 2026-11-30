import { alignedPoint } from './alignment.js';
import { formatInches, millimetersPerInch } from './calibration.js';
import { boxCorners, boxFrame, cadClearanceBox, clearanceIssue, clearanceOrder, planClearance, savedBox, teachPlane, testClearancePlane } from './clearance-box.js';
import { icon } from './icons.js';

export function clearanceLayout() {
  const inputs = (sign) => clearanceOrder.filter(key => key[0] === sign).map(key => {
    const label = key.replace('-', '−');
    return `<label class="cp-face-label"><span>${label}</span><input type="number" step="any" inputmode="decimal" data-cp-face="${key}" aria-label="${label} clearance in inches"></label>`;
  }).join('');
  return `<dialog id="clearance-dialog" aria-labelledby="clearance-title">
    <form id="clearance-form">
      <header class="base-alignment-head"><div>${icon('clearanceSettings')}<h2 id="clearance-title">Clearance Plane</h2></div>
        <button id="cp-close" type="button" class="icon-button" aria-label="Close clearance plane">${icon('cross')}</button>
      </header>
      <div class="cp-content">
        <div class="cp-frame-row">
          <label>Alignment<select id="cp-alignment" aria-label="Clearance alignment"><option value="base">Base Alignment</option><option value="machine">Machine frame</option></select></label>
          <label>CAD offset (in)<input id="cp-margin" type="number" step="any" min="0" inputmode="decimal" value="0.400000"></label>
          <button type="button" id="cp-cad">Clearance Plane from CAD model</button>
        </div>
        <div class="cp-box-fields">
          <fieldset><legend>Positive faces (in)</legend>${inputs('+')}</fieldset>
          <div class="cp-box-icon" aria-hidden="true">${icon('clearanceSettings')}</div>
          <fieldset><legend>Negative faces (in)</legend>${inputs('-')}</fieldset>
        </div>
        <div class="cp-commands">
          <button type="button" id="cp-teach">Teach with I-POS</button>
          <label>Test face<select id="cp-test-face" aria-label="Test face">${clearanceOrder.map(key => `<option>${key}</option>`).join('')}</select></label>
          <button type="button" id="cp-test">Test drive</button>
        </div>
      </div>
      <footer class="base-alignment-footer">
        <p id="cp-status" role="status"></p>
        <div><button type="submit" class="base-alignment-ok">OK</button><button type="button" id="cp-reset">Reset</button></div>
      </footer>
    </form>
  </dialog>`;
}

export function clearanceTeachLayout() {
  return `<aside class="clearance-teach" aria-label="Clearance plane teaching" id="clearance-teach" hidden>
    <div class="cp-teach-head"><b>Clearance Plane</b><output id="cp-progress"></output></div>
    <p id="cp-instruction" role="status"></p>
    <output id="cp-position" aria-label="Live coordinates in the selected alignment"></output>
    <div><button id="cp-review" type="button">Review</button><button id="cp-cancel-teach" type="button">Cancel</button></div>
  </aside>`;
}

export function setupClearance(machine, apply, viewMachine, returnToWorkstation, previewChanged) {
  const dialog = document.querySelector('#clearance-dialog');
  const hud = document.querySelector('#clearance-teach');
  const get = (id) => document.querySelector('#cp-' + id);
  const inputs = Object.fromEntries(Array.from(dialog.querySelectorAll('[data-cp-face]'), (input) => [input.dataset.cpFace, input]));
  let plan, draft, session, beforeTeach;
  const frame = () => boxFrame(plan, machine.part, draft.alignment);
  const problem = () => clearanceIssue(draft, frame(), machine.part) ||
    planClearance({ ...plan, clearanceBox: draft }, machine).issue;
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const blank = (alignment) => ({ alignment, planes: {} });

  function preview() {
    const corners = savedBox(draft) && (draft.alignment === 'machine' || frame()) ? boxCorners(draft, frame()) : null;
    if (session || machine.plan?.clearanceTest) machine.clearancePreview = corners;
    previewChanged();
    return corners;
  }
  function refresh(note = '') {
    get('alignment').value = draft.alignment;
    for (const [key, input] of Object.entries(inputs)) {
      input.value = Number.isFinite(draft.planes[key]) ? formatInches(draft.planes[key]) : '';
    }
    write(get('status'), note || problem() || 'The box encloses the workpiece.');
    preview();
  }

  for (const [key, input] of Object.entries(inputs)) {
    input.addEventListener('focus', () => { get('test-face').value = key; });
    input.addEventListener('input', () => {
      draft.planes[key] = input.valueAsNumber * millimetersPerInch;
      write(get('status'), problem() || 'The box encloses the workpiece.');
      preview();
    });
  }
  get('alignment').addEventListener('change', () => {
    draft = blank(get('alignment').value);
    refresh('Enter new values in the selected alignment.');
  });
  get('cad').addEventListener('click', () => {
    const next = cadClearanceBox(machine.part, draft.alignment, frame(), get('margin').valueAsNumber * millimetersPerInch);
    if (!next) return write(get('status'), 'Select a valid alignment and enter a nonnegative CAD offset.');
    draft = next;
    refresh('Six faces generated from the workpiece geometry.');
  });

  get('teach').addEventListener('click', async () => {
    if (machine.plan || machine.stopped || !machine.drives || !machine.loaded || !machine.part || machine.qualification?.state === 'manual') {
      return write(get('status'), 'Place a part, enable the drives, mount a stylus, and finish any active operation.');
    }
    const activeFrame = frame();
    if (draft.alignment === 'base' && !activeFrame) return write(get('status'), 'Set the Base Alignment or select the Machine frame.');
    beforeTeach = structuredClone(draft);
    draft = blank(draft.alignment);
    session = { index: 0, frame: activeFrame, part: machine.part };
    dialog.close();
    await viewMachine();
    if (!session) return;
    hud.hidden = false;
    update();
  });

  async function review(restore) {
    if (!session) return;
    if (restore) draft = beforeTeach;
    session = null;
    beforeTeach = null;
    hud.hidden = true;
    machine.clearancePreview = null;
    await returnToWorkstation();
    if (!dialog.open) {
      refresh();
      dialog.showModal();
    }
  }
  get('review').addEventListener('click', () => review(false));
  get('cancel-teach').addEventListener('click', () => review(true));

  function update() {
    if (!session) {
      if (!machine.plan?.clearanceTest) machine.clearancePreview = null;
      return;
    }
    if (session.part !== machine.part) {
      write(get('instruction'), 'The workpiece changed. Cancel teaching to start again.');
      return;
    }
    const { index } = session;
    const key = clearanceOrder[index]?.replace('-', '−');
    const corner = index < 3 ? 'Top rear right' : 'Bottom front left';
    write(get('progress'), `${index} / 6`);
    write(get('instruction'), key ? `${corner} · Press right I-POS for ${key}.` : 'Six faces captured. Review the box and press OK to save.');
    const position = alignedPoint(machine.tipPosition, session.frame);
    write(get('position'), ['x','y','z'].map(axis => `${axis.toUpperCase()} ${formatInches(position[axis])}`).join('  '));
  }

  get('test').addEventListener('click', () => {
    const issue = problem();
    if (issue) return write(get('status'), issue);
    if (!testClearancePlane(machine, draft, frame(), get('test-face').value)) return write(get('status'), machine.message);
    machine.plan.clearanceTest = true;
    preview();
    dialog.close();
    viewMachine();
  });
  get('reset').addEventListener('click', () => {
    draft = blank(draft.alignment);
    refresh('Clearance draft reset.');
  });
  get('close').addEventListener('click', () => dialog.close());
  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const issue = problem();
    if (issue) return write(get('status'), issue);
    apply(savedBox(draft));
    dialog.close();
  });
  dialog.addEventListener('close', previewChanged);

  return {
    open(current) {
      if (plan !== current || !draft) {
        plan = current;
        draft = plan.clearanceBox ? structuredClone(plan.clearanceBox) : blank(boxFrame(plan, machine.part, 'base') ? 'base' : 'machine');
        if (!plan.clearanceBox && Number.isFinite(plan.clearance) && machine.part && (draft.alignment === 'machine' || frame())) {
          draft = cadClearanceBox(machine.part, draft.alignment, frame(), plan.clearance);
        }
      }
      refresh();
      dialog.showModal();
      previewChanged();
    },
    capture() {
      if (!session) return undefined;
      if (session.index >= clearanceOrder.length) return machine.report('Six faces captured. Review the clearance box.');
      if (session.part !== machine.part || !machine.drives || machine.stopped || machine.fault ||
          machine.plan || !machine.loaded || machine.workContact) {
        return machine.report('Position capture is unavailable. Retract the stylus and finish current motion.');
      }
      const key = clearanceOrder[session.index];
      draft = teachPlane(draft, session.frame, machine.tipPosition, session.index++);
      machine.report(`Clearance ${key} recorded.`);
      preview();
      update();
      return true;
    },
    preview() {
      if (!dialog.open || !savedBox(draft) || (draft.alignment === 'base' && !frame())) return null;
      return boxCorners(draft, frame());
    },
    get openForPreview() { return dialog.open; },
    reset(current) {
      if (plan === current) {
        draft = null;
        session = null;
        beforeTeach = null;
        hud.hidden = true;
        machine.clearancePreview = null;
      }
    },
    update,
  };
}
