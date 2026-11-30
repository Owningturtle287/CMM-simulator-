import { Vector3 } from 'three';

export const datumTypes = {
  point: { label: 'Point', minimum: 1 },
  plane: { label: 'Plane', minimum: 3 },
  line: { label: '3D line', minimum: 2 },
  circle: { label: 'Circle', minimum: 3 },
  cylinder: { label: 'Cylinder', minimum: 6 },
  cone: { label: 'Cone', minimum: 6 },
};

export const vector = ({ x, y, z }) => new Vector3(x, y, z);
export const coordinates = ({ x, y, z }) => ({ x, y, z });

export function solveLinearSystem(rows, rhs) {
  const matrix = rows.map((row, i) => [...row, rhs[i]]);
  const size = rhs.length;
  for (let i = 0; i < size; i++) {
    let pivot = i;
    for (let j = i + 1; j < size; j++) if (Math.abs(matrix[j][i]) > Math.abs(matrix[pivot][i])) pivot = j;
    if (Math.abs(matrix[pivot][i]) < 1e-10) return null;
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    const scale = matrix[i][i];
    matrix[i] = matrix[i].map((value) => value / scale);
    for (let j = 0; j < size; j++) {
      if (j === i) continue;
      const factor = matrix[j][i];
      matrix[j] = matrix[j].map((value, k) => value - factor * matrix[i][k]);
    }
  }
  return matrix.map((row) => row[size]);
}

export function solve3(rows, rhs) {
  const fitted = solveLinearSystem(rows, rhs);
  return fitted ? new Vector3(...fitted) : null;
}

// Jacobi rotations diagonalize the 3×3 scatter matrix. The least-spread
// direction is the plane normal; the greatest-spread direction is the line.
export function directions(offsets) {
  const m = Array.from({ length: 3 }, () => [0, 0, 0]);
  const basis = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  for (const point of offsets) {
    const values = point.toArray();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += values[i] * values[j];
  }
  for (let turn = 0; turn < 24; turn++) {
    const [i, j] = [[0, 1], [0, 2], [1, 2]].sort(([a,b], [c,d]) => Math.abs(m[c][d]) - Math.abs(m[a][b]))[0];
    if (Math.abs(m[i][j]) < 1e-10) break;
    const angle = Math.atan2(2 * m[i][j], m[j][j] - m[i][i]) / 2;
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const row of m) [row[i], row[j]] = [c * row[i] - s * row[j], s * row[i] + c * row[j]];
    const ri = [...m[i]], rj = [...m[j]], bi = basis[i].clone(), bj = basis[j].clone();
    m[i] = ri.map((value, k) => c * value - s * rj[k]);
    m[j] = rj.map((value, k) => s * ri[k] + c * value);
    basis[i].copy(bi).multiplyScalar(c).addScaledVector(bj, -s);
    basis[j].copy(bi).multiplyScalar(s).addScaledVector(bj, c);
  }
  return basis.map((axis, i) => ({ axis, variance: m[i][i] })).sort((a, b) => a.variance - b.variance);
}

export function circleFit(offsets, axis) {
  const u = offsets.reduce((best, point) => {
    const projected = point.clone().addScaledVector(axis, -point.dot(axis));
    return projected.lengthSq() > best.lengthSq() ? projected : best;
  }, new Vector3()).normalize();
  if (!u.lengthSq()) return null;
  const v = axis.clone().cross(u);
  const rows = [[0,0,0], [0,0,0], [0,0,0]], rhs = [0,0,0];
  for (const point of offsets) {
    const x = point.dot(u), y = point.dot(v);
    const values = [2*x, 2*y, 1], squared = x*x + y*y;
    for (let i = 0; i < 3; i++) {
      rhs[i] += values[i] * squared;
      for (let j = 0; j < 3; j++) rows[i][j] += values[i] * values[j];
    }
  }
  const fit = solve3(rows, rhs);
  if (!fit || fit.z + fit.x ** 2 + fit.y ** 2 <= 0) return null;
  return { offset: u.multiplyScalar(fit.x).addScaledVector(v, fit.y), radius: Math.sqrt(fit.z + fit.x ** 2 + fit.y ** 2) };
}

export function fitDatum(type, samples) {
  const definition = datumTypes[type];
  if (!definition || type === 'cone' || samples.length < definition.minimum || (type === 'point' && samples.length !== 1)) return null;
  const points = samples.map(vector);
  const center = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
  if (type === 'point') return { type, origin: coordinates(center) };
  const offsets = points.map((point) => point.clone().sub(center));
  const [low, mid, high] = directions(offsets);
  if (high.variance < 1e-5 || (type !== 'line' && mid.variance < 1e-5)) return null;
  let axis = type === 'line' ? high.axis : low.axis;
  if (type === 'line' && axis.dot(points.at(-1).clone().sub(points[0])) < 0) axis.negate();
  if (type === 'plane') {
    const normal = samples.reduce((sum, point) => point.normal ? sum.add(vector(point.normal)) : sum, new Vector3());
    if (axis.dot(normal) < 0) axis.negate();
  }
  if (type === 'cylinder') {
    if (!samples.every((point) => point.normal) || low.variance < 1e-5) return null;
    // Radial contact normals determine the cylinder axis. Use two separated levels.
    const [least, radial] = directions(samples.map((point) => vector(point.normal).normalize()));
    if (radial.variance < .1 || least.variance > radial.variance * .15) return null;
    axis = least.axis;
    const heights = offsets.map((point) => point.dot(axis));
    if (Math.max(...heights) - Math.min(...heights) < .1) return null;
  }
  if (type === 'circle' || type === 'cylinder') {
    const fit = circleFit(offsets, axis);
    if (!fit) return null;
    return { type, origin: coordinates(center.add(fit.offset)), axis: coordinates(axis), radius: fit.radius };
  }
  return { type, origin: coordinates(center), axis: coordinates(axis) };
}

export function sameFixture(fixture, part) {
  return Boolean(part && fixture && fixture.name === part.design.name && fixture.x === part.x && fixture.y === part.y);
}

export function savedDatums(data) {
  if (!Array.isArray(data)) return [];
  const validVector = (value) => value && [value.x, value.y, value.z].every(Number.isFinite);
  return data.filter((datum) => datum && /^datum:[a-z0-9-]+$/.test(datum.id) &&
    Object.hasOwn(datumTypes, datum.type) && typeof datum.name === 'string' && datum.name.trim() &&
    validVector(datum.origin) && (datum.type === 'point' || (validVector(datum.axis) && Math.abs(vector(datum.axis).lengthSq() - 1) < 1e-4)) &&
    (!['circle', 'cylinder', 'cone'].includes(datum.type) || datum.radius > 0 && Number.isFinite(datum.radius)) &&
    Number.isFinite(datum.fixture?.x) && Number.isFinite(datum.fixture?.y) && typeof datum.fixture?.name === 'string');
}

const stockCache = new WeakMap();
export function stockTargets(part) {
  if (!part) return [];
  if (stockCache.has(part)) return stockCache.get(part);
  const candidates = [];
  const band = Math.max(.1, Math.min(part.width, part.depth) * .035);
  for (let row = -6; row <= 6; row++) for (let column = -6; column <= 6; column++) {
    const x = part.x + column * part.width / 13, y = part.y + row * part.depth / 13;
    const z = part.heightAt(x, y);
    if (z != null && part.top - z <= band) candidates.push({ x, y, z });
  }
  const nearest = (x, y, taken) => {
    let best, distance = Infinity;
    for (const point of candidates) {
      const d = (point.x - x) ** 2 + (point.y - y) ** 2;
      if (!taken.includes(point) && d < distance) { best = point; distance = d; }
    }
    return best;
  };
  const point = nearest(part.x, part.y, []);
  const plane = [];
  for (const [dx, dy] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
    const pick = nearest(part.x + dx * part.width * .23, part.y + dy * part.depth * .23, [point, ...plane]);
    if (pick) plane.push(pick);
  }
  const targets = { point, plane };
  stockCache.set(part, targets);
  return targets;
}
