import { Vector3 } from 'three';
import { measuredDatums } from './measured-features.js';
import { coordinates, fitDatum, sameFixture, solve3, stockTargets, vector } from './datum-features.js';

const axes = ['x', 'y', 'z'];
const unit = axes.map((_, i) => new Vector3().setComponent(i, 1));
const signedAxes = ['+X', '+Y', '+Z', '-X', '-Y', '-Z'];
export const alignmentAxes = { spatial: signedAxes, planar: signedAxes };

export const alignmentFields = {
  spatial: { label: 'Spatial Rotation', options: ['plane'], accepts: ['plane', 'line', 'cylinder', 'cone'] },
  planar: { label: 'Planar Rotation', options: ['fixture-x', 'fixture-y'], accepts: ['plane', 'line', 'circle', 'cylinder', 'cone', 'point'] },
  x: { label: 'X Origin', options: ['point', 'plane'], accepts: ['point', 'plane', 'line', 'circle', 'cylinder', 'cone'] },
  y: { label: 'Y Origin', options: ['point', 'plane'], accepts: ['point', 'plane', 'line', 'circle', 'cylinder', 'cone'] },
  z: { label: 'Z Origin', options: ['point', 'plane'], accepts: ['point', 'plane', 'line', 'circle', 'cylinder', 'cone'] },
};

export const alignmentReferences = {
  point: 'Top point', plane: 'Top plane',
  'fixture-x': 'Placed part X direction', 'fixture-y': 'Placed part Y direction',
};

export function defaultAlignment() {
  return { name: '', comment: '', spatial: '', spatialAxis: '', planar: '', planarAxis: '',
    x: '', y: '', z: '', manual: false, automatic: true, zero: true, preset: false, measured: null };
}

export function savedAlignment(data) {
  const alignment = defaultAlignment();
  for (const [field, spec] of Object.entries(alignmentFields)) {
    const value = data?.[field];
    if (spec.options.includes(value) || typeof value === 'string' && /^datum:[a-z0-9-]+$/.test(value)) alignment[field] = value;
  }
  for (const [field, values] of Object.entries(alignmentAxes)) {
    if (values.includes(data?.[field + 'Axis'])) alignment[field + 'Axis'] = data[field + 'Axis'];
  }
  for (const key of ['automatic', 'manual', 'zero', 'preset']) {
    if (typeof data?.[key] === 'boolean') alignment[key] = data[key];
  }
  if (typeof data?.name === 'string') alignment.name = data.name.trim().slice(0, 64);
  if (typeof data?.comment === 'string') alignment.comment = data.comment.trim().slice(0, 640);
  const measured = data?.measured;
  if (measured && axes.every((axis) => Number.isFinite(measured[axis]))) {
    if (Array.isArray(measured.basis) && measured.basis.length === 3 &&
        measured.basis.every((axis) => axis && axes.every((key) => Number.isFinite(axis[key])))) {
      const [x, y, z] = measured.basis.map(vector);
      if ([x,y,z].every((axis) => Math.abs(axis.lengthSq()-1) < 1e-5) && x.clone().cross(y).dot(z) > .99999) {
        alignment.measured = { ...coordinates(measured), basis: measured.basis.map(coordinates) };
      }
    } else if (Number.isFinite(measured.heading)) {
      alignment.measured = { ...coordinates(measured), heading: measured.heading, vertical: measured.vertical === -1 ? -1 : 1 };
    }
  }
  return alignment;
}

export function availableAlignmentReferences(field, features, datums = []) {
  const spec = alignmentFields[field];
  return [
    ...spec.options.filter(ref => ref.startsWith('fixture-') ? features.plane : features[ref]),
    ...datums.filter((datum) => spec.accepts.includes(datum.type)).map((datum) => datum.id),
  ];
}

function getDatums(features, part, datums) {
  const stock = part && (features.point || features.plane) ? stockTargets(part) : {};
  const references = Object.fromEntries(datums.filter(datum => !part || sameFixture(datum.fixture, part)).map(datum => [datum.id, datum]));
  if (features.point && stock.point) references.point = fitDatum('point', [stock.point]);
  if (features.plane) {
    if (stock.plane) references.plane = fitDatum('plane', stock.plane);
    references['fixture-x'] = { type: 'line', axis: coordinates(unit[0]) };
    references['fixture-y'] = { type: 'line', axis: coordinates(unit[1]) };
  }
  return references;
}

function axisIndex(value) {
  return axes.indexOf(value?.[1]?.toLowerCase());
}

function orient(axis, signName) {
  if (axis.getComponent(axisIndex(signName)) < -1e-8) axis.negate();
  if (signName[0] === '-') axis.negate();
  return axis;
}

function clockDirection(secondary, origins) {
  if (secondary?.type !== 'point' && secondary?.type !== 'circle') return secondary?.axis && vector(secondary.axis);
  if (origins.some(ref => !ref?.origin)) return null;
  const guess = unit.map((axis, i) => vector(origins[i].origin).dot(axis));
  return vector(secondary.origin).sub(new Vector3(...guess));
}

function signedDirection(direction, exclude = -1) {
  if (!direction || direction.lengthSq() < 1e-8) return '';
  const indexes = [0, 1, 2].filter(index => index !== exclude);
  const index = indexes.reduce((best, i) =>
    Math.abs(direction.getComponent(i)) > Math.abs(direction.getComponent(best)) ? i : best);
  const component = direction.getComponent(index);
  if (Math.abs(component) < 1e-8) return '';
  return (component < 0 ? '-' : '+') + axes[index].toUpperCase();
}

function suggestAxes(alignment, references) {
  const primary = references[alignment.spatial];
  const spatial = alignment.spatialAxis || signedDirection(primary?.axis && vector(primary.axis));
  const secondary = references[alignment.planar];
  const clock = clockDirection(secondary, axes.map(key => references[alignment[key]]));
  if (clock && primary?.axis) {
    const normal = vector(primary.axis);
    clock.addScaledVector(normal, -clock.dot(normal));
  }
  return { spatialAxis: spatial, planarAxis: alignment.planarAxis || signedDirection(clock, axisIndex(spatial)) };
}

export function suggestedAlignmentAxes(alignment, features, part, datums) {
  return suggestAxes(alignment, getDatums(features, part, datums));
}

function originConstraint(reference, axis) {
  const point = vector(reference.origin);
  let direction = axis.clone();
  if (reference.type === 'plane') {
    direction = vector(reference.axis);
    if (Math.abs(direction.dot(axis)) < 1e-6) return null;
  } else if (['line','cylinder','cone'].includes(reference.type)) {
    const line = vector(reference.axis);
    direction.addScaledVector(line, -axis.dot(line));
    if (direction.lengthSq() < 1e-8) return null;
    direction.normalize();
  }
  return { row: direction.toArray(), value: direction.dot(point) };
}

export function datumAlignment(alignment, features, part, datums = []) {
  if (alignment.preset) return part ? { x: part.x, y: part.y, z: 0, heading: 0, vertical: 1 } : null;
  if (!part) {
    const used = new Set(Object.keys(alignmentFields).map(field => alignment[field]));
    const fixtures = datums.filter(datum => used.has(datum.id)).map(datum => datum.fixture);
    const first = fixtures[0];
    if (!first || fixtures.some(fixture => fixture?.name !== first.name || fixture.x !== first.x || fixture.y !== first.y)) return null;
  }
  const reference = getDatums(features, part, datums);
  const primary = reference[alignment.spatial];
  const { spatialAxis, planarAxis } = suggestAxes(alignment, reference);
  const primaryIndex = axisIndex(spatialAxis);
  if (primaryIndex < 0 || !primary?.axis || !alignmentFields.spatial.accepts.includes(primary.type)) return null;
  const main = orient(vector(primary.axis), spatialAxis);
  const secondary = reference[alignment.planar];
  if (alignment.planar && !secondary) return null;
  const secondaryIndex = planarAxis ? axisIndex(planarAxis) : primaryIndex === 0 ? 1 : 0;
  if (secondaryIndex < 0 || secondaryIndex === primaryIndex) return null;
  const originReferences = axes.map((key) => reference[alignment[key]]);
  if (originReferences.some((ref) => !ref?.origin)) return null;

  const clock = clockDirection(secondary, originReferences) ?? unit[secondaryIndex].clone();
  const basis = [];
  basis[primaryIndex] = main;
  clock.addScaledVector(main, -clock.dot(main));
  if (clock.lengthSq() < 1e-8) {
    if (secondary) return null;
    const fallback = unit[(3 - primaryIndex - secondaryIndex)].clone();
    clock.copy(fallback).addScaledVector(main, -fallback.dot(main));
  }
  basis[secondaryIndex] = orient(clock.normalize(), planarAxis || '+' + axes[secondaryIndex].toUpperCase());
  const remaining = 3 - primaryIndex - secondaryIndex;
  basis[remaining] = basis[(remaining + 1) % 3].clone().cross(basis[(remaining + 2) % 3]).normalize();
  const constraints = originReferences.map((item, i) => originConstraint(item, basis[i]));
  if (constraints.some((item) => !item)) return null;
  const origin = solve3(constraints.map((item) => item.row), constraints.map((item) => item.value));
  return origin ? { ...coordinates(origin), basis: basis.map(coordinates) } : null;
}

export function alignmentFrame(alignment, features, part, datums = []) {
  if (!part) return null;
  if (alignment.manual || !alignment.automatic) return alignment.measured;
  return datumAlignment(alignment, features, part, datums);
}

export function planFrame(plan, part) {
  return alignmentFrame(plan.alignment, plan.features, part, [...(plan.datums??[]), ...measuredDatums(plan)]);
}

// Saved geometry can be inspected before placement. Machine motion still uses planFrame.
export function workspaceFrame(plan, part) {
  if (part) return planFrame(plan, part);
  if (plan.alignment.measured) return plan.alignment.measured;
  if (plan.alignment.manual) return null;
  return datumAlignment(plan.alignment, plan.features, null, [...(plan.datums ?? []), ...measuredDatums(plan)]);
}

export function manualAlignmentFromPoints(points, part) {
  const touches = points.filter(point => point.kind === 'Measurement'
    && Math.abs(point.x - part.x) <= part.width / 2
    && Math.abs(point.y - part.y) <= part.depth / 2
    && (point.normal ? point.normal.z > .8 : Math.abs(point.z - part.top) <= .05)
    && (!part.heightAt || Math.abs((part.heightAt(point.x, point.y) ?? Infinity) - point.z) <= .05));
  const origin = touches[0];
  if (!origin) return null;
  const alongX = touches.find(point => Math.hypot(point.x - origin.x, point.y - origin.y) >= 1);
  if (!alongX) return null;
  return { x: origin.x, y: origin.y, z: origin.z, heading: Math.atan2(alongX.y - origin.y, alongX.x - origin.x), vertical: 1 };
}

export function frameBasis(frame) {
  if (frame?.basis) return frame.basis;
  const cos = Math.cos(frame?.heading ?? 0), sin = Math.sin(frame?.heading ?? 0);
  const vertical = frame?.vertical ?? 1;
  return [{x:cos,y:sin,z:0}, {x:-sin*vertical,y:cos*vertical,z:0}, {x:0,y:0,z:vertical}];
}

export function alignedPoint(point, frame, zero = true) {
  const offset = vector(point);
  if (frame && zero) offset.sub(vector(frame));
  return Object.fromEntries(frameBasis(frame).map((axis, i) => [axes[i], offset.dot(vector(axis))]));
}

export function machinePoint(point, frame) {
  const result = frame ? vector(frame) : new Vector3();
  frameBasis(frame).forEach((axis, i) => result.addScaledVector(vector(axis), point[axes[i]]));
  return coordinates(result);
}
