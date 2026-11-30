import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';

export const shapes = {
  box: {
    label: 'Rectangular prism',
    fields: [
      ['width', 'Width'],
      ['height', 'Height'],
      ['depth', 'Depth'],
    ],
    size: { width: 102, height: 38, depth: 76 },
  },
  cylinder: {
    label: 'Cylinder',
    fields: [
      ['diameter', 'Diameter'],
      ['height', 'Height'],
    ],
    size: { diameter: 76, height: 44 },
  },
  cone: {
    label: 'Cone or frustum',
    fields: [
      ['diameter', 'Base diameter'],
      ['tip', 'Top diameter'],
      ['height', 'Height'],
    ],
    size: { diameter: 76, tip: 32, height: 52 },
  },
  hex: {
    label: 'Hexagonal prism',
    fields: [
      ['diameter', 'Corner diameter'],
      ['height', 'Height'],
    ],
    size: { diameter: 76, height: 38 },
    sides: 6,
  },
  triangle: {
    label: 'Triangular prism',
    fields: [
      ['diameter', 'Corner diameter'],
      ['height', 'Height'],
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

export function holeFits(body, hole) {
  if (
    !partFaces(body).includes(hole.face) ||
    ![hole.u, hole.v, hole.diameter, hole.depth].every(Number.isFinite) ||
    hole.diameter < 0.6 ||
    hole.depth < 0.5 ||
    hole.depth > 900
  )
    return false;
  const { maxU, maxV, round, radius } = partFace(body, hole.face, hole.u, hole.v);
  const r = hole.diameter / 2 + 0.05;
  if (hole.face === 'wall') {
    return Math.abs(hole.v) + r < maxV && r < radius && Math.abs(hole.u) <= radius * Math.PI;
  }
  if (round !== undefined) {
    const edge = round * (shapes[body.type].sides ? Math.cos(Math.PI / shapes[body.type].sides) : 1);
    return Math.hypot(hole.u, hole.v) + r < edge;
  }
  return Math.abs(hole.u) + r < maxU && Math.abs(hole.v) + r < maxV;
}

function primitive(body) {
  const { width, height, depth, diameter, tip } = body.size;
  return body.type === 'box'
    ? new THREE.BoxGeometry(width, height, depth)
    : new THREE.CylinderGeometry(
        body.type === 'cone' ? tip / 2 : diameter / 2,
        diameter / 2,
        height,
        shapes[body.type].sides ?? 64,
      );
}
const evaluator = new Evaluator();
evaluator.attributes = ['position', 'normal'];
evaluator.useGroups = false;

function solid(body) {
  let geometry = primitive(body);
  for (const hole of body.holes) {
    const surface = partFace(body, hole.face, hole.u, hole.v);
    const reach = hole.through ? 1000 : hole.depth;
    const protrusion = hole.face === 'wall' ? Math.max(2, hole.diameter / 2) : 2;
    const cutter = new Brush(
      new THREE.CylinderGeometry(hole.diameter / 2, hole.diameter / 2, reach + protrusion, 40),
    );
    cutter.quaternion.setFromUnitVectors(vector(0, 1, 0), surface.n);
    cutter.position.copy(surface.point).addScaledVector(surface.n, (protrusion - reach) / 2);
    cutter.updateMatrixWorld();
    const stock = new Brush(geometry);
    stock.updateMatrixWorld();
    geometry = evaluator.evaluate(stock, cutter, SUBTRACTION).geometry;
    stock.geometry.dispose();
    cutter.geometry.dispose();
  }
  return geometry;
}

export function buildPart(design) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x7297b2, roughness: 0.31, metalness: 0.23 });
  for (const [index, body] of design.bodies.entries()) {
    const mesh = new THREE.Mesh(solid(body), material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.body = index;
    const mate = body.mate;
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
  const ray = new THREE.Raycaster();
  const down = vector(0, -1, 0);
  const origin = new THREE.Vector3();
  return {
    design,
    group,
    x,
    y,
    width: dimensions.x,
    depth: dimensions.z,
    top: dimensions.y,
    heightAt(mx, my) {
      if (Math.abs(mx - x) > dimensions.x / 2 || Math.abs(my - y) > dimensions.z / 2) return null;
      ray.set(origin.set(mx - x, dimensions.y + 1, y - my), down);
      return ray.intersectObjects(group.children, false)[0]?.point.y ?? null;
    },
  };
}

export function validPart(input) {
  if (
    !input ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    !Array.isArray(input.bodies) ||
    !input.bodies.length ||
    input.bodies.length > 16
  )
    return false;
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
      body.holes.length <= 20 &&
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
