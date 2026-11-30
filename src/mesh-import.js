import { Vector3 } from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { millimetersPerInch } from './calibration.js';

import { maxImportedTriangles } from './part-model.js';
export const maxMeshFileSize = 32 * 1024 * 1024;

function encodePositions(positions) {
  const bytes = new Uint8Array(positions.buffer);
  const chunk = 24_576;
  let encoded = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(i, i + chunk)));
  }
  return encoded;
}

// STL, OBJ and PLY coordinates are unitless. Bake the chosen scale and axis into the mesh once.
export function importPartMesh(filename, data, { units, up }) {
  const extension = filename.split('.').at(-1).toLowerCase();
  const sources = [];
  if (extension === 'stl') sources.push({ geometry: new STLLoader().parse(data) });
  else if (extension === 'ply') {
    const geometry = new PLYLoader().parse(data);
    if (!geometry.getIndex()) throw new Error('The PLY file needs faces. Point clouds cannot be probed.');
    sources.push({ geometry });
  } else if (extension === 'obj') {
    const object = new OBJLoader().parse(new TextDecoder().decode(data));
    object.updateMatrixWorld(true);
    object.traverse((child) => { if (child.isMesh) sources.push(child); });
  } else throw new Error('Choose an STL, OBJ, or PLY file.');

  const vertices = sources.reduce((total, { geometry }) => {
    const count = geometry.getIndex()?.count ?? geometry.getAttribute('position')?.count ?? 0;
    if (count % 3 !== 0) throw new Error('The file does not contain a triangle mesh.');
    return total + count;
  }, 0);
  if (vertices === 0 || vertices / 3 > maxImportedTriangles) {
    throw new Error(`Choose a mesh with 1 to ${maxImportedTriangles.toLocaleString()} triangles.`);
  }
  const positions = new Float32Array(vertices * 3);
  const point = new Vector3();
  const scale = { in: millimetersPerInch, mm: 1, cm: 10, m: 1000 }[units];
  if (!Number.isFinite(scale) || !['y', 'z'].includes(up)) throw new Error('Choose the mesh units and up axis.');
  let cursor = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { geometry, matrixWorld } of sources) {
    const index = geometry.getIndex();
    const position = geometry.getAttribute('position');
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i);
      if (matrixWorld) point.applyMatrix4(matrixWorld);
      if (up === 'z') point.set(point.x, point.z, -point.y);
      point.multiplyScalar(scale);
      const coordinates = [point.x, point.y, point.z];
      for (let axis = 0; axis < 3; axis++) {
        const value = coordinates[axis];
        if (!Number.isFinite(value) || Math.abs(value) > 1e7) throw new Error('The mesh has invalid vertex coordinates.');
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
        positions[cursor++] = value;
      }
    }
  }
  if (max.every((value, axis) => value === min[axis])) throw new Error('The mesh has no measurable extent.');
  return { name: filename.replace(/\.[^.]+$/, '').trim().slice(0, 64) || 'Imported part',
    mesh: { triangles: vertices / 3, positions: encodePositions(positions) } };
}
