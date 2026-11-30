import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { importPartMesh } from '../src/mesh-import.js';
import { placePart, validPart } from '../src/part-model.js';
import { Machine } from '../src/machine.js';
import { savedPlan } from '../src/inspection.js';

const stl = `solid fixture
facet normal 0 0 1
outer loop
vertex 0 0 1
vertex 2 0 1
vertex 0 2 1
endloop
endfacet
facet normal 0 -1 0
outer loop
vertex 0 0 0
vertex 2 0 0
vertex 0 0 1
endloop
endfacet
endsolid fixture`;
const ply = `ply
format ascii 1.0
element vertex 4
property float x
property float y
property float z
element face 2
property list uchar int vertex_indices
end_header
0 0 1
2 0 1
0 2 1
0 0 0
3 0 1 2
3 3 1 0
`;
const obj = 'v 0 0 1\nv 2 0 1\nv 0 2 1\nv 0 0 0\nf 1 2 3\nf 4 1 2\n';
const buffer = (source) => new TextEncoder().encode(source).buffer;

test('STL, OBJ, and PLY meshes keep their chosen dimensions and produce tangent surface points', () => {
  for (const [extension, source] of Object.entries({ stl, obj, ply })) {
    const design = importPartMesh('Test fixture.' + extension, buffer(source), { units: 'in', up: 'z' });
    assert.equal(validPart(JSON.parse(JSON.stringify(design))), true);
    const part = placePart(design, 450, 655);
    assert.ok(Math.abs(part.width - 50.8) < .00001);
    assert.ok(Math.abs(part.top - 25.4) < .00001);
    const machine = new Machine();
    assert.ok(machine.installPart(part));
    machine.position = { x: 437, y: 642, z: 33 };
    machine.speed = 100;
    for (let i = 0; i < 50 && !machine.touching; i++) machine.update(.05, { z: -1 });
    assert.equal(machine.fault, '');
    const [point] = machine.points;
    assert.ok(Math.abs(point.z - 25.4) < .00001);
    assert.ok(point.normal.z > .9999);
    assert.equal(point.approach.z, -1);
    assert.deepEqual(savedPlan({ name: 'Imported inspection', surfacePoints: [point] }).surfacePoints, [point]);
  }
  const alternate = importPartMesh('Y up.obj', buffer(obj), { units: 'mm', up: 'y' });
  assert.equal(placePart(alternate, 450, 655).top, 2);
});
