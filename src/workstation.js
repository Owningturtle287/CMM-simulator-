import html2canvas from 'html2canvas';
import { programFilesLayout, setupProgramFiles } from './program-files.js';
import { axes, cmmCoordinates, cmmOrigin, ports, stylusLabel } from './machine.js';
import { icon } from './icons.js';
import { defaultPlan, heightTolerance, inspectionBlocker, inspectionResults, runInspection } from './inspection.js';
import { createInspectionView } from './inspection-view.js';
import { formatInches, millimetersPerInch } from './calibration.js';
import { alignedPoint, frameBasis, planFrame, workspaceFrame } from './alignment.js';
import { planClearance, resolveClearanceBox } from './clearance-box.js';
import { clearanceLayout, setupClearance } from './clearance-setup.js';
import { measuredFeatureLayout, setupMeasuredFeature } from './measured-feature-detail.js';
import { deleteFeature, duplicateFeature, featureContacts, featureName, finishMeasuredFeature, fitFeature, observeTouch, undoLastTouch } from './measured-features.js';
import { removePointLogEntries, replayFeatures } from './feature-replay.js';
import { inspectionContextLayout, setupInspectionContext } from './inspection-context.js';
import { featureTypes } from './feature-fit.js';
import { baseAlignmentLayout, setupBaseAlignment } from './base-alignment.js';
import { characteristicLayout, characteristicMenus, characteristicRibbon, setupCharacteristics } from './characteristics-editor.js';
import { characteristicFeatures, evaluateCharacteristic, previewCharacteristic } from './characteristics.js';

const sections = {
  cmm: ['CMM', 'wrench'], plan: ['Measurement Plan', 'planSheet'],
  checks: ['Characteristics', 'toleranceFrame'], features: ['Features', 'featureSolids'],
};
const featureNames = { point: 'Top point', plane: 'Top plane' };
const checkNames = { height: 'Top height', variation: 'Sample Z range' };
const cameraNames = { iso: 'Isometric', top: 'Top', front: 'Front' };


function tool(action, glyph, label, title = label, extra = '') {
  return `<button type="button" class="ribbon-tool" data-inspection-action="${action}" title="${title}" aria-label="${title}" ${extra}>${icon(glyph)}<span>${label}</span></button>`;
}

function row(key, glyph, label, detail = '') {
  return `<li><button type="button" data-inspection-node="${key}" aria-haspopup="dialog" aria-controls="inspection-context">${icon(glyph)}<span>${label}</span>${detail}</button></li>`;
}

const expandablePlanRows = ['strategy', 'temperature'];

function planRow(key, glyph, label, detail = '', lamp = false) {
  const expansion = expandablePlanRows.includes(key) ? `aria-expanded="false" aria-controls="inspection-plan-${key}"` : '';
  const binding = key === 'rotary' ? 'disabled' : `data-inspection-node="${key}"`;
  const popup = key === 'alignment' || key === 'clearance'
    ? `aria-haspopup="dialog" aria-controls="${key === 'alignment' ? 'base-alignment' : 'clearance'}-dialog"` : '';
  return `<button type="button" class="measurement-plan-row" ${binding} ${expansion} ${popup}>
    <span class="measurement-plan-state">${lamp ? `<i class="inspection-lamp" id="inspection-plan-${key}-lamp" aria-hidden="true"></i>` : ''}</span>
    <span class="measurement-plan-icon">${icon(glyph)}</span>
    <span class="measurement-plan-label">${label}${detail}</span>
  </button>`;
}

function tree(glyph, title, content) {
  return `<details class="inspection-tree" open><summary>${icon(glyph)}<span>${title}</span></summary><ul>${content}</ul></details>`;
}

function tabMark(id, glyph) {
  return `<span class="workstation-tab-mark">${id === 'features' ? '' : `<i class="inspection-lamp" id="inspection-tab-lamp-${id}" aria-hidden="true"></i>`}${icon(glyph)}</span>`;
}

export function workstationLayout() {
  return `<dialog id="inspection-workstation" aria-labelledby="workstation-title">
    <div class="workstation-shell">
      <header class="workstation-head">
        <div class="workstation-brand"><span>${icon('cube')}</span><div><h2 id="workstation-title">Inspection workstation</h2><p>CALYPSO 2025 workflow trainer</p></div></div>
        <div class="workstation-head-actions">
          <span id="inspection-state" class="inspection-machine-state"></span>
          <button type="button" id="workstation-close" autofocus>${icon('front')}<span>View machine</span></button>
        </div>
      </header>
      <div class="workstation-ribbon" aria-label="Inspection tools">
        <div class="ribbon-group" role="group" aria-label="Plan tools"><div>
          ${tool('new', 'document', 'New', 'New plan')}${tool('open', 'folder', 'Open', 'Open saved plan')}
          ${tool('save', 'save', 'Save', 'Save plan')}${tool('files', 'folder', 'Files', 'Manage program files')}
        </div><span aria-hidden="true">Plan</span></div>
        <div class="ribbon-group" role="group" aria-label="View tools"><div>
          ${tool('iso', 'cube', 'Iso', 'Isometric inspection view', 'aria-pressed="true"')}
          ${tool('top', 'top', 'Top', 'Top inspection view', 'aria-pressed="false"')}
          ${tool('front', 'front', 'Front', 'Front inspection view', 'aria-pressed="false"')}
          ${tool('fit', 'expand', 'Fit', 'Fit inspection view')}
        </div><span aria-hidden="true">View</span></div>
        <div class="ribbon-group ribbon-inspection" role="group" aria-label="Run tools"><div>
          ${tool('run', 'play', 'Run', 'Run plan', 'id="inspection-run"')}
          ${tool('stop', 'stop', 'Stop', 'Stop run', 'id="inspection-stop" hidden')}
          ${tool('results', 'report', 'Results', 'Results', 'aria-pressed="false"')}
        </div><span aria-hidden="true">Inspection</span></div>
        ${characteristicRibbon()}
        ${characteristicMenus()}
      </div>
      <div class="workstation-content">
        <aside class="workstation-navigator" aria-label="Inspection tree">
          <div class="workstation-tabs" role="tablist" aria-label="Measurement plan sections">
            ${Object.entries(sections).map(([id, [label, glyph]]) => `<button type="button" role="tab" id="inspection-tab-${id}" data-inspection-pane="${id}" aria-controls="inspection-${id}">${tabMark(id, glyph)}<span>${label}</span></button>`).join('')}
          </div>
          <div class="workstation-editor">
            <section id="inspection-cmm" class="inspection-pane" role="tabpanel" aria-labelledby="inspection-tab-cmm" hidden>
              <div class="cmm-actions">
                <button type="button" class="cmm-action" id="open-cmm-settings" aria-haspopup="dialog" aria-controls="cmm-settings-dialog">
                  <i class="inspection-lamp" id="inspection-settings-lamp" aria-hidden="true"></i>
                  <span class="cmm-action-icon">${icon('machineSettings')}</span><span>CMM Settings</span>
                </button>
                <button type="button" class="cmm-action" id="open-cmm-stylus" aria-haspopup="dialog" aria-controls="qualification-dialog">
                  <i class="inspection-lamp" id="inspection-stylus-lamp" aria-hidden="true"></i>
                  <span class="cmm-action-icon">${icon('stylusSettings')}</span>
                  <span>Stylus System<small id="inspection-stylus" aria-live="polite"></small></span>
                </button>
              </div>
            </section>
            <section id="inspection-plan" class="inspection-pane" role="tabpanel" aria-labelledby="inspection-tab-plan">
              <label class="inspection-field measurement-plan-name">Plan name
                <input id="inspection-name" type="text" maxlength="64">
              </label>
              <div class="measurement-plan-list">
                ${planRow('alignment', 'alignmentSettings', 'Base / Start Alignment', '<small id="inspection-align-state"></small>', true)}
                ${planRow('rotary', 'rotarySettings', 'Rotary Table', '<small>Requires rotary table</small>', true)}
                ${planRow('clearance', 'clearanceSettings', 'Clearance Plane', '<small id="inspection-clearance-state"></small>', true)}
                ${planRow('reports', 'reportSettings', 'Multiple Report')}
                ${planRow('feature-editor', 'featureEditor', 'Measurement Plan Editor Features')}
                ${planRow('strategy', 'strategySettings', 'Variable strategy assignment')}
                <div class="node-properties measurement-plan-detail" id="inspection-plan-strategy" data-inspection-properties="strategy" hidden>
                  <p id="inspection-strategy-state"></p>
                </div>
                ${planRow('temperature', 'temperatureSettings', 'Temperature Compensation', '<small>Inactive</small>', true)}
                <div class="node-properties measurement-plan-detail" id="inspection-plan-temperature" data-inspection-properties="temperature" hidden>
                  <p>Nominal fixture temperature · 20.000000 °C</p>
                </div>
              </div>
            </section>
            <section id="inspection-checks" class="inspection-pane" role="tabpanel" aria-labelledby="inspection-tab-checks" hidden>
              ${tree('report', 'Characteristics <small id="inspection-check-count"></small>',
                row('height', 'height', checkNames.height) + row('variation', 'range', checkNames.variation) +
                '<li id="inspection-no-checks" class="tree-empty">Add a characteristic from Size or Form and Location.</li><li id="inspection-custom-checks" hidden></li>')}
              <div class="node-properties" data-inspection-properties="height" hidden>
                <h3>Top height</h3><p>The top surface is checked against its nominal height in the active alignment, with a ±${formatInches(heightTolerance)} in tolerance.</p>
                <button type="button" class="inspection-inline" data-inspection-action="remove-height">Remove characteristic</button>
              </div>
              <div class="node-properties" data-inspection-properties="variation" hidden>
                <h3>Sample Z range</h3><p>Maximum spread of ${formatInches(heightTolerance)} in across the four plane samples.</p>
                <button type="button" class="inspection-inline" data-inspection-action="remove-variation">Remove characteristic</button>
              </div>
            </section>
            <section id="inspection-features" class="inspection-pane" role="tabpanel" aria-labelledby="inspection-tab-features" hidden>
              ${tree('tree', 'Features <small id="inspection-feature-count"></small>',
                row('point', 'target', featureNames.point, '<small>1 touch</small>') +
                row('plane', 'plane', featureNames.plane, '<small>4 touches</small>') +
                '<li id="inspection-no-features" class="tree-empty">Probe the workpiece to build features.</li>' +
                '<li id="inspection-measured-rows"></li>')}
              <button type="button" class="inspection-finish-feature" id="inspection-finish-feature" hidden>Finish feature</button>
              <details class="inspection-tree" id="inspection-surface-points" open hidden>
                <summary>${icon('target')}<span>Probed points <small id="inspection-probed-count"></small></span></summary>
                <p id="inspection-probed-frame" class="inspection-probed-frame"></p>
                <ul id="inspection-probed-list" aria-label="Probed points"></ul>
              </details>
              <div class="node-properties" data-inspection-properties="point" hidden>
                <h3>Top point</h3><p>One touch near the center of the placed part’s top.</p>
                <button type="button" class="inspection-inline" data-inspection-action="remove-point">Remove feature</button>
              </div>
              <div class="node-properties" data-inspection-properties="plane" hidden>
                <h3>Top plane</h3><p>Four touches across a flat top surface.</p>
                <button type="button" class="inspection-inline" data-inspection-action="remove-plane">Remove feature</button>
              </div>
            </section>
          </div>
          <section id="inspection-results" class="inspection-results" aria-labelledby="inspection-results-title" hidden>
            <div class="inspection-results-head"><h3 id="inspection-results-title">Measurement results</h3><button type="button" data-inspection-action="results" aria-label="Close results">${icon('cross')}</button></div>
            <p id="inspection-run-status"></p><div id="inspection-result-table"></div><div id="inspection-characteristic-results"></div><div id="inspection-samples"></div>
          </section>
        </aside>
        <section class="inspection-viewport" aria-label="3D inspection workspace">
          <div id="inspection-model">
            <p id="inspection-view-error" hidden>3D preview unavailable. Plan tools are available.</p>
            <div class="inspection-view-label"><b>Measured geometry</b><span id="inspection-view-name">Isometric · CMM coordinates</span></div>
            <button type="button" class="inspection-clearance-toggle" data-inspection-action="show-clearance" aria-pressed="false">${icon('plane')}<span>Clearance</span></button>
            <div class="inspection-view-key" aria-label="Axis colors"><span>X</span><span>Y</span><span>Z</span></div>
            <div class="inspection-point-key" aria-hidden="true"><span>Feature outline</span><span>Probe touch</span></div>
          </div>
        </section>
      </div>
      <footer class="workstation-footer">
        <div class="workstation-positions" aria-label="Live CMM coordinates in inches">
          ${axes.map(axis => `<span><b>${axis.toUpperCase()}</b> <code data-inspection-axis="${axis}"></code></span>`).join('')}
        </div>
        <div id="inspection-message" role="status"></div>
        <span class="workstation-units">in</span>
      </footer>
    </div>
  </dialog>
  <dialog id="cmm-settings-dialog" aria-labelledby="cmm-settings-title">
    <div class="dialog-head">
      <h2 id="cmm-settings-title">CMM Settings</h2>
      <button class="icon-button" type="button" id="close-cmm-settings" aria-label="Close CMM settings">${icon('cross')}</button>
    </div>
    <dl class="cmm-settings-status">
      <div><dt>Drives</dt><dd id="inspection-drives"></dd></div>
      <div><dt>Operating mode</dt><dd id="inspection-mode"></dd></div>
      <div><dt>Workpiece</dt><dd id="inspection-fixture"></dd></div>
    </dl>
    <div class="cmm-settings-speed">
      <label for="cmm-speed-control">Speed override</label><output id="inspection-speed" for="cmm-speed-control">35%</output>
      <input id="cmm-speed-control" type="range" data-speed min="0" max="100" value="35">
    </div>
  </dialog>
  ${baseAlignmentLayout()}
  ${clearanceLayout()}
  ${characteristicLayout()}
  ${measuredFeatureLayout()}
  ${inspectionContextLayout()}
  ${programFilesLayout()}`;
}

export function setupWorkstation(machine, close, releaseInputs, paint, openFromMachine) {
  const dialog = document.querySelector('#inspection-workstation');
  const query = selector => dialog.querySelector(selector);
  const all = selector => [...dialog.querySelectorAll(selector)];
  const tabs = all('[data-inspection-pane]');
  const nodes = Object.fromEntries(all('[data-inspection-node]').map(item => [item.dataset.inspectionNode, item]));
  const properties = all('[data-inspection-properties]');
  const runButton = query('#inspection-run');
  const stop = query('#inspection-stop');
  const machineState = query('#inspection-state');
  const cmmTabLamp = query('#inspection-tab-lamp-cmm');
  const cmmSettingsLamp = query('#inspection-settings-lamp');
  const stylusLamp = query('#inspection-stylus-lamp');
  const mountedStylus = query('#inspection-stylus');
  const settings = document.querySelector('#cmm-settings-dialog');
  const settingsReadout = Object.fromEntries(['drives', 'mode', 'fixture', 'speed'].map(id => [id, settings.querySelector(`#inspection-${id}`)]));
  const planInput = query('#inspection-name');
  const baseAlignment = setupBaseAlignment(machine, (alignment, feedback, datums) => {
    plan.clearanceBox = resolveClearanceBox(plan, machine.part) ?? plan.clearanceBox;
    const previous = frameKey(workspaceFrame(plan, machine.part));
    const active = plan.measuredFeatures?.at(-1);
    if (active && Object.values(alignment).includes(active.id)) finishMeasuredFeature(plan);
    plan.alignment = alignment;
    if (datums.length) plan.datums = datums;
    else delete plan.datums;
    if (plan.clearanceBox?.alignment === 'base' && previous !== frameKey(workspaceFrame(plan, machine.part))) {
      plan.clearanceBox = null;
      clearance.reset(plan);
      feedback += ' Set the clearance box for the new alignment.';
    }
    notice = feedback;
    viewKey = undefined;
    syncPlan();
  }, () => leave());
  const clearance = setupClearance(machine, (box) => {
    plan.clearanceBox = box;
    plan.clearance = null;
    notice = 'Clearance plane is in use.';
    toggleClearance(true);
    syncPlan();
  }, () => leave(), openFromMachine, () => { viewKey = undefined; });
  const message = query('#inspection-message');
  const resultPanel = query('#inspection-results');
  const ribbonResult = query('.ribbon-tool[data-inspection-action="results"]');
  const viewName = query('#inspection-view-name');
  const positions = all('[data-inspection-axis]');
  const editor = query('.workstation-editor');
  const planLamps = Object.fromEntries(['alignment', 'clearance', 'temperature'].map(id => [id, query(`#inspection-plan-${id}-lamp`)]));
  let plan = defaultPlan(), run, replay, pane = 'plan', selected = '', notice = '';
  let view, showClearance = false, reportKey, viewKey, lastPart, programId = '', leaving;
  let pointsRendered, pointsFrame, pointsVisible, featuresRendered, lastCharacteristics;
  const noPoints = [];
  const frameKey = (frame) => frame ? JSON.stringify([frame.x, frame.y, frame.z, frameBasis(frame)]) : '';
  machine.onSurfacePoint = (point) => { observeTouch(plan, point); };
  const details = setupMeasuredFeature(machine, () => syncPlan());
  const measuredRows = query('#inspection-measured-rows');
  function openMeasuredFeature(id, panel, focus) {
    showPane('features', id);
    details.open(plan,id,panel,focus);
  }
  function report(feedback) {
    notice = feedback;
    machine.report(feedback);
    syncPlan();
  }
  function undoPoint() {
    if (machine.plan || machine.qualification?.state === 'manual') {
      report('Finish the current operation before removing a measurement point.');
      return false;
    }
    const latest = machine.points.find(point => plan.surfacePoints?.includes(point));
    const point = undoLastTouch(plan, latest ? plan.surfacePoints.indexOf(latest) : undefined) ??
      machine.points.find(item => item.kind === 'Measurement' && !item.fixture);
    if (point) removePointLogEntries(machine, [point]);
    report(point ? 'Last probe point removed.' : 'No probe point to remove.');
    return Boolean(point);
  }
  function finishFeature() {
    if (!finishMeasuredFeature(plan)) return false;
    machine.report('Feature finished. The next touch starts a new feature.');
    notice = machine.message;
    syncPlan();
    return true;
  }
  query('#inspection-finish-feature').addEventListener('click',finishFeature);
  const capturedList = query('#inspection-probed-list');
  capturedList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-captured-point]');
    if (button) selectNode(button.dataset.capturedPoint);
  });
  const characteristics = setupCharacteristics(machine, dialog, () => plan, feedback => {
    notice = feedback;
    syncPlan();
    showPane('checks');
  });
  const rowId = row => row.dataset.measuredFeature ?? row.dataset.editCharacteristic ?? row.dataset.inspectionNode;
  setupInspectionContext(editor, contextActions, row => selectNode(rowId(row)));
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'F3' || event.repeat || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    undoPoint();
  });
  const files = setupProgramFiles((next,id)=>replacePlan(next,'Program opened.',id), ()=>({plan,id:programId}), (id,name)=>{
    programId=id;plan.name=name;planInput.value=name;notice='Program saved.';syncPlan();
  });

  async function captureScreen() {
    const rect=dialog.getBoundingClientRect();
    if (!rect.width) return;
    const picture=view?.snapshot();
    const screenshot=await html2canvas(query('.workstation-shell'),{
      scale:Math.min(1,1024/rect.width), backgroundColor:'#f8fafc', logging:false,
      onclone(doc) {
        if (!picture) return;
        const canvas=doc.querySelector('#inspection-model canvas');
        if (!canvas) return;
        const copy=doc.createElement('canvas');
        copy.width=picture.width;copy.height=picture.height;
        copy.getContext('2d').drawImage(picture,0,0);canvas.replaceWith(copy);
      }
    });
    if (screenshot.width && screenshot.height) paint(screenshot);
  }

  function leave() {
    if (!dialog.open) return Promise.resolve();
    if (leaving) return leaving;
    const captured=captureScreen().catch(()=>{});
    leaving=Promise.race([captured,new Promise(resolve=>setTimeout(resolve,360))]).then(()=>{
      dialog.close();
      leaving=null;
    });
    return leaving;
  }

  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function lamp(node, state) {
    if (node.dataset.state !== state) node.dataset.state = state;
  }

  function updateSettingsReadout() {
    text(settingsReadout.drives, machine.stopped ? 'E-stop latched' : machine.drives ? 'Enabled' : 'Disabled');
    text(settingsReadout.mode, machine.mode);
    text(settingsReadout.fixture, machine.part?.design.name ?? 'Granite clear');
    text(settingsReadout.speed, `${machine.speed}%`);
  }

  function selectNode(id) {
    selected = id;
    for (const item of Object.values(nodes)) item.setAttribute('aria-current', String(item.dataset.inspectionNode === selected));
    for (const name of expandablePlanRows) nodes[name].setAttribute('aria-expanded', String(selected === name));
    for (const panel of properties) panel.hidden = panel.dataset.inspectionProperties !== selected;
    for (const button of all('[data-measured-feature], [data-edit-characteristic]')) {
      button.setAttribute('aria-current', String(rowId(button) === selected));
    }
  }

  function showPane(id, node = '') {
    pane = id;
    for (const tab of tabs) {
      const active = tab.dataset.inspectionPane === pane;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      query('#' + tab.getAttribute('aria-controls')).hidden = !active;
    }
    const tree = query(`#inspection-${id} .inspection-tree`);
    if (node && tree) tree.open = true;
    selectNode(node);
    editor.scrollTop = 0;
  }

  function showResults(show) {
    resultPanel.hidden = !show;
    ribbonResult.setAttribute('aria-pressed', String(show));
  }

  function syncCapturedPoints() {
    const points = plan.surfacePoints;
    const active = plan.measuredFeatures?.at(-1);
    const openId = details.openId ?? replay?.activeId;
    const indices = (openId ? plan.measuredFeatures?.find(row => row.id === openId) :
      active && !active.closed ? active : undefined)?.points ?? noPoints;
    const frame = indices.length ? workspaceFrame(plan, machine.part) : null;
    const frameId = frameKey(frame) + plan.alignment.zero;
    if (points === pointsRendered && frameId === pointsFrame && indices === pointsVisible) return;
    pointsRendered = points;
    pointsVisible = indices;
    pointsFrame = frameId;
    viewKey = undefined;
    query('#inspection-surface-points').hidden = !indices.length;
    text(query('#inspection-probed-count'), String(indices.length));
    text(query('#inspection-probed-frame'), frame ? 'Base Alignment · inches' : 'CMM coordinates · inches');
    capturedList.innerHTML = indices.map(index => {
      const point = points[index];
      const locationPoint = alignedPoint(point, frame ?? cmmOrigin, !frame || plan.alignment.zero);
      const normalVector = alignedPoint(point.normal, frame, false);
      const location = axes.map((axis) => formatInches(locationPoint[axis])).join(' ');
      const normal = axes.map((axis) => (Math.abs(normalVector[axis]) < .0000005 ? 0 : normalVector[axis]).toFixed(6)).join(' ');
      return `<li><button type="button" data-captured-point="captured-${index}">
        ${icon('target')}<span class="inspection-probed-values"><strong>Point ${index + 1}</strong><small>XYZ (in) ${location}<br>IJK ${normal}</small></span>
      </button></li>`;
    }).join('');
  }

  function syncMeasured() {
    const records = plan.measuredFeatures;
    if (featuresRendered === records) return;
    featuresRendered = records;
    viewKey = undefined;
    measuredRows.replaceChildren();
    for (const record of records ?? []) {
      const fit = fitFeature(plan, record);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'inspection-measured-row';
      button.dataset.measuredFeature = record.id;
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'inspection-context');
      button.setAttribute('aria-current', String(selected === record.id));
      const name = document.createElement('span');
      name.textContent = featureName(plan, record);
      const badge = document.createElement('small');
      badge.textContent = fit?.provisional ? record.closed ? `${fit.count} fitted / ${record.points.length} touches` : `${record.points.length} touches · next level` :
        `${record.points.length} ${record.points.length === 1 ? 'point' : 'points'}`;
      button.innerHTML = `<i class="inspection-lamp" data-state="${fit ? 'ready' : 'motion'}" aria-hidden="true"></i>${icon(featureTypes[fit?.type]?.glyph ?? 'target')}`;
      button.append(name, badge);
      measuredRows.append(button);
    }
    query('#inspection-finish-feature').hidden = !records?.length || records.at(-1).closed;
  }

  function syncPlan() {
    plan.clearanceBox = resolveClearanceBox(plan, machine.part) ?? plan.clearanceBox;
    syncCapturedPoints();
    syncMeasured();
    if (!plan.features.point && !plan.features.plane) plan.checks.height = false;
    if (!plan.features.plane) plan.checks.variation = false;
    for (const [key, value] of Object.entries({ ...plan.features, ...plan.checks })) nodes[key].parentElement.hidden = !value;
    const features = Object.values(plan.features).filter(Boolean).length + (plan.measuredFeatures?.length ?? 0);
    const checks = Object.values(plan.checks).filter(Boolean).length + plan.characteristics.length;
    const currentCharacteristics = [plan.characteristics, plan.measuredFeatures, plan.surfacePoints, plan.datums, plan.alignment, machine.part];
    if (!lastCharacteristics || currentCharacteristics.some((value, index) => value !== lastCharacteristics[index])) {
      lastCharacteristics = currentCharacteristics;
      characteristics.render(plan);
      for (const button of all('[data-edit-characteristic]')) button.setAttribute('aria-current', String(rowId(button) === selected));
      updateCharacteristicReport();
    }
    text(query('#inspection-feature-count'), String(features));
    text(query('#inspection-check-count'), String(checks));
    query('#inspection-no-features').hidden = Boolean(features);
    query('#inspection-no-checks').hidden = Boolean(checks);
    const aligned = Boolean(planFrame(plan, machine.part));
    const { preset, measured, spatial, x, y, z, name } = plan.alignment;
    const configured = aligned || preset || measured || (spatial && x && y && z);
    const alignmentName = name || plan.name.trim() || 'Base alignment';
    text(query('#inspection-align-state'), aligned ? alignmentName : configured ? alignmentName + ' · Saved' : 'Unset');
    text(query('#inspection-strategy-state'), [
      plan.features.point ? 'Top point · 1 touch' : '',
      plan.features.plane ? 'Top plane · 4 touches' : '',
      plan.measuredFeatures?.length ? `${plan.measuredFeatures.length} measured features · discrete probing` : '',
    ].filter(Boolean).join(' • ') || 'Add a feature to see its probing strategy.');
    lamp(planLamps.alignment, aligned ? 'ready' : configured ? 'motion' : 'fault');
    lamp(planLamps.temperature, 'motion');
    const validClearance = !planClearance(plan, machine).issue;
    text(query('#inspection-clearance-state'), validClearance ? (plan.clearanceBox ? 'In use · Six faces set' : 'Legacy top clearance') : 'Unset');
    lamp(planLamps.clearance, validClearance ? 'ready' : 'fault');
    lamp(query('#inspection-tab-lamp-plan'), aligned && validClearance ? 'ready' : 'fault');
    lamp(query('#inspection-tab-lamp-checks'), checks ? 'ready' : 'off');
  }

  function replacePlan(next, feedback, id = '') {
    if (run?.state === 'running' || replay) return;
    clearance.reset(plan);
    plan = next;
    programId = id;
    run = null;
    notice = feedback;
    planInput.value = plan.name;
    syncPlan();
    showPane('plan');
    showResults(false);
  }

  function save() {
    if (!plan.name.trim()) {
      notice = 'Enter a plan name before saving.';
      showPane('plan');
      planInput.focus();
      return;
    }
    files.open('save');
  }

  function removeDefinition(kind, id) {
    if (run?.state === 'running') return;
    plan[kind][id] = false;
    syncPlan();
    notice = '';
    showPane(kind);
  }

  function setCamera(name) {
    view?.setView(name);
    text(viewName, `${cameraNames[name]} · ${workspaceFrame(plan, machine.part) ? 'Base Alignment' : 'CMM coordinates'}`);
    for (const id of Object.keys(cameraNames)) query(`[data-inspection-action="${id}"]`).setAttribute('aria-pressed', String(id === name));
  }

  function toggleClearance(show) {
    showClearance = show;
    query('[data-inspection-action="show-clearance"]').setAttribute('aria-pressed', String(show));
  }

  function startRun(program = plan) {
    releaseInputs();
    const next = runInspection(machine, program);
    if (!next) {
      notice = machine.message;
      return;
    }
    run = next;
    reportKey = undefined;
    notice = '';
    showPane('features', program.features.point ? 'point' : 'plane');
    showResults(false);
  }

  function references(check) {
    return [check.first, check.second, check.datum1, check.datum2, check.datum3, ...(check.members ?? [])].filter(Boolean);
  }

  function executeRecords(records, characteristic) {
    releaseInputs();
    const next = replayFeatures(machine, plan, records, () => {
      notice = 'Recorded probing complete.';
      if (characteristic) showResults(true);
      syncPlan();
    });
    if (!next) { notice = machine.message; return; }
    finishMeasuredFeature(plan);
    replay = next;
    if (!characteristic) showPane('features', records[0].id);
  }

  function executeCharacteristic(check) {
    const dependencies = new Set();
    const visited = new Set();
    function collect(entry) {
      if (!entry || visited.has(entry.id)) return;
      visited.add(entry.id);
      for (const id of references(entry)) {
        if (id.startsWith('touch:')) {
          const index = Number(id.slice(6));
          const owner = plan.measuredFeatures?.find(record => record.points.includes(index));
          if (owner) dependencies.add(owner.id);
        } else dependencies.add(id);
      }
      for (const id of entry.inputs ?? []) collect(plan.characteristics.find(source => source.id === id));
    }
    collect(check);
    const records = (plan.measuredFeatures ?? []).filter(row => dependencies.has(row.id));
    if (records.length) return executeRecords(records, true);
    updateCharacteristicReport();
    showResults(true);
    const result = evaluateCharacteristic(plan, machine.part, check);
    report(result.issue || 'Characteristic evaluated.');
  }

  function contextActions(button) {
    const id = rowId(button);
    const record = plan.measuredFeatures?.find(item => item.id === id);
    const check = plan.characteristics.find(item => item.id === id);
    const busy = Boolean(machine.plan || machine.qualification?.state === 'manual');
    const useText = (names, alignment = false) => {
      const used = [...(alignment ? ['Base Alignment'] : []), ...names];
      return used.length ? 'Used by ' + used.join(', ') + '.' : 'No plan items reference this item.';
    };
    if (record) {
      return { name: featureName(plan,record), actions: [
        { label: 'Open', run: () => openMeasuredFeature(id) },
        { label: 'Execute', disabled: busy || !featureContacts(plan,record).length, run: () => executeRecords([record]) },
        { label: 'Rename', run: () => openMeasuredFeature(id, 'geometry', 'name') },
        { label: 'Strategy', run: () => openMeasuredFeature(id, 'strategy') },
        { label: 'Evaluation', run: () => openMeasuredFeature(id, 'evaluation') },
        { label: 'Clearance data', run: () => openMeasuredFeature(id, 'geometry', 'clearance') },
        { label: 'Check use', report: () => useText(plan.characteristics.filter(item => references(item).some(ref =>
          ref === id || (ref.startsWith('touch:') && record.points.includes(Number(ref.slice(6)))))).map(item => item.name),
          Object.values(plan.alignment).includes(id)) },
        { label: 'Copy with strategy', disabled: busy || !featureContacts(plan,record).length, run: () => {
          duplicateFeature(plan,id);
          report('Feature copied with its probing strategy.');
        } },
        { label: 'Delete actuals', destructive: true, disabled: busy || !record.points.length, run: () => {
          removePointLogEntries(machine, deleteFeature(plan,id,true));
          report('Actuals removed. The probing strategy is ready to execute.');
        } },
        { label: 'Delete', destructive: true, disabled: busy, run: () => {
          removePointLogEntries(machine, deleteFeature(plan,id));
          selectNode('');
          report('Feature deleted.');
        } },
      ] };
    }
    if (check) {
      return { name: check.name, actions: [
        { label: 'Open', run: () => characteristics.open(id) },
        { label: 'Execute', disabled: busy, run: () => executeCharacteristic(check) },
        { label: 'Rename', run: () => characteristics.open(id,true) },
        { label: 'Show result', run: () => showResults(true) },
        { label: 'Check use', report: () => useText(plan.characteristics.filter(item => item.inputs?.includes(id)).map(item => item.name)) },
        { label: 'Copy with references', disabled: busy || plan.characteristics.length >= 150, run: () => {
          const copy = { ...check, id: 'check:' + crypto.randomUUID(), name: check.name.slice(0, 59) + ' copy' };
          plan.characteristics = [...plan.characteristics, copy];
          report('Characteristic copied with its feature references.');
        } },
        { label: 'Delete', destructive: true, disabled: busy, run: () => {
          plan.characteristics = plan.characteristics.filter(item => item.id !== id);
          selectNode('');
          report('Characteristic deleted.');
        } },
      ] };
    }
    const kind = Object.hasOwn(featureNames,id) ? 'features' : 'checks';
    if (!plan[kind][id]) return null;
    return { name: featureNames[id] ?? checkNames[id], actions: [
      { label: 'Open', run: () => showPane(kind,id) },
      { label: 'Execute', disabled: busy, run: () => {
        const features = kind === 'features' ? { point: id === 'point', plane: id === 'plane' } :
          { point: id === 'height' && plan.features.point, plane: id === 'variation' || !plan.features.point };
        startRun({ ...plan, features, checks: kind === 'checks' ? { [id]: true } : {} });
      } },
      { label: 'Delete', destructive: true, disabled: busy, run: () => removeDefinition(kind,id) },
    ] };
  }

  const actions = {
    new: () => replacePlan(defaultPlan(), 'New plan created.'),
    open: () => files.open('open'),
    files: () => files.open('manage'),
    save,
    'remove-point': () => removeDefinition('features', 'point'),
    'remove-plane': () => removeDefinition('features', 'plane'),
    'remove-height': () => removeDefinition('checks', 'height'),
    'remove-variation': () => removeDefinition('checks', 'variation'),
    iso: () => setCamera('iso'), top: () => setCamera('top'), front: () => setCamera('front'),
    fit: () => view?.fit(),
    'show-clearance': () => toggleClearance(!showClearance),
    run: () => startRun(),
    stop: () => { if (machine.plan === run?.motion || machine.plan === replay?.motion) machine.abort(); },
    results: () => showResults(resultPanel.hidden),
  };
  for (const btn of all('[data-inspection-action]')) btn.addEventListener('click', actions[btn.dataset.inspectionAction]);
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => showPane(tab.dataset.inspectionPane));
    tab.addEventListener('keydown', event => {
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      showPane(tabs[next].dataset.inspectionPane);
      tabs[next].focus();
    });
  }
  for (const [name, btn] of Object.entries(nodes)) {
    btn.addEventListener('click', () => {
      if (name === 'alignment') {
        releaseInputs();
        baseAlignment.open(plan);
        return;
      }
      if (name === 'clearance') {
        releaseInputs();
        clearance.open(plan);
        return;
      }
      if (name === 'feature-editor') {
        showPane('features');
        query('#inspection-tab-features').focus();
        return;
      }
      const next = pane === 'plan' && selected === name && name !== 'reports' ? '' : name;
      selectNode(next);
      if (name === 'reports') showResults(true);
      if (pane === 'plan' && next) query(`[data-inspection-properties="${name}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }
  planInput.addEventListener('input', () => { plan.name = planInput.value; notice = ''; syncPlan(); });
  query('#workstation-close').addEventListener('click', leave);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (dialog.querySelector('.characteristic-menu:not([hidden])')) characteristics.closeMenu();
    else leave();
  });
  query('#open-cmm-settings').addEventListener('click', () => {
    releaseInputs();
    updateSettingsReadout();
    settings.showModal();
  });
  settings.querySelector('#close-cmm-settings').addEventListener('click', () => settings.close());
  dialog.addEventListener('close', close);
  replacePlan(plan, '');

  function updateCharacteristicReport() {
    const results = query('#inspection-characteristic-results');
    results.replaceChildren();
    if (!plan.characteristics.length) return;
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th scope="col">Characteristic</th><th scope="col">Actual</th><th scope="col">Result</th></tr></thead><tbody></tbody>';
    const body = table.querySelector('tbody');
    const features = characteristicFeatures(plan, machine.part);
    for (const check of plan.characteristics) {
      const row = body.insertRow();
      const result = evaluateCharacteristic(plan, machine.part, check, features);
      row.insertCell().textContent = check.name;
      row.insertCell().textContent = previewCharacteristic(result);
      const outcome = row.insertCell();
      outcome.textContent = result.issue ? 'Pending' : result.pass === null ? 'Measured' : result.pass ? 'Pass' : 'Fail';
      if (result.issue) outcome.title = result.issue;
      if (result.pass !== null && !result.issue) outcome.className = result.pass ? 'result-pass' : 'result-fail';
    }
    results.append(table);
  }

  function updateReport() {
    const key = run ? `${run.state}:${run.samples.length}` : 'empty';
    if (key === reportKey) return;
    reportKey = key;
    text(query('#inspection-run-status'), !run ? plan.characteristics.length ? 'Results from captured geometry.' : 'Run the plan to capture samples from the simulator.' :
      `${run.name} · ${run.state === 'running' ? 'Measuring' : run.state === 'complete' ? 'Complete' : 'Stopped'} · ${run.samples.length}/${run.count} samples`);
    const results = run ? inspectionResults(run) : [];
    query('#inspection-result-table').innerHTML = results.length ? `<table><thead><tr><th scope="col">Characteristic</th><th scope="col">Actual (in)</th><th scope="col">Limit (in)</th><th scope="col">Result</th></tr></thead>
      <tbody>${results.map(item => `<tr><th scope="row">${item.name}</th><td>${formatInches(item.value)}</td><td>${item.limit}</td><td class="${item.pass ? 'result-pass' : 'result-fail'}">${item.pass ? 'Pass' : 'Fail'}</td></tr>`).join('')}</tbody></table>` : '';
    query('#inspection-samples').innerHTML = run?.samples.length ? `<table><caption>Aligned coordinates (in)</caption><thead><tr><th scope="col">Sample</th><th scope="col">X</th><th scope="col">Y</th><th scope="col">Z</th></tr></thead>
      <tbody>${run.samples.map(sample => `<tr><th scope="row">${sample.feature}</th>${axes.map(a => `<td>${formatInches(sample[a])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
    if (run?.state === 'complete' || run?.state === 'stopped') showResults(true);
  }

  const editButtons = all('[data-inspection-action]').filter(btn => ['new', 'files', 'save', 'open',
    'remove-point', 'remove-plane', 'remove-height', 'remove-variation'].includes(btn.dataset.inspectionAction));
  let viewUnavailable = false;
  return {
    open() {
      if (dialog.open) return;
      dialog.showModal();
      syncPlan();
      clearance.resume();
      if (view || viewUnavailable) return;
      try {
        view = createInspectionView(query('#inspection-model'), feature => {
          if (feature.startsWith('datum:')) openMeasuredFeature(feature);
          else showPane('features', feature.startsWith('captured-') || plan.features[feature] ? feature : '');
        });
        setCamera('iso');
      } catch (error) {
        viewUnavailable = true;
        query('#inspection-view-error').hidden = false;
        console.warn('Unable to open the inspection model', error);
      }
    },
    close: leave,
    captureClearance: clearance.capture,
    finishFeature,
    undoPoint,
    get collectingFeature() { return Boolean(plan.measuredFeatures?.length && !plan.measuredFeatures.at(-1).closed); },
    update() {
      clearance.update();
      if (run?.state === 'running' && machine.plan !== run.motion) run.state = 'stopped';
      if (replay && machine.plan !== replay.motion) {
        if (!replay.complete) {
          replay.discard();
          notice = machine.message;
        }
        replay = null;
      }
      const running = run?.state === 'running' || Boolean(replay);
      const status = machine.stopped ? 'E-stop latched' : machine.fault ? 'Obstruction' :
        machine.plan ? machine.speed ? 'Automatic travel' : 'Speed override at 0%' : machine.drives ? `Machine ready · ${machine.mode}` : 'Drives disabled';
      if (!dialog.open) return;
      if (machine.part !== lastPart) {
        lastPart=machine.part;
        syncPlan();
        viewKey=undefined;
      }
      const blocker = inspectionBlocker(machine, plan);
      text(machineState, status);
      const state = machine.stopped || machine.fault ? 'fault' : machine.plan ? 'motion' : machine.drives ? 'ready' : 'off';
      if (machineState.dataset.state !== state) machineState.dataset.state = state;
      lamp(cmmTabLamp, state === 'ready' && !machine.loaded ? 'fault' : state);
      lamp(cmmSettingsLamp, state);
      lamp(stylusLamp, ['running', 'manual'].includes(machine.qualification?.state) ? 'motion' : machine.stylusQualification()?.passed ? 'ready' : 'fault');
      text(mountedStylus, machine.loaded ? stylusLabel(ports[machine.loaded - 1]) : 'No stylus mounted');
      if (settings.open) updateSettingsReadout();
      if (plan.measuredFeatures !== featuresRendered) syncPlan();
      else syncCapturedPoints();
      const cameraText = viewName.textContent.split(' · ')[0];
      text(viewName, `${cameraText} · ${workspaceFrame(plan, machine.part) ? 'Base Alignment' : 'CMM coordinates'}`);
      text(message, machine.plan || pane === 'cmm' ? machine.message : notice || blocker || 'Ready to run the measurement plan.');
      const tip = cmmCoordinates(machine.tipPosition);
      for (const position of positions) text(position, formatInches(tip[position.dataset.inspectionAxis]));
      runButton.disabled = Boolean(blocker);
      runButton.hidden = running;
      stop.hidden = !running;
      planInput.disabled = nodes.alignment.disabled = nodes.clearance.disabled = running;
      for (const btn of editButtons) btn.disabled = running;
      characteristics.setRunning(running);
      updateReport();
      const modelKey = [showClearance, plan.clearance, plan.features.point, plan.features.plane, selected,
        reportKey, running ? [tip.x, tip.y, tip.z].join(',') : ''].join(':');
      for (const button of capturedList.querySelectorAll('button')) {
        const active = String(button.dataset.capturedPoint === selected);
        if (button.getAttribute('aria-pressed') !== active) button.setAttribute('aria-pressed', active);
      }
      if (view && modelKey !== viewKey) {
        view.update({ plan, selected, run, showClearance, machine, visiblePoints: pointsVisible,
          previewClearance: clearance.preview(), editingClearance: clearance.openForPreview });
        viewKey = modelKey;
      }
    },
  };
}
