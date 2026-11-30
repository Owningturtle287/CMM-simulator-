import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Machine, masterStylus } from '../src/machine.js';
import { defaultPlan, inspectionBlocker, inspectionResults, runInspection, savedPlan } from '../src/inspection.js';
import { newPart, newBody, placePart } from '../src/part-model.js';
import { alignedPoint, alignmentFrame, defaultAlignment, manualAlignmentFromPoints } from '../src/alignment.js';

const workpiece = {x:450,y:655,top:82};
const fixture = () => placePart({name:'Test part',bodies:[{...newBody(),size:{width:280,height:82,depth:190}}]},workpiece.x,workpiece.y);
const practicePlan = () => ({...defaultPlan(),name:'Test inspection',alignment:{...defaultAlignment(),preset:true},
  features:{point:true,plane:true},checks:{height:true,variation:true}});

test('the practice inspection uses the mounted stylus offset and records fixture and machine coordinates', () => {
  const machine = new Machine();
  assert.ok(machine.installPart(fixture()));
  machine.loaded = masterStylus.id;
  machine.speed = 100;
  const plan = practicePlan();
  const run = runInspection(machine, plan);
  assert.ok(run);
  for (let i = 0; i < 1000 && machine.plan; i++) machine.update(.05, {});
  assert.equal(machine.plan, null);
  assert.equal(run.state, 'complete');
  assert.equal(machine.position.z, workpiece.top + plan.clearance - machine.tipOffset);
  assert.equal(run.samples.length, 5);
  assert.deepEqual(run.samples[0], { x: 0, y: 0, z: workpiece.top, feature: 'Point' });
  assert.equal(machine.points.at(-1).x, workpiece.x);
  assert.equal(machine.points.at(-1).y, workpiece.y);
  assert.equal(machine.points.at(-1).z, workpiece.top);
  assert.deepEqual(inspectionResults(run).map(({ value, pass }) => [value, pass]), [[82, true], [0, true]]);
});

test('inspection checks the plan and machine state before scheduling motion', () => {
  const machine = new Machine();
  assert.ok(machine.installPart(fixture()));
  assert.match(inspectionBlocker(machine, defaultPlan()), /alignment/);
  assert.equal(runInspection(machine, { ...practicePlan(), clearance: 0 }), null);
  machine.installPart(null);
  assert.equal(runInspection(machine, practicePlan()), null);
  assert.match(machine.message, /Place a part/);
  machine.installPart(fixture());
  machine.loaded = null;
  assert.match(inspectionBlocker(machine, practicePlan()), /Mount a stylus/);
  machine.loaded = 1;
  machine.speed = 0;
  assert.match(inspectionBlocker(machine, practicePlan()), /0%/);
  assert.equal(machine.plan, null);
});

test('interrupted inspections preserve completed samples and withhold characteristic results', () => {
  const machine = new Machine();
  assert.ok(machine.installPart(fixture()));
  machine.speed = 100;
  const run = runInspection(machine, practicePlan());
  for (let i = 0; i < 1000 && !run.samples.length; i++) machine.update(.05, {});
  assert.equal(run.samples.length, 1);
  machine.emergencyStop();
  for (let i = 0; i < 50; i++) machine.update(.05, {});
  assert.equal(machine.plan, null);
  assert.equal(run.samples.length, 1);
  assert.deepEqual(inspectionResults(run), []);
});

test('saved plans restore supported features and a valid clearance', () => {
  assert.deepEqual(savedPlan(practicePlan()), practicePlan());
  assert.equal(savedPlan(null), null);
  assert.deepEqual(savedPlan({ name: ' Test ', clearance: -4, features: { point: true }, checks: { variation: true } }),
    { ...defaultPlan(), name: 'Test', features: { point: true, plane: false } });
});

test('base alignment uses defined datums for reporting and migrates the reference block preset', () => {
  const legacy = savedPlan({ ...practicePlan(), alignment: undefined, aligned: true });
  assert.equal(legacy.alignment.preset, true);
  assert.equal(alignmentFrame(defaultAlignment(), { point: false, plane: false }), null);

  const plan = practicePlan();
  plan.alignment = { ...defaultAlignment(), spatial: 'plane', spatialAxis: '+Z',
    planar: 'fixture-y', planarAxis: '+X', x: 'point', y: 'point', z: 'plane' };
  assert.equal(alignmentFrame(plan.alignment, { ...plan.features, point: false }), null);
  const machine = new Machine();
  assert.ok(machine.installPart(fixture()));
  machine.speed = 100;
  const run = runInspection(machine, plan);
  for (let i = 0; i < 1000 && machine.plan; i++) machine.update(.05, {});
  assert.equal(run.state, 'complete');
  assert.equal(run.nominalHeight, 0);
  assert.ok(Math.abs(run.samples[1].x - (run.targets[1].y - workpiece.y)) < 1e-9);
  assert.ok(Math.abs(run.samples[1].y + (run.targets[1].x - workpiece.x)) < 1e-9);
  assert.equal(run.samples[1].z, 0);
  assert.equal(inspectionResults(run)[0].pass, true);
});

test('manual base alignment uses two distinct saved touches on the block top', () => {
  const first = { x: workpiece.x - 20, y: workpiece.y, z: workpiece.top, kind: 'Measurement' };
  const second = { ...first, y: first.y + 50 };
  assert.equal(manualAlignmentFromPoints([first, first, { ...second, kind: 'Intermediate' }],fixture()), null);
  const measured = manualAlignmentFromPoints([first, second],fixture());
  assert.ok(measured);
  const plan = savedPlan({ ...practicePlan(), alignment: { ...defaultAlignment(), manual: true, measured } });
  const relative = alignedPoint(second, alignmentFrame(plan.alignment, plan.features,fixture()), true);
  assert.equal(relative.x, 50);
  assert.ok(Math.abs(relative.y) < 1e-9);
  assert.equal(relative.z, 0);
});

test('machined holes affect the real contact surface and mating adds a solid', () => {
  const part=newPart();
  part.bodies[0].holes.push({face:'top',u:0,v:0,diameter:14,depth:10,through:true});
  const stock=placePart(part,450,655);
  assert.equal(stock.heightAt(450,655),null);
  assert.equal(stock.heightAt(466,655),stock.top);
  part.bodies.push(newBody('cylinder',{parent:0,face:'top',source:'bottom',u:18,v:0,twist:0}));
  const built=placePart(part,450,655);
  assert.equal(built.top,82);
  assert.equal(built.group.children.length,2);
});
