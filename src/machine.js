import { fitSphere, pressureLimits, qualificationDirections, qualificationModes, qualificationSteps, sampledContact, sphereOrientations, systemStyli, tensorScans } from './calibration.js';

export const axes = ['x', 'y', 'z'];
export const travel = { x: 900, y: 1200, z: 800 };
const speedScale = .5;
export const maxRate = 220 * speedScale;
export const probingRate = 8; // Nominal feed. The motion controller scales all programmed rates.
const jogProbingRate = probingRate * speedScale;
export const slowOverride = 5;
const contactStiffness = 750; // mN/mm in the simulated sensor.
const contactFeed = 2.5 * speedScale; // mm/s once the stylus meets a surface.
const overloadForce = 1200; // mN, simulated overload threshold.
const maxDeflection = 2; // mm, VAST XT gold travel.
export const frame = { originX: 450, originY: 840, ramLead: 132 };
export const rack = { y: 1460, approach: 1315, plate: 386, safe: 550, halfWidth: 454, latchGap: 1.4, separation: 28 };
export const axisTravel = { ...travel, y: rack.y };
export const cmmOrigin = Object.freeze({ x: 0, y: axisTravel.y, z: travel.z });
export const cmmCoordinates = ({ x, y, z }) => ({ x, y: y - cmmOrigin.y, z: z - cmmOrigin.z });
export const vastXT = { width: 91, depth: 91, height: 100, plateDiameter: 70 };
export const stylusLength = 92;
export const rackSeat = rack.plate - stylusLength;
export const rackSlide = rackSeat + rack.latchGap;
const acceleration = 830 * speedScale;
const magnetMotion = 0.14;
const rackCoverStart = rack.y - 117;
const masterMount = 38.5;
const masterLength = 63.5;
export const masterStylus = {
  id: 6, name: 'Master probe', diameter: 8, shaftDiameter: 6, bodyDiameter: 11,
  componentLength: masterLength, measuringLength: 50.5, mount: masterMount, length: masterMount + masterLength,
};
export const ports = [
  { x: 110, diameter: 3, shaftDiameter: 2.2 },
  { x: 246, diameter: 2, shaftDiameter: 1.4 },
  { x: 382, diameter: 4, shaftDiameter: 2.9 },
  { x: 518, diameter: 5, shaftDiameter: 3.8 },
  { x: 654, diameter: 6, shaftDiameter: 4.5 },
  { x: 790, ...masterStylus },
].map((stylus, index) => ({
  id: index + 1, name: `Stylus ${String(index + 1).padStart(2, '0')}`, length: stylusLength, ...stylus,
}));

export const stylusLabel = stylus => `${stylus.name} · Ø${stylus.diameter} mm`;

export const startingPosition = { x: 450, y: 655, z: 530 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const difference = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const length = ({x, y, z}) => Math.hypot(x, y, z);
const interpolate = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export const worldPosition = ({ x, y, z }) => [(x - frame.originX) / 1000, z / 1000, (frame.originY - y) / 1000];

export function rackCoverOpening(y) {
  return clamp((y - rackCoverStart) / 94, 0, 1);
}

export function orientJog({ x = 0, y = 0, z = 0 }, side) {
  switch (side) {
    case 1: return { x: y, y: -x, z };
    case 2: return { x: -x, y: -y, z };
    case 3: return { x: -y, y: x, z };
    default: return { x, y, z };
  }
}

export class Machine {
  position = { ...startingPosition };
  velocity = { x: 0, y: 0, z: 0 };
  speed = 35;
  drives = true;
  stopped = false;
  slow = false;
  locked = false;
  idle = 0;
  side = 0;
  mode = 'AUTO';
  scan = false;
  locks = { x: false, y: false, z: false };
  clamps = { x: false, y: false, z: false };
  force = { x: 0, y: 0, z: 0 };
  loaded = 1;
  manualTool = null;
  mountedStylus = 1;
  part = null;

  installPart(part) {
    if (this.plan || this.qualification?.state === 'manual') return this.report('Finish machine motion before moving the part.');
    if (part) {
      const { x, y, width, depth, top } = part;
      if (x - width / 2 < 15 || x + width / 2 > travel.x - 15 || y - depth / 2 < 15 ||
          y + depth / 2 > travel.y - 15 || top > 590) return this.report('Keep the entire part inside the usable granite and below the probe clearance.');
      const { pivot, baseRadius } = this.referenceSphere;
      if (Math.hypot(Math.max(0, Math.abs(x - pivot.x) - width / 2),
        Math.max(0, Math.abs(y - pivot.y) - depth / 2)) < baseRadius + 85) {
        return this.report('Move the part clear of the reference sphere.');
      }
      const height = part.heightAt(this.tipPosition.x, this.tipPosition.y);
      if (height !== null && this.tipPosition.z < height + 25) return this.report('Raise the probe before placing the part beneath it.');
    }
    this.part = part;
    this.workContact = null;
    this.touching = false;
    this.report(part ? `${part.design.name} placed on the granite.` : 'The granite is clear.');
    return true;
  }
  points = [];
  plan = null;
  dock = null;
  fault = '';
  rackLatch = null;
  calibration = null;
  sphereNumber = 1;
  sphereRecords = {};
  stylusQualifications = {};
  qualification = null;
  qualificationSequence = 0;
  stylusPressureLimits = {};
  qualificationLimits = { sigma: .005, radiusError: .05 };

  get referenceSphere() {
    return sphereOrientations[this.sphereNumber - 1];
  }

  get tipOffset() {
    return stylusLength - (ports[this.loaded - 1]?.length ?? stylusLength);
  }

  get tipPosition() {
    const base = this.workContact?.head ?? this.position;
    return { ...base, z: base.z + this.tipOffset };
  }

  get probeDeflection() {
    return this.workContact ? difference(this.workContact.head, this.position) : null;
  }

  get sensingForce() {
    return this.workContact?.pressure ?? 0;
  }

  get triggerDeflection() {
    return this.pressureLimit(this.loaded, this.mountedStylus) / contactStiffness;
  }

  get effectiveSpeed() {
    return this.slow ? Math.min(this.speed, slowOverride) : this.speed;
  }


  get rackSlideSpeed() {
    if (!this.plan?.steps[this.plan.index]?.rackSlide) return 0;
    const contact = clamp((this.position.y - rackCoverStart) / 14, 0, 1);
    return Math.abs(this.velocity.y) * contact;
  }

  get adapterTransfer() {
    const step = this.plan?.steps[this.plan.index];
    if (!step?.adapter) return null;
    const progress = clamp(1 - step.dwell / magnetMotion, 0, 1);
    return progress > 0 ? { ...step.adapter, offset: progress * rack.latchGap } : null;
  }

  touching = false;
  probing = false;
  message = 'Manual jog available. Drives on.';

  enableDrives() {
    if (this.stopped) return this.report('Release the emergency stop before enabling drives.');
    this.drives = !this.drives;
    if (!this.drives) {
      this.abort();
      this.clearVelocity();
    }
    this.report(this.drives ? 'Drives enabled.' : 'Drives disabled.');
  }

  emergencyStop() {
    this.stopped = true;
    this.drives = false;
    this.abort();
    this.clearVelocity();
    this.report('Emergency stop engaged. Motion halted.');
  }

  releaseStop() {
    this.stopped = false;
    this.report('Emergency stop released. Press M to enable drives.');
  }

  unlock() {
    this.idle = 0;
    this.locked = false;
    this.report('Joysticks unlocked.');
  }

  lock() {
    this.locked = true;
    this.clearVelocity();
    this.report('Joysticks locked.');
  }

  report(message) {
    this.message = message;
    return false;
  }

  clearVelocity() {
    this.velocity = { x: 0, y: 0, z: 0 };
    this.probing = false;
  }

  abort() {
    if (!this.plan && this.qualification?.state !== 'manual') return false;
    if (['running', 'manual'].includes(this.qualification?.state)) this.qualification.state = 'cancelled';
    this.plan = null;
    this.touching = Boolean(this.workContact?.triggered);
    this.clearVelocity();
    this.report('Automatic travel cancelled.');
    return true;
  }

  canStart() {
    if (!this.drives || this.stopped) return this.report('Enable the drives before automatic travel.');
    if (this.plan) return this.report('Automatic travel is already in progress.');
    if (this.qualification?.state === 'manual') return this.report('Finish or cancel the manual qualification first.');
    if (this.fault) return this.report('Clear the collision using SLOW and jog away.');
    return true;
  }

  canSelectStylus(id) {
    if (!this.canStart()) return false;
    if (this.mode !== 'AUTO') return this.report('Switch to AUTO before starting a stylus action.');
    if (this.manualTool === id) return this.report('Remount the hand-held stylus system before continuing.');
    return true;
  }

  startChange(id) {
    const target = ports.find(port => port.id === id);
    if (!target || !this.canSelectStylus(id)) return false;
    if (this.loaded === id && !this.dock) return this.report('That stylus system is already mounted.');
    const steps = this.changeSteps(target);
    steps.push({ goal: { y: travel.y }, label: 'Leaving rear service travel' });
    return this.startPlan(steps, 'Stylus change complete.');
  }

  setSphereOrientation(number) {
    if (!sphereOrientations[number - 1]) return this.report('Select one of the four reference sphere positions.');
    if (number === this.sphereNumber) return true;
    if (this.plan || this.qualification?.state === 'manual') return this.report('Finish or stop the current operation before rotating the sphere.');
    const { pivot, z } = this.referenceSphere;
    const tip = this.tipPosition;
    if (Math.hypot(tip.x - pivot.x, tip.y - pivot.y) < 100 && tip.z < z + 35) {
      return this.report('Raise the probe clear of the reference fixture before rotating the sphere.');
    }
    this.sphereNumber = number;
    this.report(`Reference sphere position ${number} selected.`);
    return true;
  }

  stylusQualification(tip = this.mountedStylus) {
    return this.stylusQualifications[`${this.loaded}:${tip}`];
  }

  selectStylusTip(tip) {
    const match = systemStyli(ports[this.loaded - 1]).find(item => item.no === tip);
    if (!match || this.plan || this.qualification?.state === 'manual') return false;
    this.mountedStylus = tip;
    this.report(`Stylus ${match.name} selected.`);
    return true;
  }

  qualificationBlocker(mode, tip, master = false) {
    if (!this.drives || this.stopped) return 'Enable the drives before qualifying.';
    if (this.mode !== 'AUTO') return 'Set the controller to AUTO to start qualification.';
    if (this.plan) return 'Wait for the current automatic travel to finish.';
    if (this.fault) return 'Clear the machine obstruction first.';
    if (this.qualification?.state === 'manual') return 'Finish or cancel the manual qualification first.';
    if (this.speed === 0) return 'Increase the speed override above 0%.';
    if (master) return this.manualTool === masterStylus.id ? 'Remount the hand-held MasterProbe first.' : '';
    if (!this.loaded) return 'Mount a stylus system first.';
    if (this.loaded === masterStylus.id) return 'Use Ref. sphere position to calibrate the MasterProbe.';
    if (tip !== this.mountedStylus) return 'Activate the selected stylus first.';
    if (!this.sphereRecords[this.sphereNumber]) return 'Set and measure the reference sphere with the MasterProbe first.';
    if (qualificationModes[mode]?.repeat && !this.stylusQualification(tip)?.passed) return 'First complete an initial qualification for this stylus.';
    if (mode === 'dynamic-repeat' && !this.stylusQualification(tip)?.dynamic) return 'First complete a dynamic qualification for this stylus.';
    return '';
  }

  sphereApproach(sphere, tipOffset = this.tipOffset) {
    return [
      { goal: { x: sphere.x, y: sphere.y }, label: 'Travelling to the reference sphere' },
      { goal: { z: sphere.z + 75 - tipOffset }, label: 'Setting reference sphere clearance' },
    ];
  }

  locatedSphere(sphere, fit, coverage) {
    return { x: fit.x, y: fit.y, z: fit.z + stylusLength - masterStylus.length + masterStylus.diameter / 2,
      diameter: sphere.diameter, sigma: fit.sigma, coverage, at: Date.now() };
  }

  pressureLimit(system, tip) {
    return this.stylusPressureLimits[`${system}:${tip}`] ?? 200;
  }

  startMasterCalibration({ number, coverage, mode = 'tensor', pressure, dynamics = 100 } = {}) {
    const blocked = this.qualificationBlocker(mode, 1, true);
    if (blocked) return this.report(blocked);
    if (!this.validQualificationSettings({ mode, coverage, pressure, dynamics }) || !['tensor', 'dynamic'].includes(mode)) {
      return this.report('Enter valid MasterProbe calibration settings.');
    }
    if (!this.setSphereOrientation(number)) return false;
    const steps = this.changeSteps(ports[masterStylus.id - 1]);
    const run = this.makeQualification({ kind: 'master', mode, tip: 1, system: masterStylus.id, coverage, pressure, dynamics });
    this.calibration = run;
    return this.runQualification(steps, run, stylusLength - masterStylus.length);
  }

  startStylusQualification({ mode, tip, dynamics = 100, pressure }) {
    const blocked = this.qualificationBlocker(mode, tip);
    if (blocked) return this.report(blocked);
    const { coverage } = this.sphereRecords[this.sphereNumber];
    if (!this.validQualificationSettings({ mode, coverage, pressure, dynamics })) return this.report('Enter valid qualification settings.');
    const run = this.makeQualification({ kind: 'stylus', mode, tip, system: this.loaded, coverage, pressure, dynamics });
    return this.runQualification(this.clearanceSteps(), run, this.tipOffset);
  }

  validQualificationSettings({ mode, coverage, pressure, dynamics }) {
    return Boolean(qualificationModes[mode]) && coverage >= 60 && coverage <= 180 &&
      dynamics >= 10 && dynamics <= 100 && pressureLimits.includes(pressure);
  }

  makeQualification({ kind, mode, tip, system, coverage, pressure, dynamics }) {
    const type = qualificationModes[mode];
    const directions = type.manual ? [] : qualificationDirections(coverage);
    const scans = type.dynamic ? tensorScans : [];
    this.stylusPressureLimits[`${system}:${tip}`] = pressure;
    const run = { kind, state: 'running', sphere: this.referenceSphere, mode, tip, system, directions, coverage, dynamics, pressure,
      touches: directions.length, scans: 0, scanTotal: scans.length, samples: [], fit: null, sequence: ++this.qualificationSequence };
    this.qualification = run;
    return run;
  }

  runQualification(steps, run, tipOffset) {
    steps.push(...this.sphereApproach(run.sphere, tipOffset));
    if (qualificationModes[run.mode].manual) {
      steps.at(-1).action = () => { run.state = 'manual'; };
      return this.startPlan(steps, 'Jog to the sphere and record touches with M-Point.');
    }
    const stylus = ports[run.system - 1];
    const { directions, dynamics } = run;
    const scans = qualificationModes[run.mode].dynamic ? tensorScans : [];
    steps.push(...qualificationSteps(run.sphere, stylus, tipOffset, { directions, dynamics, scans },
      () => this.captureQualificationContact(run), () => { run.scans++; }));
    steps.at(-1).action = () => {
      if (run.kind === 'master' && run.fit) {
        run.resultSphere = this.locatedSphere(run.sphere, run.fit, run.coverage);
        this.sphereRecords[run.sphere.number] = run.resultSphere;
      }
      if (!this.storeStylusQualification(run)) {
        run.state = 'failed';
        this.plan.finish = 'The qualification could not be fit. Retry the measurement.';
      }
    };
    const finish = run.kind === 'master' ? 'Master probe calibration complete.' : 'Stylus qualification complete.';
    return this.startPlan(steps, finish);
  }

  captureQualificationContact(run) {
    const ruby = ports[run.system - 1].diameter / 2;
    const sample = sampledContact(this.position, run.sphere, ruby, this.tipOffset, run.samples.length, run.sequence);
    run.samples.push(sample);
    run.fit = fitSphere(run.samples);
  }

  finishManualQualification() {
    const run = this.qualification;
    if (run?.state !== 'manual') return false;
    if (!this.storeStylusQualification(run)) {
      return this.report('Collect at least four distinct touches at different heights around the sphere.');
    }
    this.report('Manual qualification complete.');
    return true;
  }

  storeStylusQualification(run) {
    const fitted = run.fit;
    if (!fitted) return false;
    const sphere = this.sphereRecords[run.sphere.number] ?? run.sphere;
    const radius = fitted.radius - run.sphere.radius;
    const nominal = ports[run.system - 1].diameter / 2;
    const masterCenterOffset = stylusLength - masterStylus.length + masterStylus.diameter / 2;
    const result = {
      radius, sigma: fitted.sigma, x: sphere.x - fitted.x, y: sphere.y - fitted.y, z: sphere.z - fitted.z - masterCenterOffset,
      at: Date.now(), mode: run.mode, pressure: run.pressure, dynamic: Boolean(qualificationModes[run.mode]?.dynamic),
      passed: radius > 0 && fitted.sigma <= this.qualificationLimits.sigma + 1e-9 &&
        Math.abs(radius - nominal) <= this.qualificationLimits.radiusError + 1e-9,
    };
    this.stylusQualifications[`${run.system}:${run.tip}`] = result;
    run.state = 'complete';
    return true;
  }

  changeSteps(target) {
    const steps = this.clearanceSteps();
    if (this.loaded === target.id) return steps;
    if (this.loaded) {
      steps.push(...this.dockingSteps(ports[this.loaded - 1], true), ...this.socketExitSteps(false));
    }
    steps.push(...this.dockingSteps(target, false), ...this.socketExitSteps(true));
    return steps;
  }

  startPlan(steps, finish) {
    this.touching = false;
    this.plan = { steps, index: 0, finish };
    this.report(steps[0].label);
    return true;
  }

  startReference() {
    if (!this.canStart()) return false;
    const steps = this.clearanceSteps();
    steps.push(
      { goal: { z: travel.z }, label: 'Referencing Z' },
      { goal: { y: cmmOrigin.y }, label: 'Referencing Y' },
      { goal: { x: cmmOrigin.x }, label: 'Referencing X' },
    );
    return this.startPlan(steps, 'Reference position reached.');
  }

  clearanceSteps() {
    const steps = [];
    if (this.dock) steps.push(...this.socketExitSteps(Boolean(this.loaded)));
    steps.push({
      goal: { z: Math.max(rack.safe, (this.part?.top ?? 0) + 85, this.dock ? rack.safe : this.position.z) },
      label: 'Raising to clearance height',
    });
    return steps;
  }

  socketExitSteps(loaded) {
    const steps = [];
    if (!loaded) {
      steps.push({ goal: { z: rackSeat + rack.separation }, label: 'Lifting the empty receiver', rate: 78 });
    }
    steps.push(
      { goal: { y: rack.approach }, label: loaded ? 'Sliding adapter out of socket' : 'Withdrawing the empty receiver',
        rate: 130, rackSlide: true, action: () => { this.dock = null; } },
      { goal: { z: Math.max(rack.safe, (this.part?.top ?? 0) + 85) }, label: 'Returning to clearance height', rate: 202 },
    );
    return steps;
  }

  dockingSteps(port, storing) {
    return [
      { goal: { x: port.x, y: rack.approach }, label: `Approaching holder ${port.id}` },
      { goal: { z: rackSlide }, label: `Aligning with slot ${port.id}`, rate: 180,
        action: () => { this.dock = port.id; } },
      { goal: { y: rack.y }, label: `Sliding into holder ${port.id}`, rate: 115, rackSlide: true },
      { goal: {}, label: storing ? `Releasing adapter at holder ${port.id}` : `Coupling adapter at holder ${port.id}`,
        dwell: 0.46, adapter: { id: port.id, releasing: storing }, action: () => {
          this.loaded = storing ? null : port.id;
          this.mountedStylus = 1;
          this.rackLatch = { releasing: storing };
        } },
    ];
  }

  manualStylus(mount) {
    if (this.plan || this.dock || this.workContact) return this.report('Clear the rack or retract from the workpiece before handling a stylus.');
    if (this.qualification?.state === 'manual') return this.report('Finish or cancel the manual qualification before handling a stylus.');
    if (mount && !this.loaded && this.manualTool) {
      if (this.position.z + stylusLength < ports[this.manualTool - 1].length) {
        return this.report('Raise Z before mounting the stylus system.');
      }
      this.loaded = this.manualTool;
      this.manualTool = null;
      this.mountedStylus = 1;
      return this.report('Hand-held stylus mounted.');
    }
    if (!mount && this.loaded && !this.manualTool) {
      this.manualTool = this.loaded;
      this.loaded = null;
      return this.report('Stylus released to hand.');
    }
    return this.report(mount ? 'No hand-held stylus to mount.' : 'No stylus available to release.');
  }

  recordPoint(kind) {
    if (this.plan || this.stopped || this.fault || !this.drives) return this.report('Point recording is unavailable in the current machine state.');
    if (kind === 'Measurement' && !this.loaded) return this.report('Mount a stylus before recording a point.');
    if (kind === 'Measurement' && this.qualification?.state === 'manual') {
      const run = this.qualification;
      const ruby = ports[this.loaded - 1].diameter / 2;
      const point = this.tipPosition;
      const surface = Math.hypot(point.x - run.sphere.x, point.y - run.sphere.y, point.z + ruby - run.sphere.z);
      if (Math.abs(surface - run.sphere.radius - ruby) > .05) return this.report('Touch the reference sphere before recording a qualification point.');
      if (run.samples.some(sample => Math.hypot(sample.x - this.position.x, sample.y - this.position.y, sample.z - this.position.z) < .1)) {
        return this.report('Move to another spot on the sphere before recording.');
      }
      this.captureQualificationContact(run);
    } else if (kind === 'Measurement' && this.part) {
      if (!this.workContact?.triggered) return this.report('Touch the workpiece to capture a surface point.');
      this.report('Surface point already captured.');
      return true;
    }
    this.points.unshift({ ...this.tipPosition, kind, tool: this.loaded });
    this.report(`${kind} point recorded.`);
    return true;
  }

  update(seconds, input) {
    const previous = { ...this.position };
    this.probing = false;
    if (this.drives && !this.stopped) {
      if (this.plan) this.advancePlan(seconds);
      else this.jog(seconds, input);
    }
    const delta = seconds || 1;
    for (const axis of axes) this.velocity[axis] = (this.position[axis] - previous[axis]) / delta;
  }

  advancePlan(seconds) {
    const { steps, index } = this.plan;
    const step = steps[index];
    const rate = Math.min(maxRate * this.effectiveSpeed / 100, (step.rate ?? Infinity) * speedScale);
    if (rate === 0) {
      step.velocity = 0;
      return;
    }
    this.touching = false;
    if (step.circle) {
      const circle = step.circle;
      const length = circle.angle * circle.radius;
      circle.distance = Math.min(length, circle.distance + rate * seconds);
      const angle = circle.distance / circle.radius;
      const a = circle.radius * Math.cos(angle), b = circle.radius * Math.sin(angle);
      this.position.x = circle.x + a * circle.u[0] + b * circle.v[0];
      this.position.y = circle.y + a * circle.u[1] + b * circle.v[1];
      this.position.z = circle.z + a * circle.u[2] + b * circle.v[2];
      this.touching = true;
      this.probing = true;
      if (circle.distance < length) return;
    } else {
      if (step.partProbe && this.workContact?.triggered) {
        this.touching = this.probing = true;
      } else {
        const goal = { ...this.position, ...step.goal };
        const distance = length(difference(goal, this.position));
        let fraction = 1;
        if (distance > 0) {
          step.velocity = Math.min(rate, (step.velocity ?? 0) + acceleration * seconds, Math.sqrt(2 * acceleration * distance));
          fraction = Math.min(1, step.velocity * seconds / distance);
          const next = fraction < 1 ? interpolate(this.position, goal, fraction) : goal;
          const handled = this.moveAgainstWorkpiece(next, seconds, step.partProbe ? 'probe' : 'travel');
          if (!this.plan) return;
          if (!handled) this.position = next;
          if (step.partProbe && this.workContact?.triggered) this.touching = this.probing = true;
          else if (fraction < 1 || handled) return;
        }
        if (step.partProbe && !this.workContact?.triggered) {
          this.abort();
          this.report('No workpiece contact at the programmed target.');
          return;
        }
        this.touching ||= Boolean(step.contact);
        this.probing ||= this.touching;
      }
    }
    step.dwell = (step.dwell ?? 0) - seconds;
    if (step.dwell > 0) return;
    step.action?.();
    this.plan.index += 1;
    if (this.plan.index === steps.length) {
      this.touching = false;
      this.report(this.plan.finish);
      this.plan = null;
    } else this.report(steps[this.plan.index].label);
  }

  jog(seconds, input) {
    const isActive = axes.some(axis => Math.abs(input[axis] ?? 0) > 0.09);
    this.idle = isActive && !this.locked ? 0 : this.idle + seconds;
    if (this.idle >= 60 && !this.locked) this.lock();
    if (!isActive) this.touching = Boolean(this.workContact?.triggered);
    if (!isActive || this.locked || this.dock || (this.fault && !this.slow)) return;
    const direction = orientJog(input, this.side);
    const next = { ...this.position };
    const cap = maxRate * this.effectiveSpeed / 100;
    for (const axis of axes) {
      if (this.locks[axis]) continue;
      const value = direction[axis];
      const magnitude = Math.abs(value);
      if (magnitude <= 0.09) continue;
      const rate = magnitude < 0.37 ? jogProbingRate * (magnitude - 0.09) / 0.28 :
          magnitude <= 0.58 ? jogProbingRate : jogProbingRate + (maxRate - jogProbingRate) * (magnitude - 0.58) / 0.42;
      this.probing ||= Math.min(rate, cap) <= maxRate * slowOverride / 100 && cap > 0;
      const minimum = axis === 'z' ? Math.max(0, -this.tipOffset) : 0;
      next[axis] = clamp(next[axis] + Math.sign(value) * Math.min(rate, cap) * seconds, minimum, axisTravel[axis]);
    }
    this.applyJog(next, seconds);
  }

  saveSurfacePoint(kind = 'Measurement') {
    const { point, normal, approach } = this.workContact;
    const captured = { ...point, normal, approach, fixture: { x: this.part.x, y: this.part.y, name: this.part.design.name }, kind, tool: this.loaded };
    this.points.unshift(captured);
    if (kind === 'Measurement') this.onSurfacePoint?.(captured);
    return captured;
  }

  workpieceFault(reason) {
    if (this.plan) this.abort();
    this.fault = reason;
    this.report(`${reason}. Select SLOW and jog away.`);
  }

  moveAgainstWorkpiece(next, seconds, mode) {
    if (!this.part) return false;
    const stylus = ports[this.loaded - 1];
    const ruby = stylus ? stylus.diameter / 2 : 0;
    const offset = this.tipOffset + ruby;
    const ball = (position) => ({ ...position, z: position.z + offset });
    const receiver = stylusLength - offset;
    const shaftTop = stylus?.measuringLength ? stylus.measuringLength - ruby : receiver - 49;
    const assembly = {
      head: { half: vastXT.width / 2, bottom: receiver + 8, top: receiver + vastXT.height },
      shaft: stylus && { radius: stylus.shaftDiameter / 2, bottom: 0, top: shaftTop },
      collar: stylus && { radius: (stylus.bodyDiameter ?? 11) / 2, bottom: shaftTop, top: receiver - 38.5 },
      plate: stylus && { radius: vastXT.plateDiameter / 2, bottom: receiver - 12, top: receiver + 1 },
    };
    let contact = this.workContact;
    if (!contact) {
      const hit = stylus && this.part.sweep?.(ball(this.position), ball(next), ruby);
      const stop = hit ? interpolate(this.position, next, hit.fraction) : next;
      if (this.part.obstruction?.(ball(this.position), ball(stop), assembly)) {
        this.workpieceFault('Stylus assembly obstruction');
        return true;
      }
      if (!hit) return false;
      this.position = stop;
      if (mode === 'travel') {
        this.workpieceFault('Workpiece obstruction');
        return true;
      }
      this.workContact = contact = { ...hit, head: stop, pressure: 0, triggered: false };
      this.probing = true;
      return true;
    }

    const delta = difference(next, this.position);
    const previous = difference(this.position, contact.head);
    if (this.fault && dot(delta, previous) >= 0 && dot(delta, contact.normal) <= 0) return true;
    const feed = this.fault || dot(delta, contact.normal) > 0 ? maxRate : contactFeed;
    const advance = interpolate(this.position, next, Math.min(1, feed * seconds / (length(delta) || 1)));
    const displacement = difference(advance, contact.head);
    const compression = -dot(displacement, contact.normal);
    if (compression < -1e-7) {
      // Return to the undeflected pose first, then test released travel normally.
      this.position = contact.head;
      this.workContact = null;
      this.touching = false;
      if (this.fault) {
        this.fault = '';
        this.report('Collision cleared.');
      }
      return this.moveAgainstWorkpiece(next, seconds, mode);
    }
    const pressure = Math.max(0, compression) * contactStiffness;
    if (length(displacement) >= maxDeflection || pressure > overloadForce ||
        this.part.obstruction?.(ball(this.position), ball(advance), { head: assembly.head })) {
      this.workpieceFault('Probe overload');
      return true;
    }
    this.position = advance;
    contact.pressure = pressure;
    if (!contact.triggered && contact.pressure + 1e-7 >= this.pressureLimit(this.loaded, this.mountedStylus)) {
      contact.triggered = true;
      if (mode === 'jog' && this.qualification?.state !== 'manual') {
        this.saveSurfacePoint();
        this.report('Surface point captured.');
      }
    }
    this.touching = contact.triggered;
    this.probing = true;
    if (this.fault && length(displacement) < length(previous) - 1e-7) {
      this.fault = '';
      this.report('Collision cleared.');
    }
    return true;
  }

  applyJog(next, seconds = 0.05) {
    if (axes.every(axis => next[axis] === this.position[axis])) return;
    const headHalf = vastXT.width / 2;
    const inRack = next.y > rack.y - 61 - headHalf &&
      Math.abs(next.x - frame.originX) < rack.halfWidth + headHalf &&
      next.z < rack.plate + 26 - (this.loaded ? 0 : stylusLength) &&
      next.z + stylusLength + vastXT.height > rack.plate - stylusLength;
    if (inRack) {
      this.fault = 'Rack obstruction';
      this.report('Rack obstruction. Select SLOW and jog away.');
      return;
    }
    const tipOffset = this.tipOffset;
    const stylus = ports[this.loaded - 1];
    const referenceSphere = this.referenceSphere;
    const sphereRadius = referenceSphere.diameter / 2;
    const horizontal = Math.hypot(next.x - referenceSphere.x, next.y - referenceSphere.y);
    if (horizontal < sphereRadius + headHalf && next.z + stylusLength < referenceSphere.z + sphereRadius) {
      this.fault = 'Reference sphere obstruction';
      this.report('Reference sphere obstruction. Select SLOW and jog away.');
      return;
    }
    if (stylus) {
      const rubyRadius = stylus.diameter / 2;
      const ballZ = next.z + tipOffset + rubyRadius;
      const contactRadius = sphereRadius + rubyRadius;
      const touchesSphere = Math.hypot(horizontal, ballZ - referenceSphere.z) < contactRadius;
      if (touchesSphere && next.z < this.position.z && next.x === this.position.x && next.y === this.position.y &&
          this.position.z + tipOffset + rubyRadius >= referenceSphere.z) {
        next.z = referenceSphere.z + Math.sqrt(contactRadius ** 2 - horizontal ** 2) - rubyRadius - tipOffset;
        this.position = next;
        if (!this.touching) this.report('Stylus contacted the reference sphere.');
        this.touching = true;
        return;
      }
      const { pivot, axis, stem } = referenceSphere;
      const fromPivot = [next.x - pivot.x, next.y - pivot.y, ballZ - pivot.z];
      const along = clamp(fromPivot[0] * axis.x + fromPivot[1] * axis.y + fromPivot[2] * axis.z, 0, stem - sphereRadius);
      const touchesStem = Math.hypot(fromPivot[0] - along * axis.x, fromPivot[1] - along * axis.y, fromPivot[2] - along * axis.z) < rubyRadius + 5;
      const holderDistance = Math.hypot(next.x - pivot.x, next.y - pivot.y);
      const hitsBase = holderDistance < referenceSphere.baseRadius + rubyRadius && next.z + tipOffset < 18;
      const hitsHolder = holderDistance < 22 + rubyRadius && next.z + tipOffset < pivot.z + 12;
      const shaftInterference = horizontal < sphereRadius + stylus.shaftDiameter / 2 && ballZ < referenceSphere.z;
      if (touchesSphere || hitsBase || hitsHolder || touchesStem || shaftInterference) {
        this.fault = 'Reference sphere obstruction';
        this.report('Reference sphere obstruction. Select SLOW and jog away.');
        return;
      }
    }
    if (this.moveAgainstWorkpiece(next, seconds, 'jog')) return;
    this.touching = false;
    if (this.fault) {
      this.fault = '';
      this.report('Collision cleared.');
    }
    this.position = next;
  }
}
