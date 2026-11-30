import { Vector3 } from 'three';
import { formatInches } from './calibration.js';
import { alignedPoint, frameBasis, machinePoint, planFrame } from './alignment.js';
import { axes, travel } from './machine.js';

export const clearanceOrder = ['+Z', '+Y', '+X', '-Z', '-Y', '-X'];
export const clearanceLimits = { min: 10, max: 150 }; // Older programs saved a single height offset.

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
  if (!box || !['base', 'machine'].includes(box.alignment) || !clearanceOrder.every(key => Number.isFinite(box.planes?.[key]))) return null;
  const planes = Object.fromEntries(clearanceOrder.map(key => [key, box.planes[key]]));
  if (axes.some(axis => planes['+' + axis.toUpperCase()] <= planes['-' + axis.toUpperCase()])) return null;
  return { alignment: box.alignment, planes };
}

export function boxFrame(plan, part, alignment = plan.clearanceBox?.alignment) {
  return alignment === 'base' ? planFrame(plan, part) : null;
}

export function boxCorners(box, frame) {
  const { planes } = box;
  const values = ['X', 'Y', 'Z'].map(axis => [planes['-' + axis], planes['+' + axis]]);
  return [0,1,2,3,4,5,6,7].map(i => machinePoint({
    x: values[0][i & 1], y: values[1][(i >> 1) & 1], z: values[2][(i >> 2) & 1],
  }, frame));
}

const boundsCache = new WeakMap();
function partBounds(part, frame) {
  const key = JSON.stringify([frame?.x, frame?.y, frame?.z, frameBasis(frame)]);
  const cached = boundsCache.get(part);
  if (cached?.key === key) return cached.bounds;
  const origin = frame ?? { x:0, y:0, z:0 };
  const basis = frameBasis(frame).map(axis => new Vector3(axis.x, axis.y, axis.z));
  const local = new Vector3(), offset = new Vector3(), min = new Vector3(Infinity,Infinity,Infinity), max = min.clone().negate();
  function include(x, y, z) {
    offset.set(x - origin.x, y - origin.y, z - origin.z);
    local.set(...basis.map(axis => offset.dot(axis)));
    min.min(local);
    max.max(local);
  }
  if (part.group) {
    const point = new Vector3();
    for (const mesh of part.group.children) {
      const positions = mesh.geometry.getAttribute('position');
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
  boundsCache.set(part, { key, bounds });
  return bounds;
}

export function cadClearanceBox(part, alignment, frame, margin) {
  if (!part || (alignment === 'base' && !frame) || !Number.isFinite(margin) || margin < 0) return null;
  const [min, max] = partBounds(part, frame);
  const planes = {};
  const basis = frameBasis(frame);
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) {
    planes['-' + axis] = min.getComponent(i) - margin;
    planes['+' + axis] = max.getComponent(i) + margin;
    // Keep the granite-side face reachable when this frame axis is vertical.
    if (basis[i].z > .999999) planes['-' + axis] = Math.max(planes['-' + axis], 0 - (frame?.z ?? 0));
    if (basis[i].z < -.999999) planes['+' + axis] = Math.min(planes['+' + axis], frame?.z ?? 0);
  }
  return { alignment, planes };
}

export function previewClearanceBox(box, frame, part, margin, position, nextFace) {
  if (box.alignment === 'base' && !frame) return null;
  const reference = part ? cadClearanceBox(part, box.alignment, frame, margin)?.planes :
    { '-X': 0, '+X': travel.x, '-Y': 0, '+Y': travel.y, '-Z': 0, '+Z': travel.z };
  if (!reference) return null;
  const confirmed = clearanceOrder.filter(key => Number.isFinite(box.planes[key]));
  const planes = { ...reference };
  const live = position && nextFace ? alignedPoint(position, frame) : null;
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
  return { corners: boxCorners({ planes }, frame), confirmed };
}

export function clearanceIssue(box, frame, part) {
  if (!part) return 'Place a workpiece on the granite.';
  if (box?.alignment === 'base' && !frame) return 'Set the Base Alignment or select the Machine frame.';
  const missing = clearanceOrder.filter(face => !Number.isFinite(box?.planes?.[face]));
  if (missing.length) {
    return `Missing ${missing.join(', ')}. Enter the values or use I-POS three times at each corner.`;
  }
  for (const axis of ['X', 'Y', 'Z']) {
    if (box.planes['+' + axis] < box.planes['-' + axis]) {
      return `The ${axis} faces are reversed in this alignment. Select Order faces to put the larger coordinate on +${axis}.`;
    }
    if (box.planes['+' + axis] === box.planes['-' + axis]) {
      return `The ${axis} faces have the same coordinate. Capture farther apart along the selected alignment’s ${axis} axis or edit the two values.`;
    }
  }
  const [min, max] = partBounds(part, frame);
  for (const [i, axis] of ['X','Y','Z'].entries()) {
    const lower = min.getComponent(i), upper = max.getComponent(i);
    if (box.planes['-' + axis] > lower + .005) return `Set −${axis} to ${formatInches(lower)} in or less to clear the workpiece. Edit that face or generate all six from CAD.`;
    if (box.planes['+' + axis] < upper - .005) return `Set +${axis} to ${formatInches(upper)} in or more to clear the workpiece. Edit that face or generate all six from CAD.`;
  }
  return '';
}

export function planClearance(plan, machine) {
  const { part, tipOffset } = machine;
  if (!part) return { issue: 'Place a workpiece on the granite.' };
  const box = plan.clearanceBox;
  if (!box && plan.clearance >= clearanceLimits.min && plan.clearance <= clearanceLimits.max) {
    return { height: part.top + plan.clearance - tipOffset };
  }
  if (!box) return { issue: 'Open Clearance Plane and set the six faces first.' };
  const frame = boxFrame(plan, part);
  const issue = clearanceIssue(box, frame, part);
  if (issue) return { issue };
  const corners = boxCorners(box, frame);
  const height = Math.max(...corners.map(point => point.z)) - tipOffset;
  if (height < part.top - tipOffset + .1) {
    return { issue: `Raise the top clearance above the workpiece by at least ${formatInches(.1)} in.` };
  }
  if (height > travel.z + .00002) {
    return { issue: 'The top of the box is above Z travel for the mounted stylus. Lower it or use a smaller CAD offset.' };
  }
  return { height: Math.min(height, travel.z), corners };
}

export function teachPlane(box, frame, tip, index) {
  const key = clearanceOrder[index];
  const position = alignedPoint(tip, frame);
  const taught = { ...box, planes: { ...box.planes, [key]: position[key[1].toLowerCase()] } };
  return index >= 3 ? orderClearanceFaces(taught) : taught;
}

export function testClearancePlane(machine, box, frame, key) {
  if (!machine.canStart() || !machine.loaded || !machine.speed || !machine.part) return machine.report('Enable the drives, mount a stylus, and finish current motion before a test drive.');
  if (!clearanceOrder.includes(key) || !Number.isFinite(box.planes[key])) return machine.report('Enter the selected clearance value first.');
  const point = alignedPoint(machine.tipPosition, frame);
  point[key[1].toLowerCase()] = box.planes[key];
  const target = machinePoint(point, frame);
  const z = target.z - machine.tipOffset;
  if (target.x < -1e-6 || target.x > travel.x + 1e-6 || target.y < -1e-6 || target.y > travel.y + 1e-6 ||
      target.z < -1e-6 || z > travel.z + 1e-6) return machine.report('This point on the selected plane is outside axis travel.');
  const { part } = machine;
  if (target.z < part.top + 2 && Math.abs(target.x - part.x) < part.width / 2 + 2 &&
      Math.abs(target.y - part.y) < part.depth / 2 + 2) return machine.report('Jog outside the workpiece before testing this face.');
  const raise = Math.max(machine.position.z, part.top + 25 - machine.tipOffset, z);
  const travelSteps = machine.dock ? machine.clearanceSteps() : [];
  return machine.startPlan([...travelSteps,
    { goal: { z: raise }, label: 'Raising for clearance plane test' },
    { goal: { x: Math.max(0, Math.min(travel.x, target.x)), y: Math.max(0, Math.min(travel.y, target.y)) }, label: 'Travelling above the test position' },
    { goal: { z: Math.max(-machine.tipOffset, z) }, label: 'Reaching the selected clearance plane', rate: 35 },
  ], `Clearance plane ${key} reached.`);
}
