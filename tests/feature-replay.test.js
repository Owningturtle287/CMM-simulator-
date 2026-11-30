import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cadClearanceBox } from '../src/clearance-box.js';
import { replayFeatures } from '../src/feature-replay.js';
import { defaultPlan, savedPlan } from '../src/inspection.js';
import { Machine } from '../src/machine.js';
import { deleteFeature, duplicateFeature, finishMeasuredFeature, observeTouch, undoLastTouch } from '../src/measured-features.js';
import { newPart, placePart } from '../src/part-model.js';

function setup() {
  const machine = new Machine();
  const part = placePart(newPart(), 450, 655);
  assert.ok(machine.installPart(part));
  machine.speed = 100;
  const plan = { ...defaultPlan(), name: 'Feature replay', clearanceBox: cadClearanceBox(part, 24) };
  const fixture = { x: part.x, y: part.y, name: part.design.name };
  const sample = (x, y) => ({
    x, y, z: part.top, fixture, tool: machine.loaded, normal: { x: 0, y: 0, z: 1 }, approach: { x: 0, y: 0, z: -1 },
  });
  const touches = [sample(430, 640), sample(470, 640), sample(430, 670)];
  for (const point of touches) observeTouch(plan, point);
  finishMeasuredFeature(plan);
  return { machine, plan, part, touches, sample };
}

test('undo and deleting a feature preserve surviving touch references', () => {
  const { plan, touches, sample } = setup();
  const first = plan.measuredFeatures[0];
  const separate = sample(450, 650);
  const second = observeTouch(plan, separate);
  plan.alignment.spatial = first.id;
  plan.characteristics = [{ first: 'touch:0', second: 'touch:3', members: ['touch:1', 'touch:3'] }];
  assert.deepEqual(deleteFeature(plan, first.id), touches);
  assert.equal(plan.alignment.spatial, '');
  assert.deepEqual(plan.measuredFeatures[0].points, [0]);
  assert.deepEqual(plan.characteristics[0], { first: undefined, second: 'touch:0', members: ['touch:0'] });
  assert.equal(undoLastTouch(plan), separate);
  assert.equal(plan.measuredFeatures.some(row => row.id === second.id), false);
  assert.equal(plan.characteristics[0].second, undefined);
});

test('a saved strategy can execute again after deleting actuals, and canceled execution preserves actuals', () => {
  const { machine, plan, part, touches } = setup();
  const id = plan.measuredFeatures[0].id;
  duplicateFeature(plan, id);
  assert.equal(plan.measuredFeatures[1].strategy.length, touches.length);
  assert.equal(plan.measuredFeatures[1].points.length, 0);
  deleteFeature(plan, id, true);
  const restored = savedPlan({ ...plan, coordinateFrame: 'cmm' });
  assert.equal(restored.measuredFeatures[0].points.length, 0);
  const run = replayFeatures(machine, restored, [restored.measuredFeatures[0]]);
  assert.ok(run, machine.message);
  for (let i = 0; i < 1800 && machine.plan; i++) machine.update(.05, {});
  assert.ok(run.complete, machine.message);
  assert.equal(restored.measuredFeatures[0].id, id);
  assert.equal(restored.surfacePoints.length, 3);
  assert.ok(restored.surfacePoints.every(point => Math.abs(point.z - part.top) < 1e-6));
  assert.equal(machine.points.length, 3);

  const actuals = restored.surfacePoints;
  const canceled = replayFeatures(machine, restored, [restored.measuredFeatures[0]]);
  assert.ok(canceled, machine.message);
  for (let i = 0; i < 1800 && machine.points.length === 3 && machine.plan; i++) machine.update(.05, {});
  assert.equal(machine.points.length, 4);
  machine.abort();
  canceled.discard();
  assert.equal(restored.surfacePoints, actuals);
  assert.equal(machine.points.length, 3);
});
