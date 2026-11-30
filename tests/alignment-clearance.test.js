import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignedPoint, datumAlignment, defaultAlignment, machinePoint, planFrame, savedAlignment, workspaceFrame } from '../src/alignment.js';
import { boxCorners, cadClearanceBox, clearanceIssue, clearanceOrder, orderClearanceFaces, planClearance, previewClearanceBox, savedBox, teachPlane, testClearancePlane } from '../src/clearance-box.js';
import { fitDatum } from '../src/datum-features.js';
import { defaultPlan, inspectionBlocker, runInspection, savedPlan } from '../src/inspection.js';
import { Machine } from '../src/machine.js';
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

test('clearance teaching records all positive faces first and resolves both corners in the chosen alignment', () => {
  const frame = { x: 420, y: 613, z: 42, heading: .42, vertical: 1 };
  let box = { alignment: 'base', planes: {} };
  const positive = { x: 90, y: 95, z: 30 }, negative = {x: -40, y: -65, z: -42};
  for (let i = 0; i < clearanceOrder.length; i++) {
    if (i === 3) assert.ok(Object.keys(box.planes).every(key => key.startsWith('+')));
    box = teachPlane(box, frame, machinePoint(i < 3 ? positive : negative, frame), i);
  }
  const corners = boxCorners(savedBox(box), frame);
  verifyPoint(corners[7], machinePoint(positive, frame));
  verifyPoint(corners[0], machinePoint(negative, frame));
  assert.equal(savedBox({ ...box, planes: { ...box.planes, '+Z': -43 } }), null);
});

test('CAD clearance supplies defaults and governs both the inspection and selected face test', () => {
  const machine = new Machine();
  machine.speed = 100;
  assert.ok(machine.installPart(scenePart()));
  const plan = { ...defaultPlan(), alignment: { ...defaultAlignment(), preset: true }, features: { point: true, plane: false } };
  assert.match(inspectionBlocker(machine, plan), /set the six faces/);
  const frame = planFrame(plan, machine.part);
  const clearanceBox = cadClearanceBox(machine.part, 'base', frame, 17);
  assert.equal(clearanceBox.planes['-Z'], 0);
  assert.equal(clearanceBox.planes['+Z'], origin.z + 17);
  assert.equal(clearanceIssue(clearanceBox, frame), '');
  assert.equal(clearanceIssue({ ...clearanceBox, planes: { ...clearanceBox.planes, '+X': 5 } }, frame), '');
  const ready = savedPlan({ ...plan, clearanceBox });
  near(Math.max(...planClearance(ready, machine).corners.map(point => point.z)), origin.z + 17);
  const run = runInspection(machine, ready);
  assert.ok(run);
  runMachine(machine);
  assert.equal(run.state, 'complete');
  near(machine.tipPosition.z, origin.z + 17);
  assert.equal(testClearancePlane(machine, clearanceBox, frame, '+X'), true);
  runMachine(machine);
  verifyPoint(alignedPoint(machine.tipPosition, frame), { x: clearanceBox.planes['+X'], y: 0, z: origin.z + 17 });
  assert.equal(testClearancePlane(machine, clearanceBox, frame, '-Z'), true);
  runMachine(machine);
  verifyPoint(alignedPoint(machine.tipPosition, frame), { x: clearanceBox.planes['+X'], y: 0, z: 0 });
});

test('a clearance draft previews from part bounds and preserves typed faces until it is complete', () => {
  const part = scenePart();
  const box = { alignment: 'machine', planes: {} };
  const emptyMachine = previewClearanceBox(box, null, null, 10);
  verifyPoint(emptyMachine.corners[7], { x: 900, y: 1200, z: 800 });
  const initial = previewClearanceBox(box, null, part, 10);
  assert.deepEqual(initial.corners, boxCorners(cadClearanceBox(part, 'machine', null, 10), null));
  assert.deepEqual(initial.confirmed, []);
  box.planes['+Z'] = 80;
  const edited = previewClearanceBox(box, null, part, 10);
  near(edited.corners[7].z, 80);
  near(edited.corners[7].x, initial.corners[7].x);
  assert.deepEqual(edited.confirmed, ['+Z']);
  assert.equal(savedBox(box), null);
});

test('I-POS previews follow the active corner while captured faces stay fixed in the base frame', () => {
  const part = scenePart();
  const blank = { alignment: 'base', planes: {} };
  const upper = { x: 72, y: 65, z: 30 };
  const lower = { x: -63, y: -59, z: -38 };
  const captured = clearanceOrder.slice(0, 3).reduce((box, face, index) =>
    teachPlane(box, origin, machinePoint(upper, origin), index), blank);
  const moving = previewClearanceBox(captured, origin, part, 10, machinePoint(lower, origin), '-Z');
  assert.deepEqual(moving.confirmed, ['+Z', '+Y', '+X']);
  verifyPoint(alignedPoint(moving.corners[0], origin), lower);
  verifyPoint(alignedPoint(moving.corners[7], origin), upper);
  const complete = clearanceOrder.slice(3).reduce((box, face, index) =>
    teachPlane(box, origin, machinePoint(lower, origin), index + 3), captured);
  const result = previewClearanceBox(complete, origin, part, 10);
  assert.deepEqual(result.confirmed, clearanceOrder);
  assert.deepEqual(result.corners, boxCorners(savedBox(complete), origin));
});

test('opposite machine corners assign clearance faces by axis value in a reversed base alignment', () => {
  const part = scenePart();
  const frame = { ...origin, heading: Math.PI, vertical: 1 };
  const first = { x: 550, y: 735, z: 110 };
  const second = { x: 365, y: 577, z: 0 };
  const blank = { alignment: 'base', planes: {} };
  const partial = clearanceOrder.slice(0, 3).reduce((box, _, i) => teachPlane(box, frame, first, i), blank);
  const preview = previewClearanceBox(partial, frame, part, 10, second, '-Z');
  assert.deepEqual(preview.confirmed, ['+Z', '-Y', '-X']);
  const finished = clearanceOrder.slice(3).reduce((box, _, i) => teachPlane(box, frame, second, i + 3), partial);
  for (const axis of ['X', 'Y']) {
    assert.ok(finished.planes['-' + axis] < 0);
    assert.ok(finished.planes['+' + axis] > 0);
  }
  verifyPoint(preview.corners[7], { x: second.x, y: second.y, z: first.z });
  assert.equal(clearanceIssue(finished, frame), '');
  assert.deepEqual(boxCorners(savedBox(finished), frame), preview.corners);
});

test('ordering manually entered clearance faces swaps only reversed pairs and preserves the box', () => {
  const box = { alignment: 'base', planes: { '+X': -5.324054, '-X': 1.062528, '+Y': -4.912532, '-Y': 2.107811,
    '+Z': 5.174009, '-Z': -.610863 } };
  assert.equal(savedBox(box), null);
  const fixed = orderClearanceFaces(box);
  assert.deepEqual(fixed.planes, { '+X': 1.062528, '-X': -5.324054, '+Y': 2.107811, '-Y': -4.912532,
    '+Z': 5.174009, '-Z': -.610863 });
  assert.equal(box.planes['+X'], -5.324054);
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
  const clearanceBox = { alignment: 'machine', planes: { '-X': 440, '+X': 460, '-Y': 645, '+Y': 665, '-Z': 37, '+Z': 40 } };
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
  plan.clearanceBox.planes['-Z'] = 40.5;
  plan.clearanceBox.planes['+Z'] = 41;
  assert.equal(clearanceIssue(plan.clearanceBox, null), '');
  assert.match(inspectionBlocker(machine, plan), /Sample 1 needs room/);
});

test('travel along a tilted clearance box uses local faces throughout the inspection', () => {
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
  const run = runInspection(machine, plan);
  assert.ok(run, machine.message);
  for (let i = 0; i < 1200 && machine.plan; i++) {
    machine.update(.05, {});
    const local = alignedPoint(machine.tipPosition, frame);
    for (const [axis, value] of Object.entries(local)) {
      assert.ok(value >= planes['-' + axis.toUpperCase()] - 1e-7 && value <= planes['+' + axis.toUpperCase()] + 1e-7);
    }
  }
  assert.equal(run.state, 'complete', machine.message);
  assert.equal(run.samples.length, 5);
});
