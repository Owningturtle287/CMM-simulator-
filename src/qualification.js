import { icon } from './icons.js';
import { cmmCoordinates, masterStylus, ports, stylusLabel } from './machine.js';
import { formatInches, formatMeasurement, millimetersPerInch, pressureLimits, qualificationModes, sphereOrientations, systemStyli } from './calibration.js';

const modes = Object.entries(qualificationModes);
const date = value => value ? new Date(value).toLocaleDateString() : '—';

function readout(group, rows) {
  return `<dl class="qualification-readout">${rows.map(([id, label, tip]) =>
    `<div><dt${tip ? ` title="${tip}"` : ''}>${label}</dt><dd id="qual-${group}-${id}">—</dd></div>`).join('')}</dl>`;
}

const offsets = [
  ['x', 'X', 'X offset in the configured coordinate frame'],
  ['y', 'Y', 'Y offset in the configured coordinate frame'],
  ['z', 'Z', 'Z offset in the configured coordinate frame'],
];

export function qualificationLayout() {
  return `<dialog id="qualification-dialog" aria-labelledby="qualification-title">
    <header class="qualification-head">
      <div><h2 id="qualification-title">Probing system qualification</h2><p>VAST XT gold · Sphere geometry</p></div>
      <button type="button" class="icon-button" id="close-qualification" aria-label="Close qualification">${icon('cross')}</button>
    </header>
    <div class="qualification-toolbar" aria-label="Qualification tools">
      <button type="button" id="qual-change-system" title="Mount another stylus system from the rack">${icon('rack')} Change system</button>
      <button type="button" id="qual-cnc" title="Automatically re-qualify a previously qualified stylus">${icon('play')} CNC re-qualify</button>
      <button type="button" id="qual-limit-toggle">${icon('range')} Set Limit Values</button>
      <button type="button" id="qual-watch">${icon('front')} View machine</button>
    </div>
    <div class="qualification-body">
      <div class="qualification-setup">
        <div><span class="qualification-label">Stylus system</span><b class="qualification-mounted" id="qual-system">No stylus mounted</b></div>
        <label>Mode <select id="qual-mode">${modes.map(([id, spec]) => `<option value="${id}">${spec.label}</option>`).join('')}</select></label>
        <label>Parameter <select id="qual-parameter"><option value="standard">Standard</option><option value="custom">Custom</option></select></label>
        <label>Stylus name / no. <span class="qualification-tip"><select id="qual-tip" aria-label="Stylus name / no."></select><output id="qual-tip-no" for="qual-tip">—</output></span></label>
        <div><span class="qualification-label">Sphere No. / orientation</span>
          <output class="qualification-mounted" id="qual-orientation"></output>
        </div>
        <div><span class="qualification-label">Sphere coverage (°)</span><output class="qualification-mounted" id="qual-coverage"></output></div>
      </div>
      <div class="qualification-parameters" id="qual-custom" hidden>
        <label>Probing dynamics (%) <input type="number" inputmode="none" id="qual-dynamics" min="10" max="100" step="any" value="100.000000"></label>
      </div>
      <div class="qualification-commands">
        <button type="button" id="qual-run">Qualify stylus</button>
        <button type="button" id="qual-activate">Change stylus pos.</button>
        <button type="button" id="qual-locate">Ref. sphere position</button>
        <button type="button" id="qual-cancel" hidden>Stop qualification</button>
      </div>
      <form id="qualification-limits" class="qualification-parameters" hidden>
        <label>Maximum sigma (in) <input type="number" inputmode="none" id="qual-limit-sigma" min="0" step="any" required></label>
        <label>Maximum radius error (in) <input type="number" inputmode="none" id="qual-limit-radius" min="0" step="any" required></label>
        <button type="submit">Apply limits</button>
      </form>

      <div class="qualification-results">
        <section class="qualification-card" aria-labelledby="qual-stylus-heading">
          <h3 id="qual-stylus-heading">Stylus <small>Lengths in inches</small></h3>
          <p id="qual-result-state">Not qualified</p>
          ${readout('result', [
            ['name', 'Name'], ['date', 'Date'], ['pressure', 'Pressure limit (mN)'],
            ['dynamic', 'Dynamic qualification', 'Whether a dynamic scan was completed during qualification'],
            ['r', 'R · Ball radius', 'Fitted stylus ball radius'],
            ['s', 'S · Sigma', 'Standard deviation of the sphere-fit residuals'],
            ...offsets.map(([id, label]) => [id, label, 'Stylus ball-center offset relative to the MasterProbe']),
            ['type', 'Type'],
          ])}
        </section>
        <section class="qualification-card" aria-labelledby="qual-sphere-heading">
          <h3 id="qual-sphere-heading">Reference sphere <small>Lengths in inches</small></h3>
          <p id="qual-sphere-state"></p>
          ${readout('sphere', [
            ['temperature', 'Temp. (°C)'], ['serial', 'Serial No.'], ['date', 'Date'],
            ['r', 'R · Radius', 'Certified reference sphere radius used by the simulator'],
            ['s', 'S · Sigma', 'Standard deviation of the locating touches'],
            ...offsets.map(([id, label]) => [id, label, 'Located sphere center in CMM coordinates']),
            ['tilt', 'Tilt (°)'], ['rotate', 'Rotate (°)'],
          ])}
        </section>
      </div>
    </div>
    <footer class="qualification-footer">
      <div id="qual-message" role="status"></div>
      <button type="button" id="qual-done">OK</button>
    </footer>
  </dialog>
  <dialog id="qualification-steps" aria-labelledby="qual-step-title">
    <form id="qual-step-form" novalidate>
      <header class="qualification-head"><h2 id="qual-step-title"></h2></header>
      <div class="qualification-body">
        <p id="qual-step-target"></p>
        <div class="qualification-step-fields" data-qual-step="direction" hidden>
          <label>Sphere direction
            <select id="qual-step-orientation">${sphereOrientations.map(pose => `<option value="${pose.number}">Position ${pose.number} · ${pose.rotate}° rotation</option>`).join('')}</select>
          </label>
          <label>Sphere coverage (°)
            <input type="number" id="qual-step-coverage" min="60" max="180" step="any" inputmode="none">
          </label>
        </div>
        <div class="qualification-step-fields" data-qual-step="pressure" hidden>
          <label>Pressure limit (mN)
            <select id="qual-step-pressure">${pressureLimits.map(pressure => `<option value="${pressure}">${pressure} mN</option>`).join('')}</select>
          </label>
        </div>
        <p data-qual-step="confirm" hidden>Hit ok to execute measurement</p>
        <p id="qual-step-message" role="status"></p>
      </div>
      <footer class="qualification-footer">
        <button type="button" id="qual-step-cancel">Cancel</button>
        <button type="button" id="qual-step-back">Back</button>
        <button type="submit" id="qual-step-next">Continue</button>
      </footer>
    </form>
  </dialog>`;
}

export function setupQualification(machine, changeSystem, leaveWorkstation, releaseInputs) {
  const dialog = document.querySelector('#qualification-dialog');
  const find = id => dialog.querySelector('#qual-' + id);
  const elements = Object.fromEntries([
    'system', 'mode', 'parameter', 'tip', 'tip-no', 'coverage', 'custom', 'dynamics', 'run', 'activate',
    'locate', 'orientation', 'limit-sigma', 'limit-radius', 'limit-toggle', 'change-system', 'cnc', 'watch', 'cancel',
    'message', 'result-state', 'sphere-state',
  ].map(id => [id, find(id)]));
  const modeOptions = [...elements.mode.options];
  const limits = dialog.querySelector('#qualification-limits');
  const drawers = {
    result: ['name', 'date', 'pressure', 'dynamic', 'r', 's', 'x', 'y', 'z', 'type'],
    sphere: ['temperature', 'serial', 'date', 'r', 's', 'x', 'y', 'z', 'tilt', 'rotate'],
  };
  const fields = Object.fromEntries(Object.entries(drawers).map(([group, keys]) =>
    [group, Object.fromEntries(keys.map(id => [id, find(`${group}-${id}`)]))]));
  let mounted;
  let feedback = '';

  function write(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function writeFields(group, values) {
    for (const [id, value] of Object.entries(values)) write(fields[group][id], value);
  }

  function close() {
    dialog.close();
  }

  function watch(focusProbe = false) {
    close();
    leaveWorkstation(focusProbe);
  }

  const wizard = document.querySelector('#qualification-steps');
  const step = id => wizard.querySelector('#qual-step-' + id);
  const stepFields = [...wizard.querySelectorAll('[data-qual-step]')];
  const phases = { direction: 'Set reference sphere direction', pressure: 'Set pressure limit', confirm: 'Execute measurement' };
  let draft;
  let phase;

  function showStep(next) {
    phase = next;
    write(step('title'), phases[next]);
    write(step('target'), next === 'confirm'
      ? `${draft.label} · Position ${draft.number} · ${draft.pressure} mN`
      : draft.label);
    write(step('message'), '');
    for (const field of stepFields) field.hidden = field.dataset.qualStep !== next;
    step('back').hidden = next === (draft.master ? 'direction' : 'pressure');
    write(step('next'), next === 'confirm' ? 'OK' : 'Continue');
    (next === 'direction' ? step('orientation') : next === 'pressure' ? step('pressure') : step('next')).focus();
  }

  function begin(master = false, mode = elements.mode.value) {
    releaseInputs();
    const tip = master ? 1 : Number(elements.tip.value);
    const system = master ? masterStylus.id : machine.loaded;
    const blocked = machine.qualificationBlocker(mode, tip, master);
    const coverage = machine.sphereRecords[machine.sphereNumber]?.coverage ?? machine.calibration?.coverage ?? 180;
    const dynamics = dialog.open && elements.parameter.value === 'custom' ? elements.dynamics.valueAsNumber : 100;
    if (blocked || !(dynamics >= 10 && dynamics <= 100)) {
      feedback = blocked || 'Enter probing dynamics from 10% to 100%.';
      machine.report(feedback);
      update();
      return;
    }
    const tipLabel = master ? '' : ` · ${elements.tip.selectedOptions[0].textContent}`;
    draft = { master, mode, tip, system, label: `${stylusLabel(ports[system - 1])}${tipLabel}`,
      number: machine.sphereNumber, coverage, dynamics, pressure: machine.pressureLimit(system, tip) };
    step('orientation').value = String(draft.number);
    step('coverage').value = formatMeasurement(coverage);
    step('pressure').value = String(draft.pressure);
    wizard.showModal();
    showStep(master ? 'direction' : 'pressure');
  }

  step('cancel').addEventListener('click', () => wizard.close());
  step('back').addEventListener('click', () => showStep(phase === 'confirm' ? 'pressure' : 'direction'));
  step('form').addEventListener('submit', event => {
    event.preventDefault();
    if (phase === 'direction') {
      if (!step('coverage').checkValidity() || !Number.isFinite(step('coverage').valueAsNumber)) {
        write(step('message'), 'Enter sphere coverage from 60° to 180°.');
        return;
      }
      draft.number = Number(step('orientation').value);
      draft.coverage = step('coverage').valueAsNumber;
      showStep('pressure');
    } else if (phase === 'pressure') {
      draft.pressure = Number(step('pressure').value);
      showStep('confirm');
    } else {
      if (!draft.master && (machine.loaded !== draft.system || machine.sphereNumber !== draft.number)) {
        write(step('message'), 'The mounted stylus or reference sphere changed. Reopen the setup.');
        return;
      }
      const started = draft.master ? machine.startMasterCalibration(draft) : machine.startStylusQualification(draft);
      if (!started) {
        write(step('message'), machine.message);
        return;
      }
      wizard.close();
      feedback = '';
      watch(true);
      update();
    }
  });

  elements['change-system'].addEventListener('click', changeSystem);
  elements.watch.addEventListener('click', () => watch());
  elements.cnc.addEventListener('click', () => {
    const previous = machine.stylusQualification(Number(elements.tip.value));
    const method = previous?.dynamic ? 'dynamic-repeat' : previous?.mode === 'tensor' || previous?.mode === 'tensor-repeat' ? 'tensor-repeat' : 'geometry-repeat';
    elements.mode.value = method;
    begin(false, method);
  });
  elements.run.addEventListener('click', () => {
    if (machine.qualification?.state === 'manual') {
      if (!machine.finishManualQualification()) feedback = machine.message;
      update();
    } else begin();
  });
  elements.activate.addEventListener('click', () => {
    if (machine.selectStylusTip(Number(elements.tip.value))) feedback = machine.message;
    update();
  });
  elements.locate.addEventListener('click', () => {
    begin(true, qualificationModes[elements.mode.value]?.dynamic ? 'dynamic' : 'tensor');
  });
  elements.cancel.addEventListener('click', () => {
    if (['manual', 'running'].includes(machine.qualification?.state)) machine.abort();
    feedback = '';
    update();
  });
  elements.parameter.addEventListener('change', () => { feedback = ''; update(); });
  elements.mode.addEventListener('change', () => { feedback = ''; update(); });
  elements.tip.addEventListener('change', () => { feedback = ''; update(); });
  elements.dynamics.addEventListener('change', () => {
    if (Number.isFinite(elements.dynamics.valueAsNumber)) elements.dynamics.value = formatMeasurement(elements.dynamics.valueAsNumber);
    feedback = '';
    update();
  });
  elements['limit-toggle'].addEventListener('click', () => {
    limits.hidden = !limits.hidden;
    if (!limits.hidden) {
      elements['limit-sigma'].value = formatInches(machine.qualificationLimits.sigma);
      elements['limit-radius'].value = formatInches(machine.qualificationLimits.radiusError);
      elements['limit-sigma'].focus();
    }
  });
  limits.addEventListener('submit', event => {
    event.preventDefault();
    if (machine.plan || machine.qualification?.state === 'manual') return;
    const next = {
      sigma: elements['limit-sigma'].valueAsNumber * millimetersPerInch,
      radiusError: elements['limit-radius'].valueAsNumber * millimetersPerInch,
    };
    if (Object.values(next).some(value => !Number.isFinite(value) || value < 0)) {
      feedback = 'Enter finite, nonnegative limit values.';
      update();
      return;
    }
    machine.qualificationLimits = next;
    limits.hidden = true;
    feedback = 'Qualification limits saved for the next run.';
    update();
  });
  dialog.querySelector('#close-qualification').addEventListener('click', close);
  dialog.querySelector('#qual-done').addEventListener('click', close);

  function update() {
    if (!dialog.open) return;
    const system = ports[machine.loaded - 1];
    if (mounted !== machine.loaded) {
      elements.tip.replaceChildren(...systemStyli(system).map(tip => new Option(`${tip.name} · ${tip.direction}`, tip.no)));
      elements.tip.value = String(machine.mountedStylus);
      elements.mode.value = 'tensor';
      mounted = machine.loaded;
    }
    const tip = Number(elements.tip.value);
    const run = machine.qualification;
    const manual = run?.state === 'manual';
    const running = run?.state === 'running';
    const busy = Boolean(machine.plan) || manual;
    const result = machine.stylusQualification(tip);
    const sphere = machine.referenceSphere;
    const located = machine.sphereRecords[sphere.number];
    const ready = machine.qualificationBlocker(elements.mode.value, tip);
    const locateBlocker = machine.qualificationBlocker('tensor', 1, true);
    const custom = elements.parameter.value === 'custom';

    for (const option of modeOptions) {
      const spec = qualificationModes[option.value];
      const disabled = Boolean(spec.repeat && (!result?.passed || (spec.dynamic && !result.dynamic)));
      if (option.disabled !== disabled) option.disabled = disabled;
    }
    write(elements.system, system ? stylusLabel(system) : 'No stylus mounted');
    write(elements['tip-no'], tip ? String(tip) : '—');
    write(elements.orientation, `Position ${sphere.number} · ${sphere.rotate}°`);
    elements.tip.disabled = busy || !system;
    const coverage = running && run.kind === 'master' ? run.coverage : located?.coverage;
    write(elements.coverage, formatMeasurement(coverage));
    elements.mode.disabled = elements.parameter.disabled = elements.dynamics.disabled = busy;
    elements.custom.hidden = !custom;
    elements.activate.disabled = busy || !tip || tip === machine.mountedStylus;
    elements.activate.title = elements.tip.options.length <= 1 ? 'This stylus system has one tip.' : 'Activate the selected tip.';
    elements.locate.disabled = Boolean(locateBlocker);
    elements.locate.title = locateBlocker || 'Set the sphere direction and calibrate with the MasterProbe.';
    elements['change-system'].disabled = busy || !machine.drives || machine.stopped || machine.mode !== 'AUTO' || Boolean(machine.fault);
    elements['limit-toggle'].disabled = busy;
    if (busy) limits.hidden = true;
    elements.cnc.disabled = busy || !result?.passed || Boolean(ready);
    elements.cancel.hidden = !running && !manual;
    elements.run.disabled = manual ? run.samples.length < 4 : Boolean(ready);
    elements.run.title = manual ? 'Fit the collected reference sphere touches.' : ready || 'Run the selected qualification mode.';
    write(elements.run, manual ? 'Finish manual qualification' : 'Qualify stylus');

    write(elements['result-state'], result ? result.passed ? 'Qualified · Within limits' : 'Qualification outside limits' : 'Not qualified');
    elements['result-state'].dataset.status = result ? result.passed ? 'pass' : 'fail' : '';
    write(elements['sphere-state'], located ? 'Located with MasterProbe' : 'Awaiting MasterProbe calibration');
    const liveStylus = running && run.kind === 'stylus' && run.system === system?.id && run.tip === tip ? run.fit : null;
    const liveSphere = running && run.kind === 'master' ? run.fit : null;
    writeFields('result', {
      name: elements.tip.selectedOptions[0]?.textContent.split(' · ')[0] ?? '—',
      date: date(result?.at), pressure: result ? String(result.pressure) : '—', dynamic: result ? result.dynamic ? 'Complete' : 'Static' : '—',
      r: formatInches(result?.radius), s: formatInches(liveStylus?.sigma ?? result?.sigma),
      x: formatInches(result?.x), y: formatInches(result?.y), z: formatInches(result?.z),
      type: 'VAST-XT',
    });
    const center = located && cmmCoordinates(located);
    writeFields('sphere', {
      temperature: formatMeasurement(20), serial: '—', date: date(located?.at),
      r: formatMeasurement(sphere.radiusInches), s: formatInches(liveSphere?.sigma ?? located?.sigma),
      x: formatInches(center?.x), y: formatInches(center?.y), z: formatInches(center?.z),
      tilt: formatMeasurement(sphere.tilt), rotate: formatMeasurement(sphere.rotate),
    });
    const progress = running ? ` · ${run.samples.length}/${run.touches} touches${run.scanTotal ? ` · ${run.scans}/${run.scanTotal} scans` : ''}` : '';
    write(elements.message, manual ? feedback || `Manual qualification · ${run.samples.length} touches. Use SLOW and M-Point at the sphere.`
      : machine.plan ? machine.message + progress
        : feedback || (['complete', 'cancelled', 'failed'].includes(run?.state) ? machine.message : '')
          || ready || 'Ready to qualify.');
  }

  return {
    openMaster() { begin(true, 'dynamic'); },
    open() {
      releaseInputs();
      if (!dialog.open) dialog.showModal();
      feedback = '';
      update();
    },
    update,
  };
}
