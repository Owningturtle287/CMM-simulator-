export const alignmentAxes = { spatial: ['+Z', '-Z'], planar: ['+X', '+Y', '-X', '-Y'] };

export const alignmentFields = {
  spatial: { label: 'Spatial Rotation', options: ['plane'] },
  planar: { label: 'Planar Rotation', options: ['fixture-x', 'fixture-y'] },
  x: { label: 'X Origin', options: ['point'] },
  y: { label: 'Y Origin', options: ['point'] },
  z: { label: 'Z Origin', options: ['point', 'plane'] },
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
    if (spec.options.includes(data?.[field])) alignment[field] = data[field];
  }
  for (const [field, options] of Object.entries(alignmentAxes)) {
    if (options.includes(data?.[field + 'Axis'])) alignment[field + 'Axis'] = data[field + 'Axis'];
  }
  for (const key of ['automatic', 'manual', 'zero', 'preset']) {
    if (typeof data?.[key] === 'boolean') alignment[key] = data[key];
  }
  if (typeof data?.name === 'string') alignment.name = data.name.trim().slice(0, 64);
  if (typeof data?.comment === 'string') alignment.comment = data.comment.trim().slice(0, 640);
  const measured = data?.measured;
  if (measured && [measured.x, measured.y, measured.z, measured.heading].every(Number.isFinite)) {
    alignment.measured = { x: measured.x, y: measured.y, z: measured.z, heading: measured.heading, vertical: measured.vertical === -1 ? -1 : 1 };
  }
  return alignment;
}

export function availableAlignmentReferences(field, features) {
  return alignmentFields[field].options.filter(ref => ref.startsWith('fixture-') ? features.plane : features[ref]);
}

export function alignmentFrame(alignment, features, part) {
  if (!part) return null;
  if (alignment.manual || !alignment.automatic) return alignment.measured;
  if (alignment.preset) return { x: part.x, y: part.y, z: 0, heading: 0, vertical: 1 };
  if (!alignment.spatialAxis || !alignment.planarAxis ||
      Object.keys(alignmentFields).some(field => !availableAlignmentReferences(field, features).includes(alignment[field]))) return null;
  const vertical = alignment.spatialAxis === '+Z' ? 1 : -1;
  const angle = { '+X': 0, '+Y': Math.PI / 2, '-X': Math.PI, '-Y': -Math.PI / 2 };
  const direction = alignment.planar === 'fixture-x' ? 0 : Math.PI / 2;
  return { x: part.x, y: part.y, z: part.top, vertical,
    heading: direction - vertical * angle[alignment.planarAxis] };
}

export function manualAlignmentFromPoints(points, part) {
  const touches = points.filter(point => point.kind === 'Measurement'
    && Math.abs(point.x - part.x) <= part.width / 2
    && Math.abs(point.y - part.y) <= part.depth / 2
    && Math.abs(point.z - part.top) <= .05
    && (!part.heightAt || Math.abs((part.heightAt(point.x, point.y) ?? Infinity) - point.z) <= .05));
  const origin = touches[0];
  if (!origin) return null;
  const alongX = touches.find(point => Math.hypot(point.x - origin.x, point.y - origin.y) >= 1);
  if (!alongX) return null;
  return { x: origin.x, y: origin.y, z: origin.z, heading: Math.atan2(alongX.y - origin.y, alongX.x - origin.x), vertical: 1 };
}

export function alignedPoint(point, frame, zero) {
  const dx = point.x - (zero ? frame.x : 0), dy = point.y - (zero ? frame.y : 0);
  const cos = Math.cos(frame.heading), sin = Math.sin(frame.heading);
  return { x: dx * cos + dy * sin, y: frame.vertical * (-dx * sin + dy * cos),
    z: frame.vertical * (point.z - (zero ? frame.z : 0)) };
}
