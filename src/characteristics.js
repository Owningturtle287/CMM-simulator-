import { Vector3 } from 'three';
import { alignedPoint, frameBasis, workspaceFrame } from './alignment.js';
import { formatMeasurement, millimetersPerInch } from './calibration.js';
import { circleFit, fitDatum, sameFixture, vector } from './datum-features.js';
import { angleReadout, featureTypes, planarAxes } from './feature-fit.js';
import { featureName, fitFeature } from './measured-features.js';
import { characteristicSpecs } from './characteristic-catalog.js';
import { cmmOrigin } from './machine.js';

const xyz = ['x', 'y', 'z'];
const deg = 180 / Math.PI;
const epsilon = 1e-8;
const range = values => Math.max(...values) - Math.min(...values);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const angle360 = (y, x) => (Math.atan2(y, x) * deg + 360) % 360;
const axisNumber = axis => xyz.indexOf(axis);
const fallbackAxis = (axis, fallback) => axisNumber(axis) < 0 ? fallback : axisNumber(axis);
const roundAngle = (a, b) => Math.acos(Math.min(1, Math.abs(a.dot(b)))) * deg;
const perpendicular = (offset, axis) => offset.clone().addScaledVector(axis, -offset.dot(axis));
const fixtureMatches = (fixture, part) => !part || sameFixture(fixture, part);
const display = (result) => ({ values: [], issue: result });
const pointsNeeded = 'Capture more distinct surface points to evaluate this characteristic.';

export function characteristicFeatures(plan, part) {
  const features = new Map();
  for (const row of plan.datums ?? []) {
    if (!fixtureMatches(row.fixture, part)) continue;
    features.set(row.id, { ...row, center: vector(row.origin), axis: row.axis && vector(row.axis), measured: [] });
  }
  for (const record of plan.measuredFeatures ?? []) {
    const fit = fitFeature(plan, record);
    if (!fit || !fixtureMatches(fit.measured[0].fixture, part)) continue;
    // A provisional one-section fit can support a circle check, while the final type may become a cylinder.
    features.set(record.id, { ...fit, id: record.id, name: featureName(plan, record), reference: record.reference ?? 'machine', nominal: record.nominal });
  }
  for (const [index, sample] of (plan.surfacePoints ?? []).entries()) {
    if (!fixtureMatches(sample.fixture, part)) continue;
    const id = 'touch:' + index;
    features.set(id, { id, name: 'Touch ' + (index + 1), type: 'point', center: vector(sample), axis: vector(sample.normal), measured: [sample], raw: true });
  }
  return features;
}

export function allowedCharacteristicFeature(feature, types, includeTouches = false) {
  return feature && (!types || types.includes(feature.type)) && (!feature.raw || includeTouches);
}

const referenceId = /^(datum:[a-z0-9-]+|touch:\d+)$/;
const checkId = /^check:[a-z0-9-]+$/;
export function restoreCharacteristics(raw) {
  if (!Array.isArray(raw)) return [];
  const known = new Set();
  return raw.slice(0, 150).flatMap(row => {
    if (!row || !checkId.test(row.id) || known.has(row.id) || !Object.hasOwn(characteristicSpecs, row.type) || typeof row.name !== 'string') return [];
    const spec = characteristicSpecs[row.type];
    const next = { id: row.id, type: row.type, name: row.name.trim().slice(0, 64) || spec.name };
    known.add(next.id);
    for (const key of ['first', 'second', 'datum1', 'datum2', 'datum3']) {
      if (typeof row[key] === 'string' && referenceId.test(row[key])) next[key] = row[key];
    }
    for (const key of ['nominal', 'upper', 'lower', 'x', 'y', 'z', 'start', 'sweep', 'referenceLength', 'referenceWidth', 'sectorAngle', 'overlap', 'basicAngle', 'input']) {
      if (Number.isFinite(row[key]) && Math.abs(row[key]) <= 1e9) next[key] = row[key];
    }
    for (const [key, range] of Object.entries({
      alignment: ['base', 'machine'], axis: [...xyz, 'auto'], mode: ['full', 'plane', 'angle', 'axis'],
      relation1: ['parallel', 'perpendicular'], relation2: ['parallel', 'perpendicular'],
      side1: ['center', 'min', 'max'], side2: ['center', 'min', 'max'],
      component: [...xyz, 'radius', 'angle', 'height'], unit: ['in', '°', 'number'],
      operation: ['manual', 'absolute', 'sum', 'difference'],
    })) if (range.includes(row[key])) next[key] = row[key];
    for (const key of ['members', 'inputs']) {
      const rule = key === 'members' ? referenceId : checkId;
      if (Array.isArray(row[key])) next[key] = [...new Set(row[key].filter(id => typeof id === 'string' && rule.test(id)))].slice(0, 80);
    }
    if (typeof row.comment === 'string') next.comment = row.comment.slice(0, 640);
    return [next];
  });
}

function vectorFromDatums(direction, datums, row) {
  const forbidden = [];
  for (const [index, datum] of datums.entries()) {
    if (!datum) continue;
    const parallel = row['relation' + (index + 1)] !== 'perpendicular';
    const plane = datum.type === 'plane';
    forbidden.push(...(parallel === plane ? [datum.axis] : planarAxes(datum.axis)));
  }
  const basis = [];
  for (const item of forbidden) {
    const orthogonal = basis.reduce(perpendicular, item);
    if (orthogonal.lengthSq() > epsilon) basis.push(orthogonal.normalize());
  }
  return basis.reduce(perpendicular, direction);
}

function cartesianDistance(first, second, datumOptions, bases, row) {
  const delta = first.center.clone().sub(second.center);
  const axis = axisNumber(row.axis);
  let vector = bases[axis]?.clone() ?? delta.clone();
  if (axis < 0 && second.type === 'plane') vector = second.axis.clone();
  if (axis < 0 && ['line', 'cylinder', 'cone'].includes(second.type)) vector = perpendicular(delta, second.axis);
  vector = vectorFromDatums(vector, datumOptions, row);
  if (vector.lengthSq() < epsilon) {
    if (!datumOptions.some(Boolean)) return 0;
    return display('The datum constraints leave no measuring direction. Change the selected axis or datum relation.');
  }
  return Math.abs(delta.dot(vector.normalize()));
}

function measuringAngle(axis, type, basis) {
  const direction = new Vector3(...basis.map(base => base.dot(axis)));
  switch (type) {
    case 'projection-one': return angleReadout(direction).a1.value;
    case 'projection-two': return angleReadout(direction).a2.value;
    case 'inclination': return direction.angleTo(new Vector3(0, 0, 1)) * deg;
    case 'rotation': return direction.x || direction.y ? angle360(direction.y, direction.x) : display('Rotation needs a component in the XY plane.');
    default: return roundAngle(axis, basis[2]);
  }
}

function opposedDiameters(feature) {
  const axis = feature.axis;
  if (!axis) return [];
  const contacts = feature.measured.map(vector).map(point => {
    const offset = point.clone().sub(feature.center);
    const height = offset.dot(axis);
    return { point, height, radial: offset.addScaledVector(axis, -height).normalize() };
  });
  const diameters = [];
  for (let i = 0; i < contacts.length; i++) {
    for (let j = i + 1; j < contacts.length; j++) {
      const a = contacts[i], b = contacts[j];
      if (Math.abs(a.height - b.height) <= .025 && a.radial.dot(b.radial) <= -.99985) {
        diameters.push(a.point.distanceTo(b.point));
      }
    }
  }
  return diameters;
}

function axisFromDatums(first, second) {
  if (!second) return { center: first.center, axis: first.axis };
  const move = second.center.clone().sub(first.center);
  const axis = move.lengthSq() > epsilon ? move.normalize() : first.axis.clone();
  if (Math.abs(axis.dot(first.axis)) < .98 || Math.abs(axis.dot(second.axis)) < .98) return null;
  return { center: first.center, axis };
}

function orientationDeviation(feature, datum, type, angle) {
  const target = type === 'perpendicularity' ? 90 : type === 'parallelism' ? 0 : angle;
  if (!(target >= 0 && target <= 90)) return display('Enter a basic angle between 0° and 90°.');
  const measured = roundAngle(feature.axis, datum.axis);
  if (feature.type === 'plane') {
    if (feature.measured.length < 3) return display(pointsNeeded);
    let tangent = perpendicular(feature.axis, datum.axis).normalize();
    if (!tangent.lengthSq()) [tangent] = planarAxes(datum.axis);
    const theta = target / deg;
    const normal = datum.axis.clone().multiplyScalar(Math.cos(theta))
      .addScaledVector(tangent, Math.sign(feature.axis.dot(datum.axis) || 1) * Math.sin(theta));
    if (datum.type !== 'plane') {
      // Plane normals are perpendicular to the datum line when the plane is parallel to it.
      normal.copy(datum.axis).multiplyScalar(Math.sin(theta)).addScaledVector(tangent, Math.cos(theta));
    }
    return range(feature.measured.map(point => vector(point).dot(normal)));
  }
  const span = feature.range ? range(feature.range) :
    feature.measured.length > 1 ? range(feature.measured.map(point => vector(point).dot(feature.axis))) : 0;
  if (!span) return display('The feature needs a measured axial span.');
  const referenceAngle = datum.type === 'plane' ? 90 - measured : measured;
  return span * Math.sin(Math.abs(referenceAngle - target) / deg);
}

function checkRunout(feature, datum, type) {
  if (feature.measured.length < 4) return display(pointsNeeded);
  const axial = type.endsWith('axial');
  const offsets = feature.measured.map(point => vector(point).sub(datum.center));
  const levels = offsets.map(point => point.dot(datum.axis));
  const radii = offsets.map(point => perpendicular(point, datum.axis).length());
  if (type.startsWith('total')) return range(axial ? levels : radii);
  if (type === 'radial' && feature.type === 'circle') return range(radii);
  const section = axial ? radii : levels;
  const deviations = axial ? levels : radii;
  const sorted = section.map((coordinate, i) => ({ coordinate, value: deviations[i] })).sort((a, b) => a.coordinate - b.coordinate);
  const slices = [];
  for (const sample of sorted) {
    if (!slices.length || sample.coordinate - slices.at(-1)[0].coordinate > .05) slices.push([]);
    slices.at(-1).push(sample);
  }
  const candidates = slices.filter(slice => slice.length >= 3).map(slice => range(slice.map(sample => sample.value)));
  return candidates.length ? Math.max(...candidates) : display('Capture at least three points on a common circular section about the datum axis.');
}

function formDeviation(type, feature, referenceLength) {
  if (type.startsWith('straightness')) {
    if (feature.measured.length < 3) return display(pointsNeeded);
    const normal = feature.measured.reduce((sum, point) => sum.add(vector(point.normal)), new Vector3());
    const direction = perpendicular(normal, feature.axis).normalize();
    if (!direction.lengthSq()) return display('Capture a line with a consistent probing direction.');
    const samples = feature.measured.map(vector);
    if (type === 'straightness') return range(samples.map(point => point.dot(direction)));
    if (!(referenceLength > 0)) return display('Enter a positive reference length.');
    const values = samples.map(point => ({ along: point.dot(feature.axis), offset: point.dot(direction) })).sort((a,b) => a.along - b.along);
    let max;
    for (const sample of values) {
      const segment = values.filter(other => other.along >= sample.along - epsilon && other.along <= sample.along + referenceLength * millimetersPerInch + epsilon);
      if (segment.length >= 3) max = Math.max(max ?? 0, range(segment.map(item => item.offset)));
    }
    return max ?? display('Capture at least three points within the reference length.');
  }
  if (!feature.residuals || feature.count <= featureTypes[feature.type].minimum) return display(pointsNeeded);
  return range(feature.residuals);
}

function sectorRoundness(feature, row) {
  if (!(row.sectorAngle > 0 && row.sectorAngle <= 360 && row.overlap >= 0 && row.overlap <= 95)) {
    return display('Enter a sector angle up to 360° and overlap from 0–95%.');
  }
  const [u, v] = planarAxes(feature.axis);
  const samples = feature.measured.map(vector).map(point => point.sub(feature.center));
  const angles = samples.map(point => angle360(point.dot(v), point.dot(u)));
  const increment = Math.max(1, row.sectorAngle * (1 - row.overlap / 100));
  let worst;
  for (let start = 0; start < 360; start += increment) {
    const section = samples.filter((_, index) => (angles[index] - start + 360) % 360 <= row.sectorAngle);
    if (section.length < 4) continue;
    const fitted = circleFit(section, feature.axis);
    if (!fitted) continue;
    const radii = section.map(point => perpendicular(point.clone().sub(fitted.offset), feature.axis).length());
    worst = Math.max(worst ?? 0, range(radii));
  }
  return worst ?? display('Capture four or more distinct touches in a sector to evaluate sector roundness.');
}

function sectionalFlatness(feature, row, basis) {
  if (!(row.referenceLength > 0 && row.referenceWidth > 0)) return display('Enter a positive reference length and width.');
  if (feature.measured.length > 300) return display('Use a discrete sample of up to 300 points for reference flatness.');
  const [u, v] = planarAxes(feature.axis, basis[0]);
  const projected = feature.measured.map(point => {
    const offset = vector(point).sub(feature.center);
    return { point, u: offset.dot(u), v: offset.dot(v) };
  });
  const length = row.referenceLength * millimetersPerInch;
  const width = row.referenceWidth * millimetersPerInch;
  const windows = new Map();
  for (const sample of projected) {
    const x = Math.floor((sample.u + epsilon) / (length / 2));
    const y = Math.floor((sample.v + epsilon) / (width / 2));
    for (const [i, j] of [[x,y], [x-1,y], [x,y-1], [x-1,y-1]]) {
      const key = i + ':' + j;
      if (!windows.has(key)) windows.set(key, []);
      windows.get(key).push(sample.point);
    }
  }
  let worst;
  for (const section of windows.values()) {
    if (section.length < 4) continue;
    const fit = fitDatum('plane', section);
    if (!fit) continue;
    const axis = vector(fit.axis);
    worst = Math.max(worst ?? 0, range(section.map(point => vector(point).dot(axis))));
  }
  return worst ?? display('Capture at least four spread-out points within a reference rectangle.');
}

function radialSamples(feature, row) {
  if (!feature.axis || feature.measured.length < 3) return [];
  const [u, v] = planarAxes(feature.axis);
  const start = row.start ?? 0, sweep = row.sweep ?? 360;
  return feature.measured.flatMap(point => {
    const offset = vector(point).sub(feature.center);
    const angle = angle360(offset.dot(v), offset.dot(u));
    if ((angle - start % 360 + 360) % 360 > sweep) return [];
    return [{ label: angle.toFixed(2) + '°', value: perpendicular(offset, feature.axis).length() }];
  });
}

function pitch(row, spec, features, frame, zero) {
  const coordinates = (row.members ?? []).map(id => features.get(id))
    .filter(feature => allowedCharacteristicFeature(feature, spec.first)).map(feature => alignedPoint(feature.center, frame, zero));
  if (coordinates.length < 3) return display('Select at least three measured pattern members.');
  if (row.type === 'linear-pitch') {
    const axis = fallbackAxis(row.axis, 0);
    const distances = coordinates.map(p => p[xyz[axis]]).sort((a, b) => a - b);
    return distances.slice(1).map((distance, i) => ({ label: 'Pitch ' + (i + 1), value: distance - distances[i] }));
  }
  const axis = fallbackAxis(row.axis, 2);
  const u = xyz[(axis + 1) % 3], v = xyz[(axis + 2) % 3];
  const angles = coordinates.map(p => angle360(p[v], p[u])).sort((a, b) => a - b);
  return angles.map((angle, i) => ({ label: 'Pitch ' + (i + 1), value: ((angles[i + 1] ?? angles[0] + 360) - angle) }));
}

function evaluateGeometry(spec, row, first, second, datums, frame, zero) {
  const { id } = spec;
  const basis = frameBasis(frame).map(vector);
  const p = alignedPoint(first.center, frame, zero);
  if (xyz.includes(id)) return p[id];
  if (id === 'diameter' || id === 'radius') return first.radius ? first.radius * (id === 'diameter' ? 2 : 1) : display('Select a feature with a fitted radius.');
  if (id === 'radius-profile') return radialSamples(first, row);
  if (id === 'two-diameter') {
    const sizes = opposedDiameters(first);
    return sizes.length ? [{ label: 'Minimum', value: Math.min(...sizes) }, { label: 'Maximum', value: Math.max(...sizes) }] :
      display('Probe opposite points at the same height to measure a two-point diameter.');
  }
  if (id === 'two-distance' && second) return first.center.distanceTo(second.center);
  if (id === 'two-distance') return display(first.type === 'point' ? 'Select the second touch.' : 'Paired source surfaces are needed for symmetry-plane evaluation.');
  if (id === 'polar-radius') return Math.hypot(p.x, p.y);
  if (id === 'polar-angle') return Math.hypot(p.x, p.y) > epsilon ? angle360(p.y, p.x) : display('Select a feature away from the polar origin.');
  if (id === 'polar-height') return p.z;
  if (id === 'cone-angle' || id === 'half-cone-angle') return Number.isFinite(first.slope) ?
    Math.atan(Math.abs(first.slope)) * deg * (id === 'cone-angle' ? 2 : 1) : display('Measure the cone at two heights first.');
  if (id === 'feature-angle' && second) return roundAngle(first.axis, second.axis);
  if (['projection-one', 'projection-two', 'inclination', 'rotation', 'feature-angle'].includes(id)) return measuringAngle(first.axis, id, basis);
  if (id === 'cartesian') return cartesianDistance(first, second, datums, basis, row);
  if (id === 'perp-length') {
    const delta = first.center.clone().sub(second.center);
    return second.type === 'plane' ? Math.abs(delta.dot(second.axis)) : perpendicular(delta, second.axis).length();
  }
  if (id === 'polar-3d') return first.center.distanceTo(second.center);
  if (id === 'polar-2d') {
    const axis = basis[fallbackAxis(row.axis, 2)];
    return perpendicular(first.center.clone().sub(second.center), axis).length();
  }
  if (id === 'simple') {
    const q = second ? alignedPoint(second.center, frame, zero) : { x: 0, y: 0, z: 0 };
    const delta = xyz.map(key => p[key] - q[key]);
    if (row.mode === 'axis') return delta[fallbackAxis(row.axis, 0)];
    const lateral = delta.filter((_, i) => i !== fallbackAxis(row.axis, 2));
    if (row.mode === 'plane') return Math.hypot(...lateral);
    if (row.mode === 'angle') return Math.hypot(...lateral) > epsilon ? angle360(lateral[1], lateral[0]) : display('Polar angle is undefined for zero planar distance.');
    return Math.hypot(...delta);
  }
  if (id === 'caliper' || id === 'polar-caliper') {
    const axis = basis[fallbackAxis(row.axis, id === 'caliper' ? 0 : 2)];
    const offset = frame && zero ? vector(frame) : new Vector3();
    const project = id === 'caliper' ? point => point.dot(axis) : point => perpendicular(point.clone().sub(offset), axis).length();
    const extent = (feature, side) => {
      if (side === 'center' || !feature.measured.length) return project(feature.center);
      const values = feature.measured.map(point => project(vector(point)));
      return side === 'min' ? Math.min(...values) : Math.max(...values);
    };
    return Math.abs(extent(first, row.side1 ?? 'center') - extent(second, row.side2 ?? 'center'));
  }
  if (spec.position) {
    const axis = fallbackAxis(row.axis, 2);
    const fields = id === 'space-point' ? xyz : xyz.filter((_, i) => i !== axis);
    const nominal = row.alignment === first.reference ? first.nominal : null;
    const expected = fields.map(key => row[key] ?? nominal?.[key]);
    if (!expected.every(Number.isFinite)) return display('Enter the nominal ' + fields.join(' / ').toUpperCase() + ' coordinates.');
    const deltas = fields.map((key, i) => p[key] - expected[i] * millimetersPerInch);
    if (id === 'position') {
      if (first.range && Math.abs(first.axis.dot(basis[axis])) > epsilon) {
        return 2 * Math.max(...first.range.map(level => Math.hypot(...fields.map((key, i) =>
          deltas[i] + level * first.axis.dot(basis[axisNumber(key)])))));
      }
      return 2 * Math.hypot(...deltas);
    }
    const normal = first.axis;
    return normal ? new Vector3(...deltas).dot(new Vector3(...basis.map(item => item.dot(normal)))) : display('A measured point vector is required.');
  }
  if (id === 'roundness-angle') return sectorRoundness(first, row);
  if (id === 'flatness-ref') return sectionalFlatness(first, row, basis);
  if (['roundness', 'flatness', 'straightness', 'straightness-ref', 'cylindricity'].includes(id)) return formDeviation(id, first, row.referenceLength);
  if (['concentricity', 'coaxiality'].includes(id)) {
    const delta = first.center.clone().sub(datums[0].center);
    const radius = level => perpendicular(delta.clone().addScaledVector(first.axis, level), datums[0].axis).length();
    return 2 * Math.max(...(id === 'coaxiality' && first.range ? first.range : [0]).map(radius));
  }
  if (['perpendicularity', 'parallelism', 'angularity'].includes(id)) return orientationDeviation(first, datums[0], id, row.basicAngle);
  if (id.endsWith('radial') || id.endsWith('axial')) {
    const datum = axisFromDatums(...datums);
    return datum ? checkRunout(first, datum, id) : display('The selected datum features need a common axis.');
  }
  return display('More feature data is needed for this calculation.');
}

const measuredUnit = (entry, spec) => spec.resultInput ? entry.unit ?? 'in' :
  spec.id === 'simple' && entry.mode === 'angle' ? '°' : spec.unit ?? 'in';

export function evaluateCharacteristic(plan, part, entry, features = characteristicFeatures(plan, part)) {
  return evaluateWithReferences(plan, part, entry, features, [], new Map());
}

function evaluateWithReferences(plan, part, entry, features, visiting, resolved) {
  const spec = characteristicSpecs[entry.type];
  if (!spec) return display('Unknown characteristic.');
  if (spec.unavailable) return display(spec.unavailable);
  if (visiting.includes(entry.id)) return display('This characteristic has a circular result reference.');
  let unit = measuredUnit(entry, spec);
  let result;
  const aggregates = { minimum: Math.min, maximum: Math.max, average: (...values) => mean(values) };
  if (spec.results || spec.resultInput) {
    const operation = entry.operation ?? 'manual';
    if (spec.resultInput && operation === 'manual') {
      if (!Number.isFinite(entry.input)) return display('Enter the actual value.');
      result = entry.input;
    } else {
      const referenced = (entry.inputs ?? []).map(id => plan.characteristics?.find(check => check.id === id));
      const count = spec.results ? 2 : operation === 'absolute' ? 1 : 2;
      if (referenced.length < count || referenced.some(check => !check)) return display('Select ' + count + ' source result' + (count === 1 ? '.' : 's.'));
      const dependencies = [...visiting, entry.id];
      const metrics = referenced.map(check => {
        if (!resolved.has(check.id)) resolved.set(check.id, evaluateWithReferences(plan, part, check, features, dependencies, resolved));
        return resolved.get(check.id);
      });
      if (metrics.some(check => check.values.length !== 1)) return display('Source characteristics must each have one evaluated result.');
      if (metrics.some(check => check.unit !== metrics[0].unit)) return display('Source characteristics must use the same units.');
      unit = metrics[0].unit;
      const values = metrics.map(check => check.values[0].value);
      result = spec.results ? aggregates[entry.type](...values) :
        operation === 'absolute' ? Math.abs(values[0]) : operation === 'sum' ? values[0] + values[1] : values[0] - values[1];
    }
  } else {
    const frame = entry.alignment === 'base' ? workspaceFrame(plan, part) : cmmOrigin;
    if (entry.alignment === 'base' && !frame) return display('Set Base Alignment or choose CMM coordinates.');
    const zero = entry.alignment !== 'base' || plan.alignment.zero;
    if (spec.pattern) {
      result = pitch(entry, spec, features, frame, zero);
    } else {
      const includeTouches = spec.first?.length === 1 && spec.first[0] === 'point' || spec.id === 'two-distance';
      const first = features.get(entry.first), second = features.get(entry.second);
      if (!allowedCharacteristicFeature(first, spec.first, includeTouches)) return display('Select a compatible Feature 1.');
      if (Object.hasOwn(spec, 'second') && (!spec.secondOptional || entry.second) &&
          (!allowedCharacteristicFeature(second, spec.second, includeTouches) || first === second)) {
        return display('Select a different, compatible Feature 2.');
      }
      const datums = Array.from({ length: spec.datums ?? 0 }, (_, index) => features.get(entry['datum' + (index + 1)]));
      for (const [i, datum] of datums.entries()) {
        if ((!datum && i < (spec.requiredDatums ?? 0)) || (datum && !allowedCharacteristicFeature(datum, spec.datumTypes))) {
          return display('Select a compatible datum ' + (i + 1) + '.');
        }
      }
      result = evaluateGeometry(spec, entry, first, second, datums, frame, zero);
    }
    if (result?.issue) return result;
    const toDisplay = (value) => unit === 'in' ? value / millimetersPerInch : value;
    result = Array.isArray(result) ? result.map(row => ({ ...row, value: toDisplay(row.value) })) : toDisplay(result);
  }
  const values = (Array.isArray(result) ? result : [{ label: 'Actual', value: result }]).filter(row => Number.isFinite(row.value));
  if (!values.length) return display('Capture additional points in the selected range.');
  return { unit, values, issue: '', pass: toleranceResult(spec, entry, values) };
}

function toleranceResult(spec, row, values) {
  const nominal = spec.gdt ? 0 : row.nominal;
  if (!Number.isFinite(nominal) || !(Number.isFinite(row.upper) || Number.isFinite(row.lower) && !spec.gdt)) return null;
  return values.every(({ value }) => value <= nominal + (row.upper ?? Infinity) + 1e-9 &&
    value >= nominal + (spec.gdt ? 0 : row.lower ?? -Infinity) - 1e-9);
}

export function previewCharacteristic(result) {
  if (!result.values.length) return '—';
  const values = result.values.map(item => item.value);
  const first = formatMeasurement(Math.min(...values));
  const last = formatMeasurement(Math.max(...values));
  return (first === last ? first : first + ' to ' + last) + (result.unit === 'number' ? '' : ' ' + result.unit);
}
