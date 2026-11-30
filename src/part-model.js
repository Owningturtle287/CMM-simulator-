import { probeSurface } from './probe-contact.js';
import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';

export const shapes = {
  box: {
    label: 'Rectangular prism',
    fields: [
      ['width', 'X width'],
      ['depth', 'Y depth'],
      ['height', 'Z height'],
    ],
    size: { width: 102, height: 38, depth: 76 },
  },
  cylinder: {
    label: 'Cylinder',
    fields: [
      ['diameter', 'XY diameter'],
      ['height', 'Z height'],
    ],
    size: { diameter: 76, height: 44 },
  },
  cone: {
    label: 'Cone or frustum',
    fields: [
      ['diameter', 'XY base diameter'],
      ['tip', 'XY top diameter'],
      ['height', 'Z height'],
    ],
    size: { diameter: 76, tip: 32, height: 52 },
  },
  hex: {
    label: 'Hexagonal prism',
    fields: [
      ['diameter', 'XY corner diameter'],
      ['height', 'Z height'],
    ],
    size: { diameter: 76, height: 38 },
    sides: 6,
  },
  triangle: {
    label: 'Triangular prism',
    fields: [
      ['diameter', 'XY corner diameter'],
      ['height', 'Z height'],
    ],
    size: { diameter: 88, height: 38 },
    sides: 3,
  },
};
export const newBody = (type = 'box', mate = null) => ({ type, size: { ...shapes[type].size }, holes: [], mate });
export const newPart = () => ({ name: 'Untitled part', bodies: [newBody()] });
const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const turn = 2 * Math.PI;

export function partFaces(body) {
  if (body.type === 'box') return ['top', 'bottom', 'front', 'right', 'back', 'left'];
  const sides = shapes[body.type].sides;
  const caps = body.type === 'cone' && body.size.tip === 0 ? ['bottom'] : ['top', 'bottom'];
  return [...caps, ...(sides ? Array.from({ length: sides }, (_, i) => 'side-' + (i + 1)) : ['wall'])];
}
export const faceName = (face) =>
  face.startsWith('side-')
    ? 'Side ' + face.slice(5)
    : face === 'wall'
      ? 'Curved wall'
      : face[0].toUpperCase() + face.slice(1);

function radiusAt(body, y) {
  const { diameter, height, tip } = body.size;
  return body.type === 'cone' ? (diameter + (tip - diameter) * (y / height + 0.5)) / 2 : diameter / 2;
}

export function partFace(body, face, u = 0, v = 0) {
  const { width, height, depth } = body.size;
  const sides = shapes[body.type].sides;
  let n, across, center, maxU, maxV, round;
  if (face === 'top' || face === 'bottom') {
    const sign = face === 'top' ? 1 : -1;
    n = vector(0, sign, 0);
    across = vector(1, 0, 0);
    center = vector(0, (sign * height) / 2, 0);
    maxU = width / 2;
    maxV = depth / 2;
    if (body.type !== 'box') round = radiusAt(body, center.y);
  } else if (face === 'wall') {
    const r = radiusAt(body, v);
    const angle = u / Math.max(r, 0.01);
    const slope = body.type === 'cone' ? (body.size.diameter - body.size.tip) / (2 * height) : 0;
    n = vector(Math.sin(angle), slope, Math.cos(angle)).normalize();
    across = vector(Math.cos(angle), 0, -Math.sin(angle));
    center = vector(r * Math.sin(angle), v, r * Math.cos(angle));
    return { n, u: across, v: n.clone().cross(across), point: center, radius: r, maxV: height / 2 };
  } else {
    const directions = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };
    const angle = sides ? ((Number(face.slice(5)) - 0.5) * turn) / sides : directions[face];
    n = vector(Math.sin(angle), 0, Math.cos(angle));
    across = vector(Math.cos(angle), 0, -Math.sin(angle));
    maxU = sides
      ? (body.size.diameter / 2) * Math.sin(Math.PI / sides)
      : (face === 'front' || face === 'back' ? width : depth) / 2;
    maxV = height / 2;
    center = n
      .clone()
      .multiplyScalar(
        sides
          ? (body.size.diameter / 2) * Math.cos(Math.PI / sides)
          : (face === 'front' || face === 'back' ? depth : width) / 2,
      );
  }
  const up = n.clone().cross(across);
  return {
    n,
    u: across,
    v: up,
    point: center.addScaledVector(across, u).addScaledVector(up, v),
    maxU,
    maxV,
    round,
  };
}

export function faceAt(body, point) {
  const height = body.size.height;
  if (body.type !== 'box' && !shapes[body.type].sides && Math.abs(point.y) < height / 2 - 0.025) {
    const radius = radiusAt(body, point.y);
    return Math.abs(Math.hypot(point.x, point.z) - radius) < Math.max(0.25, radius * 0.004)
      ? { face: 'wall', u: Math.atan2(point.x, point.z) * radius, v: point.y }
      : null;
  }
  for (const face of partFaces(body)) {
    if (face === 'wall') continue;
    const basis = partFace(body, face);
    const delta = point.clone().sub(basis.point);
    if (Math.abs(delta.dot(basis.n)) < 0.04) return { face, u: delta.dot(basis.u), v: delta.dot(basis.v) };
  }
  return null;
}

export const maxImportedTriangles = 200_000;
export const maxPatternCount = 24;
export const maxBodyBores = 48;

export function prismDatum(body) {
  if (body.type === 'box') return vector(-body.size.width / 2, -body.size.height / 2, -body.size.depth / 2);
  const sides = shapes[body.type].sides;
  if (!sides) return null;
  const r = body.size.diameter / 2;
  const corners = Array.from({ length: sides }, (_, i) =>
    vector(r * Math.sin((i * turn) / sides), -body.size.height / 2, r * Math.cos((i * turn) / sides)),
  );
  return corners.sort((a, b) => (Math.abs(a.z - b.z) < 1e-7 ? a.x - b.x : a.z - b.z))[0];
}

export function faceCoordinates(body, face, origin) {
  const corner = origin ? prismDatum(body) : null;
  const cap = face === 'top' || face === 'bottom';
  const sideY = face === 'left' || face === 'right';
  const sideX = face === 'front' || face === 'back';
  const xSign = face === 'right' || face === 'back' ? -1 : 1;
  const ySign = face === 'top' ? -1 : 1;
  const axes = [cap || sideX ? 'X' : sideY ? 'Y' : face === 'wall' ? 'XY arc' : 'XY along face', cap ? 'Y' : 'Z'];
  if (!corner || face === 'wall') return { u: 0, v: 0, xSign, ySign, axes };
  const basis = partFace(body, face);
  const offset = corner.sub(basis.point);
  return { u: offset.dot(basis.u), v: offset.dot(basis.v), xSign, ySign, axes };
}

export function patternSize(pattern) {
  return pattern.type === 'matrix' ? pattern.columns * pattern.rows : pattern.count;
}

function patternValid(pattern) {
  if (!pattern) return true;
  const { skip, type } = pattern;
  const count = patternSize(pattern);
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > maxPatternCount ||
    !Array.isArray(skip) ||
    skip.length >= count ||
    new Set(skip).size !== skip.length ||
    !skip.every((index) => Number.isInteger(index) && index >= 1 && index <= count)
  )
    return false;
  if (type === 'linear')
    return (
      Number.isFinite(pattern.stepU) &&
      Number.isFinite(pattern.stepV) &&
      Math.hypot(pattern.stepU, pattern.stepV) > 0.05
    );
  if (type === 'matrix')
    return (
      Number.isInteger(pattern.columns) &&
      pattern.columns >= 2 &&
      Number.isInteger(pattern.rows) &&
      pattern.rows >= 2 &&
      [pattern.stepU, pattern.stepV].every(Number.isFinite) &&
      Math.abs(pattern.stepU) > 0.05 &&
      Math.abs(pattern.stepV) > 0.05
    );
  return (
    type === 'polar' &&
    [pattern.radius, pattern.angle, pattern.sweep].every(Number.isFinite) &&
    pattern.radius > 0.05 &&
    Math.abs(pattern.sweep) > 0.001 &&
    Math.abs(pattern.sweep) <= 360
  );
}

export function borePositions(hole, showSkipped = false) {
  const pattern = hole.pattern;
  if (!pattern) return [{ ...hole, index: 1, skipped: false }];
  if (!patternValid(pattern)) return [];
  const count = patternSize(pattern);
  const { skip } = pattern;
  return Array.from({ length: count }, (_, i) => {
    let du, dv;
    if (pattern.type === 'linear') {
      du = i * pattern.stepU;
      dv = i * pattern.stepV;
    } else if (pattern.type === 'matrix') {
      du = (i % pattern.columns) * pattern.stepU;
      dv = Math.floor(i / pattern.columns) * pattern.stepV;
    } else {
      const divisions = Math.abs(pattern.sweep) === 360 ? count : count - 1;
      const theta = ((pattern.angle + (i * pattern.sweep) / divisions) * Math.PI) / 180;
      du = pattern.radius * Math.cos(theta);
      dv = pattern.radius * Math.sin(theta);
    }
    return { ...hole, index: i + 1, u: hole.u + du, v: hole.v + dv, skipped: skip.includes(i + 1) };
  }).filter((bore) => showSkipped || !bore.skipped);
}

function boreDepthLimit(body, surface) {
  const point = surface.point;
  const direction = surface.n.clone().negate();
  let limit = Infinity;
  for (const face of partFaces(body)) {
    if (face === 'wall') continue;
    const plane = partFace(body, face);
    const component = plane.n.dot(direction);
    if (component > 1e-9) limit = Math.min(limit, plane.point.sub(point).dot(plane.n) / component);
  }
  if (partFaces(body).includes('wall')) {
    const radius = radiusAt(body, point.y);
    const slope = body.type === 'cone' ? (body.size.tip - body.size.diameter) / (2 * body.size.height) : 0;
    const dr = direction.y * slope;
    const a = direction.x ** 2 + direction.z ** 2 - dr ** 2;
    const b = 2 * (direction.x * point.x + direction.z * point.z - radius * dr);
    const c = point.x ** 2 + point.z ** 2 - radius ** 2;
    const roots =
      Math.abs(a) < 1e-9
        ? [-c / b]
        : [(-b - Math.sqrt(b * b - 4 * a * c)) / (2 * a), (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)];
    for (const t of roots) if (t > 0.025) limit = Math.min(limit, t);
  }
  return limit;
}

function singleBoreFits(body, bore) {
  const surface = partFace(body, bore.face, bore.u, bore.v);
  const { maxU, maxV, round, radius } = surface;
  const r = (bore.counterbore?.diameter ?? bore.diameter) / 2 + 0.05;
  const availableDepth = boreDepthLimit(body, surface);
  if (
    (!bore.through && bore.depth >= availableDepth - 0.05) ||
    (bore.counterbore && bore.counterbore.depth >= availableDepth - 0.05)
  )
    return false;
  if (bore.face === 'wall')
    return Math.abs(bore.v) + r < maxV && r < radius && Math.abs(bore.u) <= radius * Math.PI;
  if (round !== undefined) {
    const edge = round * (shapes[body.type].sides ? Math.cos(Math.PI / shapes[body.type].sides) : 1);
    return Math.hypot(bore.u, bore.v) + r < edge;
  }
  return Math.abs(bore.u) + r < maxU && Math.abs(bore.v) + r < maxV;
}

export function holeFits(body, hole) {
  if (
    !partFaces(body).includes(hole.face) ||
    ![hole.u, hole.v, hole.diameter, hole.depth].every(Number.isFinite) ||
    hole.diameter < 0.6 ||
    hole.depth < 0.5 ||
    hole.depth > 900 ||
    !patternValid(hole.pattern)
  )
    return false;
  const cb = hole.counterbore;
  if (
    cb &&
    (!Number.isFinite(cb.diameter) ||
      !Number.isFinite(cb.depth) ||
      cb.diameter <= hole.diameter ||
      cb.depth < 0.5 ||
      (!hole.through && cb.depth >= hole.depth))
  )
    return false;
  const bores = borePositions(hole);
  const diameter = cb?.diameter ?? hole.diameter;
  return bores.every(
    (bore, i) =>
      singleBoreFits(body, bore) &&
      bores
        .slice(0, i)
        .every((previous) => Math.hypot(bore.u - previous.u, bore.v - previous.v) > diameter + 0.05),
  );
}

function primitive(body) {
  const { width, height, depth, diameter, tip } = body.size;
  return body.type === 'box'
    ? new THREE.BoxGeometry(width, height, depth)
    : new THREE.CylinderGeometry(
        body.type === 'cone' ? tip / 2 : diameter / 2,
        diameter / 2,
        height,
        shapes[body.type].sides ?? 128,
      );
}
const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal'];
evaluator.useGroups = false;

function solid(body) {
  let geometry = primitive(body);
  for (const bore of body.holes.flatMap((hole) => borePositions(hole))) {
    const surface = partFace(body, bore.face, bore.u, bore.v);
    const cuts = [{ diameter: bore.diameter, depth: bore.through ? 1300 : bore.depth }];
    if (bore.counterbore) cuts.push(bore.counterbore);
    for (const { diameter, depth } of cuts) {
      const protrusion = bore.face === 'wall' ? Math.max(2, diameter / 2) : 2;
      const cutter = new Brush(new THREE.CylinderGeometry(diameter / 2, diameter / 2, depth + protrusion, 128));
      cutter.quaternion.setFromUnitVectors(vector(0, 1, 0), surface.n);
      cutter.position.copy(surface.point).addScaledVector(surface.n, (protrusion - depth) / 2);
      cutter.updateMatrixWorld();
      const stock = new Brush(geometry);
      stock.updateMatrixWorld();
      geometry = evaluator.evaluate(stock, cutter, SUBTRACTION).geometry;
      stock.geometry.dispose();
      cutter.geometry.dispose();
    }
  }
  if (body.holes.length) geometry.userData.renderTriangles = true;
  return geometry;
}

function importedGeometry({ positions }) {
  const binary = atob(positions);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const points = new Float32Array(bytes.buffer);
  if (!points.every(Number.isFinite)) throw new Error('Invalid mesh vertices.');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  geometry.userData.renderTriangles = true;
  return geometry;
}

export function buildPart(design) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x7297b2, roughness: 0.31, metalness: 0.23 });
  if (design.mesh) {
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(importedGeometry(design.mesh), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [index, body] of (design.bodies ?? []).entries()) {
    const mesh = new THREE.Mesh(solid(body), material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.body = index;
    const mate = body.mate;
    if (!mate) {
      const datum = prismDatum(body);
      if (datum) mesh.position.copy(datum).negate();
    }
    if (mate) {
      const base = group.children[mate.parent];
      const target = partFace(design.bodies[mate.parent], mate.face, mate.u, mate.v);
      const source = partFace(body, mate.source);
      const n = target.n.clone().applyQuaternion(base.quaternion);
      const x = target.u.clone().applyQuaternion(base.quaternion);
      const y = target.v.clone().applyQuaternion(base.quaternion);
      const destination = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(x, y.negate(), n.clone().negate()),
      );
      const origin = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(source.u, source.v, source.n),
      );
      const twist = new THREE.Quaternion().setFromAxisAngle(n, (mate.twist * Math.PI) / 180);
      mesh.quaternion.copy(twist).multiply(destination).multiply(origin.invert());
      mesh.position
        .copy(target.point)
        .applyQuaternion(base.quaternion)
        .add(base.position)
        .sub(source.point.clone().applyQuaternion(mesh.quaternion));
    }
    group.add(mesh);
  }
  group.updateMatrixWorld(true);
  return group;
}

export function mateLocationFits(body, face, u, v) {
  if (!partFaces(body).includes(face) || !Number.isFinite(u) || !Number.isFinite(v)) return false;
  const { maxU, maxV, round, radius } = partFace(body, face, u, v);
  if (face === 'wall') return radius > 0 && Math.abs(u) <= Math.PI * radius && Math.abs(v) <= maxV;
  if (round !== undefined) {
    const sides = shapes[body.type].sides;
    return Math.hypot(u, v) <= (sides ? round * Math.cos(Math.PI / sides) : round);
  }
  return Math.abs(u) <= maxU && Math.abs(v) <= maxV;
}

export function attachPart(design, source, mate) {
  const target = design.bodies[mate.parent];
  if (
    !target ||
    !validPart(source) ||
    source.mesh ||
    !partFaces(source.bodies[0]).includes(mate.source) ||
    !Number.isFinite(mate.twist) ||
    !mateLocationFits(target, mate.face, mate.u, mate.v) ||
    design.bodies.length + source.bodies.length > 16
  )
    return null;
  const copy = structuredClone(source.bodies);
  copy[0].mate = { ...mate };
  for (const body of copy.slice(1)) body.mate.parent += design.bodies.length;
  return { ...design, bodies: [...design.bodies, ...copy] };
}

export function disposePart(group) {
  if (!group) return;
  for (const mesh of group.children) mesh.geometry.dispose();
  group.children[0]?.material.dispose();
}

export function placePart(design, x, y) {
  const group = buildPart(design);
  const bounds = new THREE.Box3().setFromObject(group);
  const center = bounds.getCenter(new THREE.Vector3());
  const dimensions = bounds.getSize(new THREE.Vector3());
  group.position.set(-center.x, -bounds.min.y, -center.z);
  group.updateMatrixWorld(true);
  const surface = probeSurface(group, x, y, new THREE.Box3().setFromObject(group));
  return {
    design, group, x, y, width: dimensions.x, depth: dimensions.z, top: dimensions.y,
    ...surface,
  };
}

export function validPart(input) {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) return false;
  if (input.mesh) {
    const { positions, triangles } = input.mesh;
    return Number.isInteger(triangles) && triangles > 0 && triangles <= maxImportedTriangles &&
      typeof positions === 'string' && positions.length === triangles * 48;
  }
  if (!Array.isArray(input.bodies) || !input.bodies.length || input.bodies.length > 16) return false;
  return input.bodies.every(
    (body, index) =>
      Object.hasOwn(shapes, body.type) &&
      shapes[body.type].fields.every(
        ([key]) =>
          Number.isFinite(body.size?.[key]) &&
          body.size[key] >= (key === 'tip' ? 0 : 1.25) &&
          body.size[key] <= 610,
      ) &&
      (body.type !== 'cone' || body.size.tip <= body.size.diameter) &&
      Array.isArray(body.holes) &&
      body.holes.reduce((count, hole) => count + borePositions(hole).length, 0) <= maxBodyBores &&
      body.holes.every((hole) => holeFits(body, hole)) &&
      (!index
        ? !body.mate
        : body.mate &&
          Number.isInteger(body.mate.parent) &&
          body.mate.parent >= 0 &&
          body.mate.parent < index &&
          partFaces(input.bodies[body.mate.parent]).includes(body.mate.face) &&
          partFaces(body).includes(body.mate.source) &&
          [body.mate.u, body.mate.v, body.mate.twist].every(Number.isFinite)),
  );
}
