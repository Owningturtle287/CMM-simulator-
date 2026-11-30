import './part-editor.css';
import { setupPartEditor } from './part-editor.js';
import './style.css';
import './mobile-mode.css';
import './workstation.css';
import './base-alignment.css';
import './clearance-setup.css';
import './measured-feature.css';
import './qualification.css';
import './docked-dialogs.css';
import './characteristics.css';
import './input-controls.css';
import { Machine, axes, cmmCoordinates, masterStylus, ports, stylusLabel, travel } from './machine.js';
import { createScene } from './scene.js';
import { Console } from './console.js';
import { layout } from './layout.js';
import { setupMobileMode } from './mobile-mode.js';
import { setupWorkstation } from './workstation.js';
import { setupQualification } from './qualification.js';
import { formatInches } from './calibration.js';
import { createMachineAudio } from './machine-audio.js';
import { setupNumberPad } from './number-pad.js';

document.querySelector('#app').innerHTML = layout();
setupNumberPad();
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const machine = new Machine();
const controller = new Console(machine, () => workstation.undoPoint());
const select = $('#tool-select');
const quickActions = $('#quick-actions');
const stylusDialog = $('#stylus-dialog');
const dialog = $('#help-dialog');
const elements = {
  coordinates: Object.fromEntries(axes.map(axis => [axis, $(`#coord-${axis}`)])),
  mobile: Object.fromEntries(axes.map(axis => [axis, $(`#mobile-${axis}`)])),
  message: $('#message'),
  diode: $('#machine-diode'),
  frameLabel: $('.stage-frame'),
  mode: $('#mode'),
  drives: $('#drive-status'),
  stylus: $('#active-stylus'),
  workstationStylus: $('#open-cmm-stylus'),
  speed: $('#speed-value'),
  speedControls: $$('[data-speed]'),
  dial: $('.dial'),
  lamps: $$('[data-lamp]'),
  lcd: $('#lcd'),
  touchLcd: $('#mobile-lcd'),
  touchSpeed: $('#touch-speed-value'),
  touchSpeedTrack: $('.touch-speed-track'),
  touchLock: $('#touch-lock-label'),
  touchStop: $('#touch-stop-label'),
  probeForce: $('#probe-force'),
  touchForce: $('#touch-probe-force'),
  touchSide: $('#touch-side-label'),
  points: $('#points'),
  clear: $('#clear-points'),
  calibration: $('#calibration-result'),
  calibrationProgress: $('#calibration-progress'),
  calibrationCenter: $('#calibration-center'),
};

let scene;
let openingWorkstation = false;
const workstation = setupWorkstation(machine, () => scene?.closeWorkstation(), releaseInputs, snapshot => scene?.paintWorkstation(snapshot), openWorkstation);
const partEditor = setupPartEditor(machine, () => scene?.closeWorkstation());
const qualification = setupQualification(machine, openStylusPicker,
  focusProbe => {
    workstation.close().then(() => { if (focusProbe) setView('probe'); });
  }, releaseInputs);
function openWorkstation() {
  if (openingWorkstation) return;
  releaseInputs();
  openingWorkstation = true;
  return new Promise(resolve => {
    const open = () => {
      openingWorkstation = false;
      workstation.open();
      resolve();
    };
    if (!scene?.openWorkstation(open)) open();
  });
}
function openPartWorkshop() {
  if (openingWorkstation) return;
  releaseInputs();
  openingWorkstation = true;
  const open = () => { openingWorkstation=false; partEditor.open(); };
  if (!scene?.openPartWorkshop(open)) open();
}
$('[data-workstation]').addEventListener('click', openWorkstation);
$('[data-part-workshop]').addEventListener('click', openPartWorkshop);
try {
  scene = createScene($('#viewport'), openWorkstation, openPartWorkshop);
} catch (error) {
  $('#scene-error').hidden = false;
  console.error('Unable to start the 3D preview', error);
}

let view = 'iso';
function setView(name) {
  if (openingWorkstation) return;
  view = name;
  scene?.setView(name);
  $$('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === name)));
}
$$('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
$('[data-reset]').addEventListener('click', () => setView(view));

const pointers = new Map();
const activeJog = new Map();
const hotkeys = controller.keys;
const bindings = {
  KeyA: ['x', -1], KeyD: ['x', 1], KeyW: ['y', 1], KeyS: ['y', -1], KeyQ: ['z', 1], KeyE: ['z', -1],
};
const specials = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'return', Escape: 'esc', Delete: 'delete', Backspace: 'delete', Insert: 'insert',
  Tab: 'tab', ' ': 'space', '.': '.', '-': '-',
};
const AudioEngine = window.AudioContext || window.webkitAudioContext;
const soundButton = $('#enable-machine-audio');
soundButton.hidden = !AudioEngine;
let audio;
let machineAudio;
let lastRackLatch;

function tone(frequency, contact = false) {
  if (!controller.beep || audio?.state !== 'running') return;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const at = audio.currentTime;
  const duration = contact ? 0.092 : 0.12;
  oscillator.type = contact ? 'triangle' : 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.001, at);
  gain.gain.exponentialRampToValueAtTime(contact ? 0.22 : 0.065, at + 0.003);
  gain.gain.setValueAtTime(contact ? 0.22 : 0.065, at + duration - 0.018);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at + duration);
}

function syncAudio() {
  if (audio.state === 'running') {
    machineAudio ??= createMachineAudio(audio);
    soundButton.hidden = true;
  } else {
    soundButton.hidden = false;
  }
}

function enableAudio(event) {
  if (!AudioEngine || !event.isTrusted) return;
  try {
    if (!audio) {
      audio = new AudioEngine();
      audio.addEventListener('statechange', syncAudio);
    }
    if (audio.state === 'running') syncAudio();
    else audio.resume().then(syncAudio).catch(() => {});
  } catch {
    // The machine remains usable when the browser blocks sound.
  }
}

for (const event of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
  document.addEventListener(event, enableAudio, { capture: true, passive: true });
}

function command(key) {
  if (['estop', 'drives', 'side', 'esc', 'lock-toggle'].includes(key)) releaseInputs();
  const captured = key === 'intermediate' ? workstation.captureClearance() : undefined;
  const result = captured ?? controller.press(key);
  if (result && ((key === 'point' && !machine.touching) || key === 'intermediate')) tone(710);
  updateUI();
}
const unlockers = new Set();
let lockChord = false;
$$('[data-key]').forEach(button => {
  const key = button.dataset.key;
  button.addEventListener('click', event => {
    if (lockChord && key.startsWith('unlock')) {
      event.preventDefault();
      return;
    }
    command(key);
  });
  if (key.startsWith('unlock') && button.closest('.console-body')) {
    button.addEventListener('pointerdown', () => {
      if (!unlockers.size) lockChord = false;
      unlockers.add(key);
      if (unlockers.size === 2) {
        lockChord = true;
        releaseInputs();
        machine.lock();
        updateUI();
      }
    });
    document.addEventListener('pointerup', () => unlockers.delete(key));
    document.addEventListener('pointercancel', () => unlockers.delete(key));
  }
});

elements.speedControls.forEach(input => input.addEventListener('input', () => {
  machine.speed = Number(input.value);
  updateUI();
}));
function openStylusPicker() {
  releaseInputs();
  if (!stylusDialog.open) stylusDialog.showModal();
}
elements.workstationStylus.addEventListener('click', qualification.open);
quickActions.addEventListener('change', () => {
  const action = quickActions.value;
  quickActions.value = '';
  if (action === 'stylus') {
    openStylusPicker();
  } else if (action === 'calibrate') {
    qualification.openMaster();
  } else if (action === 'cancel') {
    command('esc');
  } else if (action === 'finish-feature') {
    releaseInputs();
    workstation.finishFeature();
  }
  updateUI();
});
select.addEventListener('change', () => {
  const id = Number(select.value);
  select.value = '';
  if (id) {
    stylusDialog.close();
    releaseInputs();
    machine.startChange(id);
  }
  updateUI();
});
$('[data-close-stylus]').addEventListener('click', () => stylusDialog.close());
elements.clear.addEventListener('click', () => {
  machine.points.length = 0;
  machine.report('Point log cleared.');
  updateUI();
});
$$('[data-help]').forEach(button => button.addEventListener('click', () => {
  releaseInputs();
  dialog.showModal();
}));
$('[data-close]').addEventListener('click', () => dialog.close());

function stickVector(element, x, y) {
  element.style.setProperty('--dx', `${x * 25}%`);
  element.style.setProperty('--dy', `${-y * 25}%`);
  element.style.setProperty('--tilt', `${x * 15}deg`);
}

function releaseInputs() {
  for (const { element } of pointers.values()) stickVector(element, 0, 0);
  pointers.clear();
  activeJog.clear();
  hotkeys.clear();
}

$$('[data-stick]').forEach(stick => {
  stick.addEventListener('pointerdown', event => {
    if (event.button !== 0 || [...pointers.values()].some(value => value.element === stick)) return;
    stick.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, {
      startX: event.clientX, startY: event.clientY, element: stick, input: {},
    });
  });
  stick.addEventListener('pointermove', event => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const length = stick.clientWidth * 0.32;
    const limit = value => Math.max(-1, Math.min(1, value / length));
    const dx = event.clientX - pointer.startX;
    const dy = pointer.startY - event.clientY;
    const x = stick.dataset.stick === 'xy' ? limit(dx) : 0;
    const y = limit(dy);
    pointer.input = stick.dataset.stick === 'xy' ? { x, y } : { z: y };
    stickVector(stick, x, y);
  });
  const end = (event) => {
    pointers.delete(event.pointerId);
    stickVector(stick, 0, 0);
  };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
  stick.addEventListener('lostpointercapture', event => {
    if (pointers.has(event.pointerId)) end(event);
  });
});

$$('[data-jog]').forEach(button => {
  const [axis, amount] = button.dataset.jog.split(',');
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    activeJog.set(event.pointerId, [axis, Number(amount)]);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(event, pointer => activeJog.delete(pointer.pointerId));
  }
  button.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') activeJog.set(button, [axis, Number(amount)]);
  });
  button.addEventListener('keyup', () => activeJog.delete(button));
  button.addEventListener('blur', () => activeJog.delete(button));
});

document.addEventListener('keydown', event => {
  if (event.metaKey || event.altKey || event.ctrlKey || document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape' && machine.plan) {
    event.preventDefault();
    command('esc');
    return;
  }
  if (event.target.matches('input, select, textarea')) return;
  if (!event.shiftKey && ['Enter', ' '].includes(event.key) && event.target.closest('button')) return;
  if (bindings[event.code] && !controller.editor) {
    event.preventDefault();
    if (!event.repeat) hotkeys.add(event.code);
    return;
  }
  if (event.key === 'Shift') {
    hotkeys.add('Shift');
    if (machine.locked && !event.repeat) command('shift');
    return;
  }
  if (event.key === 'Enter' && event.shiftKey) {
    hotkeys.add('Enter');
    event.preventDefault();
    return;
  }
  const fn = /^F([1-9]|1[0-2])$/.test(event.key);
  const special = specials[event.key];
  const digit = /^\d$/.test(event.key);
  const inMenu = controller.page || controller.editor;
  if (event.key === 'Escape' || fn || (inMenu && (special || digit))) {
    event.preventDefault();
    if (!event.repeat || controller.editor) command(fn ? event.key.toLowerCase() : special ?? event.key);
  }
});
document.addEventListener('keyup', event => {
  hotkeys.delete(event.code);
  hotkeys.delete(event.key);
});
window.addEventListener('blur', releaseInputs);
document.addEventListener('visibilitychange', () => {
  lastFrame = performance.now();
  if (document.hidden) {
    releaseInputs();
    machineAudio?.motion({ x: 0, y: 0, z: 0 }, 0);
  }
});

function readInput() {
  const input = { x: 0, y: 0, z: 0 };
  for (const { input: stick } of pointers.values()) {
    for (const [axis, value] of Object.entries(stick)) input[axis] += value;
  }
  for (const [axis, value] of activeJog.values()) input[axis] += value;
  for (const [key, [axis, value]] of Object.entries(bindings)) {
    if (hotkeys.has(key)) input[axis] += value;
  }
  for (const axis of axes) input[axis] = Math.max(-1, Math.min(1, input[axis]));
  return input;
}

const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};
const pressed = {
  estop: () => machine.stopped, drives: () => machine.drives, slow: () => machine.slow,
  shift: () => controller.shift, return: () => controller.extended, num: () => controller.numeric,
  'lock-toggle': () => machine.locked,
  insert: () => controller.replace, x: () => machine.clamps.x, y: () => machine.clamps.y, z: () => machine.clamps.z,
};
const keyStates = $$('[data-key]').filter(button => button.dataset.key in pressed);
const portOptions = [...select.options].slice(1);
let previousMenu;
let positionDisplay;
let lastSettings;
let previousPoints = -1;
let previousTouch = false;
let previousFault = '';
let previousLock = false;
let activeLcd;
function updateConsoleDisplay(m, coordinates) {
  const lcd = document.documentElement.hasAttribute('data-mobile-layout') ? elements.touchLcd : elements.lcd;
  if (lcd.hidden) return;
  if (activeLcd !== lcd) {
    activeLcd = lcd;
    previousMenu = undefined;
    positionDisplay = null;
  }
  const menu = controller.menuDisplay();
  if (menu !== null) {
    if (menu !== previousMenu) lcd.innerHTML = menu;
    previousMenu = menu;
    positionDisplay = null;
    return;
  }
  if (!positionDisplay) {
    lcd.innerHTML = controller.defaultDisplay();
    positionDisplay = Object.fromEntries([...lcd.querySelectorAll('[data-lcd]')]
      .map(node => [node.dataset.lcd, node]));
    previousMenu = null;
  }
  for (const axis of axes) setText(positionDisplay[axis], axis === 'x' ? `+${coordinates[axis]}` : coordinates[axis]);
  for (const [key, value] of Object.entries(controller.displayValues())) setText(positionDisplay[key], value);
  positionDisplay.tip.classList.toggle('active', Boolean(m.loaded));
}

function updateUI() {
  const m = machine;
  workstation.update();
  qualification.update();
  const coordinates = {};
  const tip = cmmCoordinates(m.tipPosition);
  for (const axis of axes) {
    const value = formatInches(tip[axis]);
    setText(elements.coordinates[axis], value);
    setText(elements.mobile[axis], value);
    coordinates[axis] = value;
  }
  setText(elements.message, m.message);
  setText(elements.touchLock, m.locked ? 'Unlock' : 'Lock jog');
  setText(elements.touchStop, m.stopped ? 'Release' : 'E-stop');
  setText(elements.touchSide, ['Front', 'Left', 'Rear', 'Right'][m.side]);
  setText(elements.frameLabel, m.position.y > travel.y ? 'REAR SERVICE TRAVEL' : 'CMM COORDINATES');
  const manualQualification = m.qualification?.state === 'manual';
  const collectingFeature = workstation.collectingFeature;
  const settings = [m.mode, Boolean(m.plan), m.drives, m.stopped, Boolean(m.fault), m.loaded, m.manualTool, Boolean(m.dock), m.speed, manualQualification, collectingFeature];
  if (!lastSettings || settings.some((value, index) => value !== lastSettings[index])) {
    lastSettings = settings;
    const port = ports[m.loaded - 1];
    setText(elements.mode, m.plan ? 'CNC' : m.mode);
    setText(elements.drives, m.stopped ? 'E-stop latched' : m.drives ? 'Enabled' : 'Disabled');
    elements.drives.dataset.active = m.stopped ? 'stop' : String(m.drives);
    elements.diode.dataset.state = m.stopped || m.fault ? 'error' : m.plan ? 'busy' : m.drives ? 'ready' : 'off';
    setText(elements.stylus, port ? stylusLabel(port) : 'Unloaded');
    setText(elements.speed, `${m.speed}%`);
    setText(elements.touchSpeed, `${m.speed}%`);
    elements.touchSpeedTrack.style.setProperty('--speed-override', `${m.speed}%`);
    elements.speedControls.forEach(input => { if (Number(input.value) !== m.speed) input.value = m.speed; });
    elements.dial.style.setProperty('--angle', `${-135 + 2.7 * m.speed}deg`);
    const available = m.drives && !m.stopped && !m.plan && !m.fault && !manualQualification && m.mode === 'AUTO';
    select.disabled = quickActions.options[1].disabled = !available;
    quickActions.options[2].disabled = !available || m.speed === 0 || m.manualTool === masterStylus.id;
    quickActions.options[3].disabled = quickActions.options[3].hidden = !m.plan && !manualQualification;
    quickActions.options[4].disabled = quickActions.options[4].hidden = !collectingFeature;
    for (const option of portOptions) {
      const id = Number(option.value);
      option.disabled = id === m.manualTool || (id === m.loaded && !m.dock);
      const status = id === m.loaded ? ' · mounted' : id === m.manualTool ? ' · held' : '';
      setText(option, `${stylusLabel(ports[id - 1])}${status}`);
    }
  }
  const force = `${Math.round(m.sensingForce)} mN`;
  setText(elements.touchForce, force);
  setText(elements.probeForce, force);
  const lamps = {
    'lock-left': m.locked, 'lock-right': m.locked, [`side-${m.side}`]: true,
    slow: m.slow || (m.speed < 10 && Math.floor(performance.now() / 350) % 2 === 0),
    drives: m.drives, cnc: Boolean(m.plan), num: controller.numeric, error: m.stopped || Boolean(m.fault),
    probing: m.probing, contact: m.touching,
    ...Object.fromEntries(axes.flatMap(a => [[`axis-${a}`, m.clamps[a] || m.locks[a]], [`force-${a}`, m.force[a] !== 0]])),
  };
  for (const lamp of elements.lamps) lamp.classList.toggle('on', Boolean(lamps[lamp.dataset.lamp]));
  for (const button of keyStates) {
    const value = String(pressed[button.dataset.key]());
    if (button.getAttribute('aria-pressed') !== value) button.setAttribute('aria-pressed', value);
  }
  updateConsoleDisplay(m, coordinates);
  if (m.calibration) {
    const { state, samples, touches, scans, scanTotal, resultSphere: sphere } = m.calibration;
    elements.calibration.hidden = false;
    const counts = `${samples.length}/${touches} contacts${scanTotal ? ` · ${scans}/${scanTotal} scans` : ''}`;
    setText(elements.calibrationProgress, state === 'cancelled' ? `Cancelled · ${counts}` : counts);
    elements.calibrationCenter.hidden = !sphere;
    if (sphere) {
      const center = cmmCoordinates(sphere);
      setText(elements.calibrationCenter, `Ø${formatInches(sphere.diameter)} in · X ${formatInches(center.x)} · Y ${formatInches(center.y)} · Z ${formatInches(center.z)}`);
    }
  }
  if (m.points.length !== previousPoints) {
    elements.clear.hidden = m.points.length === 0;
    elements.points.innerHTML = m.points.length ? `<ol>${m.points.map((point, index) => {
      const location = cmmCoordinates(point);
      return `<li>
      <b>${m.points.length - index} · ${point.kind}${point.tool ? ` · P${point.tool}` : ''}</b>
      <code>${axes.map(a => `${a.toUpperCase()} ${formatInches(location[a])}`).join('  ')}</code></li>`;
    }).join('')}</ol>` :
      '<p>Captured measurements and intermediate positions appear here.</p>';
    previousPoints = m.points.length;
  }
  if ((m.fault && m.fault !== previousFault) || (m.locked && !previousLock)) tone(385);
  previousFault = m.fault;
  previousLock = m.locked;
}

let lastFrame = performance.now();
let lastUI = 0;
setupMobileMode(releaseInputs);
function frame(now) {
  const seconds = Math.max(0, Math.min(0.50, (now - lastFrame) / 1000));
  lastFrame = now;
  const steps = Math.max(1, Math.ceil(seconds / 0.05));
  const input = readInput();
  for (let step = 0; step < steps; step++) {
    machine.update(seconds / steps, input);
    if (machine.touching && !previousTouch) tone(2700, true);
    previousTouch = machine.touching;
    if (lastRackLatch !== machine.rackLatch) {
      lastRackLatch = machine.rackLatch;
      if (!document.hidden && lastRackLatch) machineAudio?.latch(lastRackLatch.releasing);
    }
  }
  if (!document.hidden) machineAudio?.motion(machine.velocity, machine.rackSlideSpeed);
  scene?.render(machine, now);
  if (now - lastUI > 45) { updateUI(); lastUI = now; }
  window.requestAnimationFrame(frame);
}
updateUI();
window.requestAnimationFrame(frame);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(error => console.warn('Offline cache unavailable', error));
}
