import { cmmOrigin, probingRate } from './machine.js';
import { formatInches, millimetersPerInch } from './calibration.js';
import { alignedPoint, defaultAlignment, planFrame, savedAlignment } from './alignment.js';
import { clearanceLimits, clearanceSpan, planClearance, resolveClearanceBox, savedBox } from './clearance-box.js';
import { savedDatums, stockTargets } from './datum-features.js';
import { restoreMeasuredFeatures } from './measured-features.js';
import { restoreCharacteristics } from './characteristics.js';

export const heightTolerance = .05;

export const defaultPlan = () => ({
  name: 'Untitled measurement plan', coordinateFrame: 'cmm', alignment: defaultAlignment(), clearance: null, clearanceBox: null,
  features: { point: false, plane: false }, checks: { height: false, variation: false }, characteristics: [],
});

export function savedPlan(data) {
  if (!data || typeof data.name !== 'string' || !data.name.trim()) return null;
  const plan = defaultPlan();
  plan.name = data.name.trim().slice(0, 64);
  plan.alignment = savedAlignment(data.alignment ?? { preset: data.aligned === true });
  if (Number.isFinite(data.clearance) && data.clearance >= clearanceLimits.min && data.clearance <= clearanceLimits.max) plan.clearance = data.clearance;
  plan.clearanceBox = savedBox(data.clearanceBox);
  const datums = savedDatums(data.datums);
  if (datums.length) plan.datums = datums;
  for (const feature of Object.keys(plan.features)) plan.features[feature] = data.features?.[feature] === true;
  plan.checks.height = (plan.features.point || plan.features.plane) && data.checks?.height === true;
  plan.checks.variation = plan.features.plane && data.checks?.variation === true;
  if (Array.isArray(data.surfacePoints)) {
    const coords = (value) => value && [value.x, value.y, value.z].every(Number.isFinite);
    const points = data.surfacePoints.filter((point) =>
      coords(point) && coords(point.normal) && coords(point.approach) &&
      Number.isFinite(point.fixture?.x) && Number.isFinite(point.fixture?.y) && typeof point.fixture?.name === 'string');
    if (points.length) plan.surfacePoints = points;
  }
  restoreMeasuredFeatures(plan,data.measuredFeatures);
  plan.characteristics = restoreCharacteristics(data.characteristics);
  plan.clearanceBox = resolveClearanceBox(plan, null) ?? plan.clearanceBox;
  if (data.coordinateFrame !== 'cmm') {
    const shift = axis => cmmOrigin[axis] / millimetersPerInch;
    for (const feature of plan.measuredFeatures ?? []) {
      if (feature.reference === 'base') continue;
      for (const axis of ['y', 'z']) if (Number.isFinite(feature.nominal?.[axis])) feature.nominal[axis] -= shift(axis);
    }
    for (const row of plan.characteristics) {
      if (row.alignment === 'base') continue;
      if (row.type === 'space-point' || row.type === 'position') {
        for (const axis of ['y', 'z']) if (Number.isFinite(row[axis])) row[axis] -= shift(axis);
      }
      const axis = row.type === 'polar-height' ? 'z' : row.type;
      if (['y', 'z'].includes(axis) && Number.isFinite(row.nominal)) row.nominal -= shift(axis);
    }
  }
  return plan;
}

export function inspectionBlocker(machine, plan) {
  if (!plan.name.trim()) return 'Enter a measurement plan name.';
  if (!machine.part) return 'Place a part on the granite from the Part workshop.';
  if (!planFrame(plan, machine.part)) return 'Set the part base alignment first.';
  const clearance = planClearance(plan, machine);
  if (clearance.issue) return clearance.issue;
  if (!plan.features.point && !plan.features.plane) return plan.measuredFeatures?.length
    ? 'Double-click a feature or characteristic and choose Execute.' : 'Probe the workpiece to build features.';

  if (!machine.drives || machine.stopped) return 'Enable the drives to run the plan.';
  if (machine.mode !== 'AUTO') return 'Set the controller to AUTO.';
  if (machine.plan) return 'Wait for current automatic travel to finish.';
  if (machine.qualification?.state === 'manual') return 'Finish or cancel the manual stylus qualification.';
  if (machine.fault) return 'Clear the machine obstruction before measuring.';
  if (!machine.loaded) return 'Mount a stylus system first.';
  if (machine.speed === 0) return 'Increase the speed override above 0%.';
  const targets = inspectionTargets(plan.features, machine.part);
  if (!targets.length) return 'Select a measurable top point or use a part with a flat top for the plane.';
  return inspectionTravel(targets, clearance, machine).issue ?? '';
}

export function inspectionTargets(features, part) {
  if (!part) return [];
  const { point, plane } = stockTargets(part);
  if (features.plane && plane.length !== 4) return [];
  return [
    ...(features.point && point ? [{ ...point, feature: 'Point' }] : []),
    ...(features.plane ? plane.map(target => ({ ...target, feature: 'Plane' })) : []),
  ];
}

function inspectionTravel(targets, clearance, machine) {
  const { tipOffset, triggerDeflection } = machine;
  const positions = [];
  for (const [i, target] of targets.entries()) {
    let upper = clearance.height + tipOffset;
    let lower = target.z - triggerDeflection - .2;
    if (clearance.box) {
      const span = clearanceSpan(clearance.box, target, tipOffset);
      if (!span || target.z >= span.max - 1e-6 || target.z - triggerDeflection < span.min - 1e-6) {
        return { issue: `Sample ${i + 1} needs room to approach and probe inside the clearance box.` };
      }
      upper = span.max;
      lower = Math.max(lower, span.min);
    }
    positions.push({
      clearance: upper - tipOffset,
      approach: (clearance.box ? Math.min(target.z + 3, upper) : target.z + 3) - tipOffset,
      probe: lower - tipOffset,
    });
  }
  return { positions };
}

export function runInspection(machine, plan) {
  const blocked = inspectionBlocker(machine, plan);
  if (blocked) {
    machine.report(blocked);
    return null;
  }
  const { x, y, top } = machine.part;
  const targets = inspectionTargets(plan.features, machine.part);
  const frame = planFrame(plan, machine.part);
  const zero = plan.alignment.zero;
  const nominalHeight = alignedPoint({ x, y, z: top }, frame, zero).z;
  const run = { state: 'running', name: plan.name, count: targets.length, samples: [], targets, nominalHeight, checks: { ...plan.checks } };
  const clearance = planClearance(plan, machine);
  const { positions } = inspectionTravel(targets, clearance, machine);
  const steps = clearance.box
    ? (machine.dock ? machine.socketExitSteps(true) : [])
    : machine.clearanceSteps();
  if (!clearance.box) {
    steps.push(
      { goal: { x: targets[0].x, y: targets[0].y }, label: 'Moving over the part' },
      { goal: { z: clearance.height }, label: 'Setting inspection clearance' },
    );
  }
  for (const [index, target] of targets.entries()) {
    const xy = { x: target.x, y: target.y };
    const position = positions[index];
    steps.push(
      { goal: clearance.box ? { ...xy, z: position.clearance } : xy,
        label: clearance.box && index === 0 ? 'Entering the clearance box' : `Positioning for sample ${index + 1}` },
      { goal: { z: position.approach }, label: `Approaching sample ${index + 1}` },
      { goal: { z: position.probe }, label: `Probing sample ${index + 1}`, rate: probingRate, partProbe: true, dwell: .2,
        action: () => {
          const point = machine.saveSurfacePoint('Inspection');
          run.samples.push({ ...alignedPoint(point, frame, zero), feature: target.feature });
        } },
      { goal: { z: position.clearance }, label: 'Retracting to clearance' },
    );
  }
  steps.at(-1).action = () => { run.state = 'complete'; };
  machine.startPlan(steps, 'Part inspection complete.');
  run.motion = machine.plan;
  return run;
}

export function inspectionResults(run) {
  if (run.state !== 'complete') return [];
  const planes = run.samples.filter(sample => sample.feature === 'Plane').map(sample => sample.z);
  const point = run.samples.find(sample => sample.feature === 'Point');
  const height = point ? point.z : planes.reduce((sum, z) => sum + z, 0) / planes.length;
  const results = [];
  if (run.checks.height) results.push({ name: 'Top height', value: height, limit: `${formatInches(run.nominalHeight)} ± ${formatInches(heightTolerance)}`, pass: Math.abs(height - run.nominalHeight) <= heightTolerance });
  if (run.checks.variation) {
    const value = Math.max(...planes) - Math.min(...planes);
    results.push({ name: 'Sample Z range', value, limit: `≤ ${formatInches(heightTolerance)}`, pass: value <= heightTolerance });
  }
  return results;
}
