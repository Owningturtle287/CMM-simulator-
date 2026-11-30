import { alignedPoint } from './alignment.js';
import { formatInches, millimetersPerInch } from './calibration.js';
import { boxFrame, cadClearanceBox, clearanceIssue, clearanceOrder, orderClearanceFaces, planClearance, previewClearanceBox, reversedClearanceAxes, savedBox, teachPlane, testClearancePlane } from './clearance-box.js';
import { icon } from './icons.js';

export function clearanceLayout() {
  const inputs = (sign) => clearanceOrder.filter(key => key[0] === sign).map(key => {
    const label = key.replace('-', '−');
    return `<label class="cp-face-label"><span>${label}</span><input type="number" step="any" inputmode="decimal" data-cp-face="${key}" aria-label="${label} clearance in inches"></label>`;
  }).join('');
  return `<dialog id="clearance-dialog" aria-labelledby="clearance-title">
    <form id="clearance-form" novalidate>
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
          <fieldset><legend>+ faces · max (in)</legend>${inputs('+')}</fieldset>
          <fieldset><legend>− faces · min (in)</legend>${inputs('-')}</fieldset>
        </div>
        <p class="cp-preview-key" id="cp-preview-key" hidden>Light blue marks estimated faces.</p>
        <button type="button" id="cp-order" hidden>Order faces</button>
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
    <p id="cp-capture-error" role="alert" hidden></p>
    <p class="cp-preview-key" id="cp-teach-key">Light blue marks estimated faces.</p>
    <output id="cp-position" aria-label="Live coordinates in the selected alignment"></output>
    <div><button id="cp-review" type="button">Review</button><button id="cp-cancel-teach" type="button">Cancel</button></div>
  </aside>`;
}

export function setupClearance(machine, apply, viewMachine, returnToWorkstation, previewChanged) {
  const dialog = document.querySelector('#clearance-dialog');
  const hud = document.querySelector('#clearance-teach');
  const get = (id) => document.querySelector('#cp-' + id);
  const inputs = Object.fromEntries(Array.from(dialog.querySelectorAll('[data-cp-face]'), (input) => [input.dataset.cpFace, input]));
  let plan, draft, session, pendingReview;
  const frame = () => boxFrame(plan, machine.part, draft.alignment);
  const problem = () => clearanceIssue(draft, frame(), machine.part) ||
    planClearance({ ...plan, clearanceBox: draft }, machine).issue;
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const blank = (alignment) => ({ alignment, planes: {} });
  const captureError = get('capture-error');
  const warn = (message = '') => {
    write(captureError, message);
    captureError.hidden = !message;
  };

  function draftPreview(position, nextFace, activeFrame = frame()) {
    const margin = get('margin').valueAsNumber;
    return previewClearanceBox(draft, activeFrame, machine.part,
      (Number.isFinite(margin) && margin >= 0 ? margin : .4) * millimetersPerInch, position, nextFace);
  }

  function refreshPreview() {
    const preview = draftPreview();
    get('preview-key').hidden = !preview || preview.confirmed.length === clearanceOrder.length;
    get('order').hidden = !reversedClearanceAxes(draft).length;
    previewChanged();
  }
  function refresh(note = '') {
    get('alignment').value = draft.alignment;
    for (const [key, input] of Object.entries(inputs)) {
      input.value = Number.isFinite(draft.planes[key]) ? formatInches(draft.planes[key]) : '';
    }
    get('status').removeAttribute('data-invalid');
    write(get('status'), note || problem() || 'The box encloses the workpiece.');
    refreshPreview();
  }

  for (const [key, input] of Object.entries(inputs)) {
    input.addEventListener('focus', () => { get('test-face').value = key; });
    input.addEventListener('input', () => {
      draft.planes[key] = input.valueAsNumber * millimetersPerInch;
      get('status').removeAttribute('data-invalid');
      write(get('status'), problem() || 'The box encloses the workpiece.');
      refreshPreview();
    });
  }
  get('alignment').addEventListener('change', () => {
    draft = blank(get('alignment').value);
    refresh('Enter new values in the selected alignment.');
  });
  get('margin').addEventListener('input', refreshPreview);
  get('order').addEventListener('click', () => {
    draft = orderClearanceFaces(draft);
    refresh();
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
    const previous = draft;
    draft = blank(draft.alignment);
    const teaching = { index: 0, frame: activeFrame, part: machine.part, previous };
    session = teaching;
    warn();
    dialog.close();
    await viewMachine();
    if (session !== teaching) return;
    session.anchor = machine.tipPosition;
    machine.clearanceTeaching = true;
    hud.hidden = false;
    update();
  });

  function endTeaching(restore) {
    if (restore) draft = session.previous;
    session = null;
    hud.hidden = true;
    machine.clearanceTeaching = false;
    machine.clearancePreview = null;
  }

  function resume() {
    if (!pendingReview && !session) return;
    if (session) endTeaching(false);
    pendingReview = false;
    refresh();
    if (!dialog.open) dialog.showModal();
    previewChanged();
  }

  function review(restore) {
    if (!session) return;
    endTeaching(restore);
    pendingReview = true;
    returnToWorkstation();
  }
  get('review').addEventListener('click', () => review(false));
  get('cancel-teach').addEventListener('click', () => review(true));

  function update() {
    if (!session) {
      if (!machine.plan?.clearanceTest) machine.clearancePreview = null;
      return;
    }
    if (hud.hidden) return;
    if (session.part !== machine.part) {
      machine.clearancePreview = null;
      write(get('instruction'), 'The workpiece changed. Cancel teaching to start again.');
      return;
    }
    const { index } = session;
    const axis = clearanceOrder[index]?.[1];
    const corner = index < 3 ? 'Top rear right' : 'Bottom front left';
    write(get('progress'), `${index} / 6`);
    write(get('instruction'), axis
      ? `${corner} · Press right I-POS to record ${axis} in the ${draft.alignment === 'base' ? 'Base Alignment' : 'Machine frame'}.`
      : 'Six faces captured and assigned by coordinate. Review the box and press OK to save.');
    const tip = machine.tipPosition;
    if (session.index !== session.previewIndex || ['x','y','z'].some(axis => tip[axis] !== session.lastTip?.[axis])) {
      const moved = ['x','y','z'].some(axis => tip[axis] !== session.anchor[axis]);
      machine.clearancePreview = draftPreview(moved ? tip : null, clearanceOrder[index], session.frame);
      session.lastTip = tip;
      session.previewIndex = index;
    }
    get('teach-key').hidden = index === clearanceOrder.length;
    const position = alignedPoint(tip, session.frame);
    write(get('position'), ['x','y','z'].map(axis => `${axis.toUpperCase()} ${formatInches(position[axis])}`).join('  '));
  }

  get('test').addEventListener('click', () => {
    const issue = problem();
    if (issue) return write(get('status'), issue);
    if (!testClearancePlane(machine, draft, frame(), get('test-face').value)) return write(get('status'), machine.message);
    machine.plan.clearanceTest = true;
    machine.clearancePreview = draftPreview();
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
    if (issue) {
      get('status').setAttribute('data-invalid', '');
      write(get('status'), issue);
      return;
    }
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
    resume,
    capture() {
      if (!session) return undefined;
      if (hud.hidden) return false;
      if (session.index >= clearanceOrder.length) return machine.report('Six faces captured. Review the clearance box.');
      if (session.part !== machine.part || !machine.drives || machine.stopped || machine.fault ||
          machine.plan || !machine.loaded || machine.workContact) {
        warn('Position not captured. Retract from contact, clear any fault, and enable the drives before pressing I-POS again.');
        return false;
      }
      const axis = clearanceOrder[session.index][1];
      draft = teachPlane(draft, session.frame, machine.tipPosition, session.index++);
      warn();
      machine.report(`Clearance ${axis} coordinate recorded.`);
      if (session.index === 3) session.anchor = machine.tipPosition;
      update();
      return true;
    },
    preview() {
      return dialog.open ? draftPreview() : null;
    },
    get openForPreview() { return dialog.open; },
    reset(current) {
      if (plan === current) {
        draft = null;
        session = null;
        pendingReview = false;
        hud.hidden = true;
        machine.clearanceTeaching = false;
        machine.clearancePreview = null;
      }
    },
    update,
  };
}
