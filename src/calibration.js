export const millimetersPerInch = 25.4;
export const formatMeasurement = value => Number.isFinite(value) ? (Math.abs(value) < .0000005 ? 0 : value).toFixed(6) : '—';
export const formatInches = millimeters => formatMeasurement(millimeters / millimetersPerInch);
export const pressureLimits = [100, 200, 300, 400];

const radiusInches = .590600;
const radius = radiusInches * millimetersPerInch;
const stem = 70;
const pivot = Object.freeze({ x: 170, y: 1085, z: 214 - stem * Math.SQRT1_2 });
export const sphereOrientations = [45, 135, 225, 315].map((rotate, index) => {
  const angle = rotate * Math.PI / 180;
  const axis = { x: Math.sin(angle) * Math.SQRT1_2, y: Math.cos(angle) * Math.SQRT1_2, z: Math.SQRT1_2 };
  return { number: index + 1, tilt: 135, rotate, axis, pivot, stem, radiusInches, radius, diameter: radius * 2,
    baseRadius: 44, x: pivot.x + stem * axis.x, y: pivot.y + stem * axis.y, z: 214 };
});
export const referenceSphere = sphereOrientations[0];

const directions = [
  { no: 1, name: '1_-Z', direction: 'Down' },
  { no: 2, name: '2_+Y', direction: 'Back' },
  { no: 3, name: '3_+X', direction: 'Right' },
  { no: 4, name: '4_-Y', direction: 'Front' },
  { no: 5, name: '5_-X', direction: 'Left' },
];

export function systemStyli(system) {
  if (!system) return [];
  const styli = system.styli ?? [1];
  return directions.filter(tip => styli.includes(tip.no));
}

export const qualificationModes = {
  tensor: { label: 'Tensor' },
  dynamic: { label: 'Dyn. tensor', dynamic: true },
  six: { label: 'Six Points · layered geometry' },
  manual: { label: 'Manual', manual: true },
  'dynamic-repeat': { label: 'Dyn. Tensor Re-qualification', repeat: true, dynamic: true },
  'tensor-repeat': { label: 'Tensor Re-qualification', repeat: true },
  'geometry-repeat': { label: 'Geometry Re-qualification', repeat: true },
  'manual-repeat': { label: 'Manual Re-qualification', repeat: true, manual: true },
};

const ringSampleCount = 8;
const crown = [0, 0, 1];

export function qualificationDirections(coverage) {
  const polarLimit = coverage * Math.PI / 360;
  const rings = Math.ceil(coverage / 60);
  const directions = [crown];
  for (let ring = 1; ring <= rings; ring++) {
    const polar = polarLimit * ring / rings;
    for (let sample = 0; sample < ringSampleCount; sample++) {
      const azimuth = sample * 2 * Math.PI / ringSampleCount;
      directions.push([Math.cos(azimuth) * Math.sin(polar), Math.sin(azimuth) * Math.sin(polar), Math.cos(polar)]);
    }
  }
  return directions;
}

export function qualificationSteps(sphere, stylus, tipOffset, options, capture, scanComplete) {
  const { x, y, z, radius } = sphere;
  const ruby = stylus.diameter / 2;
  const contactRadius = radius + ruby;
  const centerZ = z - ruby - tipOffset;
  const safeZ = z + 75 - tipOffset;
  const { directions, dynamics, scans } = options;
  const point = ([dx, dy, dz], distance) =>
    ({ x: x + dx * distance, y: y + dy * distance, z: centerZ + dz * distance });
  const steps = [];
  function raise() {
    steps.push({ goal: { z: safeZ }, label: 'Moving to sphere clearance', rate: 140 });
  }
  for (const [index, direction] of directions.entries()) {
    const approach = point(direction, contactRadius + 6);
    const layer = Math.ceil(index / ringSampleCount);
    const number = ((index - 1) % ringSampleCount) + 1;
    steps.push(
      { goal: approach, label: 'Approaching the reference sphere', rate: 115 },
      { goal: point(direction, contactRadius), label: index === 0 ? 'Probing reference sphere · Crown'
        : `Probing reference sphere · Layer ${layer}, point ${number}/${ringSampleCount}`,
        rate: 8 * dynamics / 100, dwell: .13, contact: true, action: capture },
      { goal: approach, label: 'Retracting from the reference sphere', rate: 55 },
    );
  }
  raise();
  for (const scan of scans) {
    const approach = point(scan.u, contactRadius + 6);
    steps.push(
      { goal: { x: approach.x, y: approach.y }, label: 'Positioning over the scanning path' },
      { goal: approach, label: 'Approaching the scanning path', rate: 115 },
      { goal: point(scan.u, contactRadius), label: 'Contacting the scan start', rate: 8 * dynamics / 100, contact: true },
      { label: `Dynamic Tensor · ${scan.label}`, rate: scan.rate, action: scanComplete,
        circle: { x, y, z: centerZ, radius: contactRadius, angle: scan.angle, distance: 0, u: scan.u, v: scan.v } },
      { goal: point(scan.end, contactRadius + 6), label: 'Retracting from the scan', rate: 55 },
    );
    raise();
  }
  return steps;
}

export const tensorScans = [5, 10].flatMap((rate, index) => {
  const pass = index ? 'Fast' : 'Slow';
  const start = [1, 0, 0];
  return [
    { label: `${pass} equator scan`, angle: 2 * Math.PI, rate, u: start, v: [0, 1, 0], end: start },
    { label: `${pass} 180° lateral scan`, angle: Math.PI, rate, u: start, v: [0, 0, 1], end: [-1, 0, 0] },
  ];
});

export function sampledContact(position, sphere, stylusRadius, tipOffset, index, sequence) {
  if (!index) return { ...position };
  const targetSigma = (4 + (sequence * 37 % 23) / 10) * 1e-6 * millimetersPerInch;
  const phase = index * Math.PI / 2 + sequence * 2.4 + Math.floor((index - 1) / ringSampleCount) * 1.3;
  const error = targetSigma * Math.SQRT2 * Math.sin(phase);
  const dx = position.x - sphere.x;
  const dy = position.y - sphere.y;
  const dz = position.z + tipOffset + stylusRadius - sphere.z;
  const length = Math.hypot(dx, dy, dz);
  const fraction = error / length;
  return { x: position.x + dx * fraction, y: position.y + dy * fraction, z: position.z + dz * fraction };
}

// Fit the sampled datum positions in centered coordinates to keep the solution well conditioned.
export function fitSphere(contacts) {
  if (contacts.length < 4) return null;
  const axes = ['x', 'y', 'z'];
  const mean = axes.map(axis => contacts.reduce((sum, point) => sum + point[axis], 0) / contacts.length);
  const rows = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
  for (const contact of contacts) {
    const d = axes.map((axis, i) => contact[axis] - mean[i]);
    const halfSquare = d.reduce((sum, value) => sum + value * value, 0) / 2;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) rows[i][j] += d[i] * d[j];
      rows[i][3] += d[i] * halfSquare;
    }
  }
  for (let col = 0; col < 3; col++) {
    let best = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[best][col])) best = row;
    }
    [rows[col], rows[best]] = [rows[best], rows[col]];
    const divisor = rows[col][col];
    if (Math.abs(divisor) < 1e-8) return null;
    rows[col] = rows[col].map(value => value / divisor);
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const factor = rows[row][col];
      rows[row] = rows[row].map((value, i) => value - factor * rows[col][i]);
    }
  }
  const [x, y, z] = mean.map((value, i) => value + rows[i][3]);
  const distances = contacts.map(point => Math.hypot(point.x - x, point.y - y, point.z - z));
  const radius = distances.reduce((sum, value) => sum + value, 0) / distances.length;
  const sigma = Math.sqrt(distances.reduce((sum, value) => sum + (value - radius) ** 2, 0) / (distances.length - 1));
  return { x, y, z, radius, sigma };
}
