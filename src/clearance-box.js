import { Vector3 } from 'three';
import { alignedPoint, frameBasis, machinePoint, workspaceFrame } from './alignment.js';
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
  return alignment === 'base' ? workspaceFrame(plan, part) : null;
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

export function clearanceIssue(box, frame) {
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
  return '';
}

export function planClearance(plan, machine) {
  const { part, tipOffset } = machine;
  const box = plan.clearanceBox;
  if (!box && plan.clearance >= clearanceLimits.min && plan.clearance <= clearanceLimits.max) {
    if (!part) return { issue: 'Place a workpiece on the granite.' };
    return { height: part.top + plan.clearance - tipOffset };
  }
  if (!box) return { issue: 'Open Clearance Plane and set the six faces first.' };
  const frame = boxFrame(plan, part);
  const issue = clearanceIssue(box, frame);
  return issue ? { issue } : { box, frame, corners: boxCorners(box, frame) };
}

// Intersect a vertical machine move with the six local faces and Z travel.
export function clearanceSpan(box, frame, point, tipOffset) {
  const local = alignedPoint({ x: point.x, y: point.y, z: 0 }, frame);
  const basis = frameBasis(frame);
  let min = Math.max(0, tipOffset), max = travel.z + tipOffset;
  for (const [i, axis] of axes.entries()) {
    const lower = box.planes['-' + axis.toUpperCase()] - local[axis];
    const upper = box.planes['+' + axis.toUpperCase()] - local[axis];
    const slope = basis[i].z;
    if (Math.abs(slope) < 1e-9) {
      if (lower > 1e-8 || upper < -1e-8) return null;
      continue;
    }
    const a = lower / slope, b = upper / slope;
    min = Math.max(min, Math.min(a, b));
    max = Math.min(max, Math.max(a, b));
  }
  return min <= max ? { min, max } : null;
}

export function teachPlane(box, frame, tip, index) {
  const key = clearanceOrder[index];
  const position = alignedPoint(tip, frame);
  const taught = { ...box, planes: { ...box.planes, [key]: position[key[1].toLowerCase()] } };
  return index >= 3 ? orderClearanceFaces(taught) : taught;
}

export function testClearancePlane(machine, box, frame, key) {
  if (!machine.canStart() || !machine.loaded || !machine.speed) return machine.report('Enable the drives, mount a stylus, and finish current motion before a test drive.');
  const issue = clearanceIssue(box, frame);
  if (issue) return machine.report(issue);
  if (!clearanceOrder.includes(key)) return machine.report('Select a clearance face to test.');

  const point = alignedPoint(machine.tipPosition, frame);
  for (const axis of axes) {
    const name = axis.toUpperCase();
    point[axis] = Math.max(box.planes['-' + name], Math.min(box.planes['+' + name], point[axis]));
  }
  point[key[1].toLowerCase()] = box.planes[key];
  const target = machinePoint(point, frame);
  const goal = { ...target, z: target.z - machine.tipOffset };
  const zMin = Math.max(0, -machine.tipOffset);
  if (goal.x < -1e-6 || goal.x > travel.x + 1e-6 || goal.y < -1e-6 || goal.y > travel.y + 1e-6 ||
      goal.z < zMin - 1e-6 || goal.z > travel.z + 1e-6) return machine.report('This point on the selected plane is outside axis travel.');

  const steps = machine.dock ? machine.socketExitSteps(true) : [];
  steps.push({ goal, label: 'Reaching the selected clearance plane', rate: 35 });
  return machine.startPlan(steps, `Clearance plane ${key} reached.`);
}
