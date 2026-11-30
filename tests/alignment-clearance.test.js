import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignedPoint, datumAlignment, defaultAlignment, machinePoint, planFrame, savedAlignment, workspaceFrame } from '../src/alignment.js';
import { boxCorners, cadClearanceBox, clearanceIssue, clearanceOrder, orderClearanceFaces, planClearance, previewClearanceBox, savedBox, teachPlane, testClearancePlane } from '../src/clearance-box.js';
import { fitDatum } from '../src/datum-features.js';
import { defaultPlan, inspectionBlocker, runInspection, savedPlan } from '../src/inspection.js';
import { Machine, axisTravel, cmmCoordinates, cmmOrigin, travel } from '../src/machine.js';
import { newPart, placePart } from '../src/part-model.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} versus ${expected}`);
const verifyPoint = (actual, expected) => {
  for (const axis of ['x','y','z']) near(actual[axis], expected[axis]);
};
const origin = { x: 450, y: 655, z: 38 };
const scenePart = () => placePart(newPart(), origin.x, origin.y);
const featureFixture = { name: 'Untitled part', x: origin.x, y: origin.y };
const coordinates = (x, y, z) => ({ x, y, z });

function runMachine(machine, input = {}) {
  for (let i = 0; i < 800 && machine.plan; i++) machine.update(.05, input);
  assert.equal(machine.plan, null, machine.message);
}

test('three measured planes build a fully tilted frame and intersect at the datum origin', () => {
  const tilt = .25, pitch = .16;
  const x = coordinates(Math.cos(tilt), 0, -Math.sin(tilt));
  const y = coordinates(Math.sin(tilt) * Math.sin(pitch), Math.cos(pitch), Math.cos(tilt) * Math.sin(pitch));
  const z = coordinates(Math.sin(tilt) * Math.cos(pitch), -Math.sin(pitch), Math.cos(tilt) * Math.cos(pitch));
  const measured = { ...origin, basis: [x, y, z] };
  const plane = (id, points) => ({ id, fixture: featureFixture, ...fitDatum('plane', points.map(point =>
    machinePoint(coordinates(...point), measured))) });
  const datums = [
    plane('datum:top', [[5,3,0],[15,4,0],[10,20,0],[25,30,0]]),
    plane('datum:front', [[5,0,5],[15,0,8],[30,0,15],[25,0,9]]),
    plane('datum:left', [[0,12,5],[0,15,8],[0,24,7],[0,27,14]]),
  ];
  const definition = { ...defaultAlignment(), spatial: 'datum:top', spatialAxis: '+Z',
    planar: 'datum:front', planarAxis: '+Y', x: 'datum:left', y: 'datum:front', z: 'datum:top' };
  const frame = datumAlignment(definition, {point:false,plane:false}, scenePart(), datums);
  assert.ok(frame);
  verifyPoint(frame, origin);
  frame.basis.forEach((axis, i) => verifyPoint(axis, measured.basis[i]));
  verifyPoint(alignedPoint(machinePoint({x:12,y:15,z:5}, measured), frame), {x:12,y:15,z:5});
  const restored = savedAlignment({ ...definition, manual: true, measured: frame });
  assert.deepEqual(restored.measured, frame);
  assert.equal(datumAlignment({ ...definition, planarAxis: '+Z' }, {}, scenePart(), datums), null);
});

test('a circle establishes two origins and a cylinder axis can be the spatial datum', () => {
  const part = scenePart();
  const center = { x: origin.x + 12, y: origin.y + 6, z: 32 };
  const ring = (z) => [0, 1, 2, 3, 4, 5].map(i => {
    const angle = i * Math.PI / 3, x = Math.cos(angle), y = Math.sin(angle);
    return { x: center.x + x * 7, y: center.y + y * 7, z, normal: { x, y, z: 0 } };
  });
  const circle = { id: 'datum:circle', name: 'Bore center', fixture: featureFixture, ...fitDatum('circle', ring(32)) };
  const cylinder = { id: 'datum:cylinder', name: 'Bore axis', fixture: featureFixture, ...fitDatum('cylinder', [...ring(20), ...ring(25)]) };
  near(circle.radius, 7);
  near(cylinder.radius, 7);
  verifyPoint(circle.origin, center);
  assert.equal(fitDatum('cylinder', ring(32)), null);
  assert.equal(fitDatum('plane', [origin, origin, origin]), null);
  const plan = { ...defaultPlan(), features: { point: false, plane: true }, datums: [circle, cylinder],
    alignment: { ...defaultAlignment(), spatial: cylinder.id, spatialAxis: '+Z', x: circle.id, y: circle.id, z: 'plane' } };
  const loaded = savedPlan(plan);
  const frame = planFrame(loaded, part);
  verifyPoint(frame, { ...center, z: origin.z });
  verifyPoint(frame.basis[2], { x: 0, y: 0, z: 1 });
  assert.equal(planFrame(loaded, placePart(newPart(), 500, 655)), null);
});

test('clearance teaching records both corners using signed CMM coordinates', () => {
  let box = { alignment: 'cmm', planes: {} };
  const positive = { x: 510, y: 708, z: 80 }, negative = { x: 380, y: 548, z: 0 };
  for (let i = 0; i < clearanceOrder.length; i++) {
    if (i === 3) assert.ok(Object.keys(box.planes).every(key => key.startsWith('+')));
    box = teachPlane(box, i < 3 ? positive : negative, i);
  }
  const corners = boxCorners(savedBox(box));
  verifyPoint(corners[7], positive);
  verifyPoint(corners[0], negative);
  const upper = cmmCoordinates(positive);
  near(box.planes['+X'], upper.x);
  near(box.planes['+Y'], upper.y);
  near(box.planes['+Z'], upper.z);
  assert.equal(clearanceIssue(box), '');
  assert.match(clearanceIssue({ ...box, planes: { ...box.planes, '+Z': 1 } }), /negative CMM Y and Z/);
});

test('CAD clearance supplies CMM defaults and governs inspection and face tests', () => {
  const machine = new Machine();
  machine.speed = 100;
  assert.ok(machine.installPart(scenePart()));
  const plan = { ...defaultPlan(), alignment: { ...defaultAlignment(), preset: true }, features: { point: true, plane: false } };
  assert.match(inspectionBlocker(machine, plan), /set the six faces/);
  const clearanceBox = cadClearanceBox(machine.part, 17);
  assert.equal(clearanceBox.planes['-Z'], -cmmOrigin.z);
  assert.equal(clearanceBox.planes['+Z'], origin.z + 17 - cmmOrigin.z);
  assert.equal(clearanceIssue(clearanceBox), '');
  assert.equal(clearanceIssue({ ...clearanceBox, planes: { ...clearanceBox.planes, '+X': origin.x + 5 } }), '');
  const ready = savedPlan({ ...plan, clearanceBox });
  near(Math.max(...planClearance(ready, machine).corners.map(point => point.z)), origin.z + 17);
  const run = runInspection(machine, ready);
  assert.ok(run);
  runMachine(machine);
  assert.equal(run.state, 'complete');
  near(machine.tipPosition.z, origin.z + 17);
  assert.equal(testClearancePlane(machine, clearanceBox, '+X'), true);
  runMachine(machine);
  verifyPoint(cmmCoordinates(machine.tipPosition), { x: clearanceBox.planes['+X'], y: origin.y - cmmOrigin.y, z: origin.z + 17 - cmmOrigin.z });
  assert.equal(testClearancePlane(machine, clearanceBox, '-Z'), true);
  runMachine(machine);
  near(cmmCoordinates(machine.tipPosition).z, -cmmOrigin.z);
});

test('a clearance draft previews from part bounds and preserves typed CMM faces until complete', () => {
  const part = scenePart();
  const box = { alignment: 'cmm', planes: {} };
  const emptyMachine = previewClearanceBox(box, null, 10);
  verifyPoint(emptyMachine.corners[7], { x: travel.x, y: axisTravel.y, z: travel.z });
  const initial = previewClearanceBox(box, part, 10);
  assert.deepEqual(initial.corners, boxCorners(cadClearanceBox(part, 10)));
  assert.deepEqual(initial.confirmed, []);
  box.planes['+Z'] = 80 - cmmOrigin.z;
  const edited = previewClearanceBox(box, part, 10);
  near(edited.corners[7].z, 80);
  near(edited.corners[7].x, initial.corners[7].x);
  assert.deepEqual(edited.confirmed, ['+Z']);
  assert.equal(savedBox(box), null);
});

test('I-POS previews track the opposite corner and preserve taught CMM faces', () => {
  const part = scenePart();
  const blank = { alignment: 'cmm', planes: {} };
  const upper = { x: 522, y: 720, z: 68 };
  const lower = { x: 387, y: 596, z: 0 };
  const captured = clearanceOrder.slice(0, 3).reduce((box, _, index) => teachPlane(box, upper, index), blank);
  const moving = previewClearanceBox(captured, part, 10, lower, '-Z');
  assert.deepEqual(moving.confirmed, ['+Z', '+Y', '+X']);
  verifyPoint(moving.corners[0], lower);
  verifyPoint(moving.corners[7], upper);
  const complete = clearanceOrder.slice(3).reduce((box, _, index) => teachPlane(box, lower, index + 3), captured);
  const result = previewClearanceBox(complete, part, 10);
  assert.deepEqual(result.confirmed, clearanceOrder);
  assert.deepEqual(result.corners, boxCorners(savedBox(complete)));
});

test('ordering manually entered faces swaps only reversed CMM bounds', () => {
  const box = { alignment: 'cmm', planes: { '+X': 1, '-X': 5, '+Y': -4, '-Y': -2, '+Z': -.6, '-Z': -5.2 } };
  assert.equal(savedBox(box), null);
  const fixed = orderClearanceFaces(box);
  assert.deepEqual(fixed.planes, { '+X': 5, '-X': 1, '+Y': -2, '-Y': -4, '+Z': -.6, '-Z': -5.2 });
  assert.equal(box.planes['+X'], 1);
});

test('a saved alignment is available for inspection before placement and remains blocked for motion', () => {
  const part = scenePart();
  const deck = { id: 'datum:deck', name: 'Deck', type: 'plane', fixture: featureFixture, origin, axis: coordinates(0,0,1) };
  const point = { id: 'datum:zero', name: 'Origin', type: 'point', fixture: featureFixture, origin };
  const plan = defaultPlan();
  plan.datums = [deck, point];
  plan.alignment = { ...plan.alignment, name: 'Saved frame', spatial: deck.id, x: point.id, y: point.id, z: deck.id };
  const nominal = planFrame(plan, part);
  const restored = savedPlan(plan);
  assert.deepEqual(workspaceFrame(restored, null), nominal);
  assert.equal(planFrame(restored, null), null);
  assert.match(inspectionBlocker(new Machine(), restored), /Place a part/);
  restored.alignment.manual = true;
  restored.alignment.measured = nominal;
  assert.deepEqual(workspaceFrame(restored, null), nominal);
  assert.equal(planFrame(restored, null), null);
});

test('clearance Z limits can cut through the workpiece without blocking a valid inspection', () => {
  const machine = new Machine();
  assert.ok(machine.installPart(scenePart()));
  machine.speed = 100;
  machine.position = { x: 450, y: 655, z: 40 };
  const clearanceBox = { alignment: 'cmm', planes: { '-X': 440, '+X': 460,
    '-Y': 645 - cmmOrigin.y, '+Y': 665 - cmmOrigin.y, '-Z': 37 - cmmOrigin.z, '+Z': 40 - cmmOrigin.z } };
  const plan = savedPlan({ ...defaultPlan(), alignment: { ...defaultAlignment(), preset: true },
    features: { point: true }, clearanceBox });
  const run = runInspection(machine, plan);
  assert.ok(run, machine.message);
  for (let i = 0; i < 800 && machine.plan; i++) {
    machine.update(.05, {});
    assert.ok(machine.position.z >= 37 - 1e-8 && machine.position.z <= 40 + 1e-8);
  }
  assert.equal(run.state, 'complete');
  assert.equal(run.samples.length, 1);
  assert.equal(machine.position.z, 40);
  plan.clearanceBox.planes['-Z'] = 40.5 - cmmOrigin.z;
  plan.clearanceBox.planes['+Z'] = 41 - cmmOrigin.z;
  assert.equal(clearanceIssue(plan.clearanceBox), '');
  assert.match(inspectionBlocker(machine, plan), /Sample 1 needs room/);
});

test('a legacy tilted Base Alignment box converts once and automatic moves use its CMM limits', () => {
  const machine = new Machine();
  assert.ok(machine.installPart(scenePart()));
  machine.speed = 100;
  machine.position = { x: origin.x, y: origin.y, z: 58 };
  const tilt = .22, c = Math.cos(tilt), s = Math.sin(tilt);
  const frame = { x: origin.x, y: origin.y, z: 0, basis: [{ x: c, y: 0, z: -s },
    { x: 0, y: 1, z: 0 }, { x: s, y: 0, z: c }] };
  const planes = { '-X': -80, '+X': 80, '-Y': -80, '+Y': 80, '-Z': 19, '+Z': 65 };
  const plan = savedPlan({ ...defaultPlan(), alignment: { ...defaultAlignment(), manual: true, measured: frame },
    features: { point: true, plane: true }, clearanceBox: { alignment: 'base', planes } });
  assert.equal(plan.clearanceBox.alignment, 'cmm');
  const limits = plan.clearanceBox.planes;
  function inside(point) {
    for (const [axis, value] of Object.entries(cmmCoordinates(point))) {
      const name = axis.toUpperCase();
      assert.ok(value >= limits['-' + name] - 1e-7 && value <= limits['+' + name] + 1e-7);
    }
  }
  for (const x of [-80, 80]) for (const y of [-80, 80]) for (const z of [19, 65]) inside(machinePoint({ x, y, z }, frame));
  const corners = planClearance(plan, machine).corners;
  plan.alignment = { ...defaultAlignment(), manual: true, measured: { ...origin, heading: Math.PI, vertical: 1 } };
  assert.deepEqual(planClearance(plan, machine).corners, corners);
  const run = runInspection(machine, plan);
  assert.ok(run, machine.message);
  for (let i = 0; i < 1200 && machine.plan; i++) {
    machine.update(.05, {});
    inside(machine.tipPosition);
  }
  assert.equal(run.state, 'complete', machine.message);
  assert.equal(run.samples.length, 5);
});

test('legacy machine faces keep their physical limits after moving the origin', () => {
  const planes = { '-X': 401, '+X': 500, '-Y': 560, '+Y': 731, '-Z': 15, '+Z': 140 };
  const restored = savedPlan({ name: 'Legacy limits', clearanceBox: { alignment: 'machine', planes } });
  assert.equal(restored.clearanceBox.alignment, 'cmm');
  const corners = boxCorners(restored.clearanceBox);
  verifyPoint(corners[0], { x: 401, y: 560, z: 15 });
  verifyPoint(corners[7], { x: 500, y: 731, z: 140 });
  assert.deepEqual(savedPlan(restored).clearanceBox, restored.clearanceBox);
});
