import { Vector3 } from 'three';
import { machinePoint, workspaceFrame } from './alignment.js';
import { axes, axisTravel, cmmCoordinates, cmmOrigin, travel } from './machine.js';

export const clearanceOrder = ['+Z', '+Y', '+X', '-Z', '-Y', '-X'];
export const clearanceLimits = { min: 10, max: 150 }; // Older programs saved a single height offset.
const machineLimits = { '-X': 0, '+X': travel.x, '-Y': -axisTravel.y, '+Y': 0, '-Z': -travel.z, '+Z': 0 };

export function reversedClearanceAxes(box) {
  return ['X', 'Y', 'Z'].filter(axis => box.planes['+' + axis] < box.planes['-' + axis]);
}

export function orderClearanceFaces(box) {
  const planes = { ...box.planes };
  for (const axis of reversedClearanceAxes(box)) {
    [planes['+' + axis], planes['-' + axis]] = [planes['-' + axis], planes['+' + axis]];
  }
  return { ...box, planes };
}

export function savedBox(box) {
  if (!box || !['base', 'machine', 'cmm'].includes(box.alignment) || !clearanceOrder.every(key => Number.isFinite(box.planes?.[key]))) return null;
  const planes = Object.fromEntries(clearanceOrder.map(key => [key, box.planes[key]]));
  if (axes.some(axis => planes['+' + axis.toUpperCase()] <= planes['-' + axis.toUpperCase()])) return null;
  return { alignment: box.alignment, planes };
}

function cornersAt({ planes }, frame) {
  const values = ['X', 'Y', 'Z'].map(axis => [planes['-' + axis], planes['+' + axis]]);
  return [0,1,2,3,4,5,6,7].map(i => machinePoint({
    x: values[0][i & 1], y: values[1][(i >> 1) & 1], z: values[2][(i >> 2) & 1],
  }, frame));
}

export function boxCorners(box) {
  return cornersAt(box, cmmOrigin);
}

export function resolveClearanceBox(plan, part) {
  const box = plan.clearanceBox;
  if (!box || box.alignment === 'cmm') return box;
  const frame = box.alignment === 'base' ? workspaceFrame(plan, part) : null;
  if (box.alignment === 'base' && !frame) return null;
  // Re-express old boxes in CMM coordinates. A rotated box becomes its enclosing axis-aligned box.
  const corners = cornersAt(box, frame).map(cmmCoordinates);
  const planes = {};
  for (const axis of axes) {
    const values = corners.map(point => point[axis]);
    const name = axis.toUpperCase();
    planes['-' + name] = Math.max(machineLimits['-' + name], Math.min(...values));
    planes['+' + name] = Math.min(machineLimits['+' + name], Math.max(...values));
  }
  return savedBox({ alignment: 'cmm', planes });
}

const boundsCache = new WeakMap();
function partBounds(part) {
  const cached = boundsCache.get(part);
  if (cached) return cached;
  const min = new Vector3(Infinity, Infinity, Infinity), max = min.clone().negate();
  const sample = new Vector3();
  function include(x, y, z) {
    sample.set(x, y - cmmOrigin.y, z - cmmOrigin.z);
    min.min(sample);
    max.max(sample);
  }
  if (part.group) {
    const point = new Vector3();
    for (const mesh of part.group.children) {
      const positions = mesh.geometry.getAttribute('position');
      if (!positions) continue;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
        include(part.x + point.x, part.y - point.z, point.y);
      }
    }
  } else {
    for (const x of [-part.width/2, part.width/2])
      for (const y of [-part.depth/2, part.depth/2])
        for (const z of [0, part.top]) include(part.x+x, part.y+y, z);
  }
  const bounds = [min, max];
  boundsCache.set(part, bounds);
  return bounds;
}

export function cadClearanceBox(part, margin) {
  if (!part || !Number.isFinite(margin) || margin < 0) return null;
  const [min, max] = partBounds(part);
  const planes = {};
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) {
    planes['-' + axis] = Math.max(machineLimits['-' + axis], min.getComponent(i) - margin);
    planes['+' + axis] = Math.min(machineLimits['+' + axis], max.getComponent(i) + margin);
  }
  return savedBox({ alignment: 'cmm', planes });
}

export function previewClearanceBox(box, part, margin, position, nextFace) {
  const reference = cadClearanceBox(part, margin)?.planes ?? machineLimits;
  const confirmed = clearanceOrder.filter(key => Number.isFinite(box.planes[key]));
  const planes = { ...reference };
  const live = position && nextFace ? cmmCoordinates(position) : null;
  if (live) {
    for (const key of clearanceOrder.filter(key => key[0] === nextFace[0])) {
      planes[key] = live[key[1].toLowerCase()];
    }
  }
  for (const key of confirmed) planes[key] = box.planes[key];
  if (nextFace) {
    for (const axis of ['X', 'Y', 'Z']) {
      const upper = '+' + axis, lower = '-' + axis;
      const captured = confirmed.indexOf(upper);
      if (confirmed.includes(lower)) continue;
      if (live && nextFace.startsWith('-')) {
        if (captured >= 0 && planes[upper] < planes[lower]) {
          [planes[upper], planes[lower]] = [planes[lower], planes[upper]];
          confirmed[captured] = lower;
        }
      } else if ((captured >= 0 || live) && planes[upper] < (reference[lower] + reference[upper]) / 2) {
        // Before the opposite value is available, place the first sample on the nearer side.
        planes[lower] = planes[upper];
        planes[upper] = reference[upper];
        if (captured >= 0) confirmed[captured] = lower;
      }
    }
  }
  for (const axis of ['X', 'Y', 'Z']) {
    const upper = '+' + axis, lower = '-' + axis;
    if (confirmed.includes(upper) && confirmed.includes(lower)) continue;
    // Keep an estimated face on the correct side during typing or probing.
    if (planes[upper] > planes[lower]) continue;
    if (confirmed.includes(upper) || (!confirmed.includes(lower) && nextFace?.startsWith('+'))) {
      planes[lower] = Math.min(reference[lower], planes[upper] - 2);
    } else {
      planes[upper] = Math.max(reference[upper], planes[lower] + 2);
    }
  }
  return { corners: boxCorners({ planes }), confirmed };
}

export function clearanceIssue(box) {
  const missing = clearanceOrder.filter(face => !Number.isFinite(box?.planes?.[face]));
  if (missing.length) {
    return `Missing ${missing.join(', ')}. Enter the values or use I-POS three times at each corner.`;
  }
  for (const axis of ['X', 'Y', 'Z']) {
    if (box.planes['+' + axis] < box.planes['-' + axis]) {
      return `The ${axis} faces are reversed. Select Order faces to put the larger coordinate on +${axis}.`;
    }
    if (box.planes['+' + axis] === box.planes['-' + axis]) {
      return `The ${axis} faces have the same coordinate. Capture farther apart along the CMM’s ${axis} axis or edit the two values.`;
    }
  }
  if (box.planes['-X'] < -1e-8) return 'Enter zero or positive CMM X coordinates.';
  if (box.planes['+Y'] > 1e-8 || box.planes['+Z'] > 1e-8) return 'Enter zero or negative CMM Y and Z coordinates.';
  return '';
}

export function planClearance(plan, machine) {
  const { part, tipOffset } = machine;
  if (!plan.clearanceBox && plan.clearance >= clearanceLimits.min && plan.clearance <= clearanceLimits.max) {
    if (!part) return { issue: 'Place a workpiece on the granite.' };
    return { height: part.top + plan.clearance - tipOffset };
  }
  if (!plan.clearanceBox) return { issue: 'Open Clearance Plane and set the six faces first.' };
  const box = resolveClearanceBox(plan, part);
  if (!box) return { issue: 'Place the original workpiece to convert the saved clearance box, or set six new CMM faces.' };
  const issue = clearanceIssue(box);
  return issue ? { issue } : { box, corners: boxCorners(box) };
}

// Intersect the programmed CMM box with the mounted stylus's vertical travel.
export function clearanceSpan({ planes }, point, tipOffset) {
  const { x, y } = cmmCoordinates(point);
  if (x < planes['-X'] - 1e-8 || x > planes['+X'] + 1e-8 ||
      y < planes['-Y'] - 1e-8 || y > planes['+Y'] + 1e-8) return null;
  const min = Math.max(0, tipOffset, planes['-Z'] + cmmOrigin.z);
  const max = Math.min(travel.z + tipOffset, planes['+Z'] + cmmOrigin.z);
  return min <= max ? { min, max } : null;
}

export function teachPlane(box, tip, index) {
  const key = clearanceOrder[index];
  const position = cmmCoordinates(tip);
  const taught = { ...box, planes: { ...box.planes, [key]: position[key[1].toLowerCase()] } };
  return index >= 3 ? orderClearanceFaces(taught) : taught;
}

export function testClearancePlane(machine, box, key) {
  if (!machine.canStart() || !machine.loaded || !machine.speed) return machine.report('Enable the drives, mount a stylus, and finish current motion before a test drive.');
  const issue = clearanceIssue(box);
  if (issue) return machine.report(issue);
  if (!clearanceOrder.includes(key)) return machine.report('Select a clearance face to test.');

  const point = cmmCoordinates(machine.tipPosition);
  for (const axis of axes) {
    const name = axis.toUpperCase();
    point[axis] = Math.max(box.planes['-' + name], Math.min(box.planes['+' + name], point[axis]));
  }
  point[key[1].toLowerCase()] = box.planes[key];
  const target = machinePoint(point, cmmOrigin);
  const goal = { ...target, z: target.z - machine.tipOffset };
  const zMin = Math.max(0, -machine.tipOffset);
  if (goal.x < -1e-6 || goal.x > travel.x + 1e-6 || goal.y < -1e-6 || goal.y > axisTravel.y + 1e-6 ||
      goal.z < zMin - 1e-6 || goal.z > travel.z + 1e-6) return machine.report('This point on the selected plane is outside axis travel.');

  const steps = machine.dock ? machine.socketExitSteps(true) : [];
  steps.push({ goal, label: 'Reaching the selected clearance plane', rate: 35 });
  return machine.startPlan(steps, `Clearance plane ${key} reached.`);
}
