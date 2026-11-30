import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Machine, axisTravel, cmmCoordinates, cmmOrigin, masterStylus, orientJog, ports, rack, rackCoverOpening, rackSeat, rackSlide, startingPosition, travel, worldPosition } from '../src/machine.js';
import { Console } from '../src/console.js';
import { referenceSphere } from '../src/calibration.js';
import { newBody, newPart, placePart } from '../src/part-model.js';

const still = { x: 0, y: 0, z: 0 };
function run(machine, predicate, seconds = 125) {
  for (let i = 0; i < seconds * 20 && !predicate(); i++) machine.update(0.05, still);
  assert.ok(predicate(), machine.message);
}

test('machine coordinates map right, away and up from the operating position', () => {
  assert.deepEqual(worldPosition({ x: 0, y: 0, z: 0 }), [-0.45, 0, 0.84]);
  assert.deepEqual(worldPosition(travel), [0.45, 0.8, -0.36]);
  assert.deepEqual(orientJog({ x: -1, y: 0, z: 1 }, 1), { x: 0, y: 1, z: 1 });
  assert.deepEqual(orientJog({ x: 0, y: -1, z: 0 }, 1), { x: -1, y: -0, z: 0 });
});

test('machine reference is zero at the top-left corner of full rear travel', () => {
  const machine = new Machine();
  machine.speed = 100;
  assert.ok(machine.startReference());
  run(machine, () => !machine.plan);
  assert.deepEqual(machine.position, cmmOrigin);
  assert.deepEqual(cmmCoordinates(machine.tipPosition), { x: 0, y: 0, z: 0 });
  machine.update(.05, { x: 1, y: -1, z: -1 });
  const { x, y, z } = cmmCoordinates(machine.tipPosition);
  assert.ok(x > 0 && y < 0 && z < 0);
  assert.deepEqual(cmmCoordinates({ x: 0, y: 0, z: 0 }), { x: 0, y: -axisTravel.y, z: -travel.z });
});

test('each axis obeys the jog lock, override, inactivity and soft limits', () => {
  const m = new Machine();
  m.speed = 100;
  m.locks.x = true;
  m.update(0.05, { x: 1, y: 1, z: 0 });
  assert.equal(m.position.x, 450);
  assert.ok(m.position.y > startingPosition.y);
  m.locks.x = false;
  for (let i = 0; i < 100; i++) m.update(0.05, { x: 1 });
  assert.equal(m.position.x, travel.x);
  m.update(60.1, still);
  assert.ok(m.locked);
  m.update(0.05, { x: -1 });
  assert.equal(m.position.x, travel.x);
  m.unlock();
  m.speed = 0;
  m.update(0.05, { x: -1 });
  assert.equal(m.position.x, travel.x);
});

test('front jogging reaches the revised datum and rear jogging still treats the rack as an obstruction', () => {
  const m = new Machine();
  m.speed = 100;
  for (let i = 0; i < 200; i++) m.update(0.05, { y: -1 });
  assert.equal(m.position.y, 0);
  assert.equal(worldPosition(m.position)[2], 0.84);

  for (let i = 0; i < 300; i++) m.update(0.05, { y: 1 });
  assert.equal(m.position.y, axisTravel.y);
  assert.equal(worldPosition(m.position)[2], -0.62);
  for (let i = 0; i < 60; i++) m.update(0.05, { z: -1 });
  assert.equal(m.fault, 'Rack obstruction');
  assert.ok(m.position.z > rack.plate);
  m.slow = true;
  m.update(0.05, { z: 1 });
  assert.equal(m.fault, '');
});

test('tool change stores the first tool and docks the requested tool before retracting', () => {
  const m = new Machine();
  m.speed = 100;
  assert.ok(m.startChange(6));
  run(m, () => m.message === 'Sliding into holder 1' && m.velocity.y > 0);
  assert.equal(m.position.z, rackSlide);
  assert.equal(m.loaded, 1);
  assert.equal(m.rackSlideSpeed, 0);
  run(m, () => m.position.y > rack.approach + 50);
  assert.ok(m.rackSlideSpeed > 0);
  assert.equal(m.velocity.z, 0);
  assert.equal(m.rackLatch, null);
  run(m, () => m.message === 'Releasing adapter at holder 1');
  assert.equal(m.rackSlideSpeed, 0);
  assert.equal(m.loaded, 1);
  assert.equal(m.position.y, rack.y);
  assert.equal(m.position.z, rackSlide);
  assert.equal(rackCoverOpening(m.position.y), 1);
  run(m, () => m.loaded === null);
  const released = m.rackLatch;
  assert.deepEqual(released, { releasing: true });
  assert.equal(m.dock, 1);
  assert.equal(m.position.y, rack.y);
  assert.equal(m.position.z, rackSlide);
  run(m, () => m.message === 'Sliding into holder 6' && m.position.y > rack.approach + 40);
  assert.equal(m.position.z, rackSlide);
  assert.equal(m.loaded, null);
  run(m, () => m.message === 'Coupling adapter at holder 6');
  assert.equal(m.loaded, null);
  assert.equal(m.position.z, rackSlide);
  run(m, () => m.loaded === 6);
  assert.notEqual(m.rackLatch, released);
  assert.deepEqual(m.rackLatch, { releasing: false });
  assert.equal(m.dock, 6);
  run(m, () => m.position.y < rack.y - 30);
  assert.equal(m.position.z, rackSlide);
  assert.equal(m.loaded, 6);
  run(m, () => !m.plan);
  assert.equal(m.dock, null);
  assert.deepEqual(m.position, { x: ports[5].x, y: travel.y, z: rack.safe });
  assert.equal(rackCoverOpening(m.position.y), 0);
});

test('emergency stop freezes interrupted changes and each transfer phase can recover', () => {
  for (const stage of [
    m => m.message === 'Sliding into holder 1' && m.position.y > rack.approach + 20,
    m => m.dock === 1 && m.loaded === null,
    m => m.dock === 4 && m.loaded === 4,
  ]) {
    const m = new Machine();
    m.speed = 100;
    m.startChange(4);
    run(m, () => stage(m));
    m.emergencyStop();
    const stopped = { ...m.position };
    assert.equal(m.startChange(4), false);
    m.update(0.05, { x: 1, y: -1, z: 1 });
    assert.deepEqual(m.position, stopped);
    m.releaseStop();
    assert.equal(m.drives, false);
    m.enableDrives();
    assert.ok(m.startChange(4));
    run(m, () => !m.plan);
    assert.equal(m.loaded, 4);
    assert.equal(m.dock, null);
  }
});

test('rack clearance recovery cannot push an interrupted pickup back into its port', () => {
  const m = new Machine();
  m.speed = 100;
  m.startChange(2);
  run(m, () => m.dock === 2 && m.loaded === null && m.position.y === rack.y && m.message === 'Coupling adapter at holder 2');
  m.abort();
  assert.equal(m.position.z, rackSlide);
  assert.ok(m.startChange(3));
  run(m, () => m.position.z === rackSeat + rack.separation);
  assert.equal(m.position.y, rack.y);
  run(m, () => !m.plan);
  assert.equal(m.loaded, 3);
  assert.equal(m.dock, null);
});

test('workpiece touch records one surface point as force builds and the ruby stays tangent', () => {
  const machine = new Machine();
  machine.speed = 100;
  assert.ok(machine.installPart(placePart(newPart(), 450, 655)));
  const received = [];
  machine.onSurfacePoint = (point) => received.push(point);
  for (let i = 0; i < 200 && !machine.workContact; i++) machine.update(.05, { z: -1 });
  assert.equal(machine.sensingForce, 0);
  assert.equal(machine.points.length, 0);
  assert.ok(Math.abs(machine.tipPosition.z - 38) < 1e-7);
  for (let i = 0; i < 15 && !machine.touching; i++) machine.update(.05, { z: -1 });
  assert.ok(machine.touching);
  assert.ok(machine.sensingForce >= 200);
  assert.ok(machine.probeDeflection.z > 0);
  assert.ok(Math.abs(machine.tipPosition.z - 38) < 1e-7);
  assert.ok(machine.recordPoint('Measurement'));
  assert.equal(received[0], machine.points[0]);
  assert.equal(machine.points.length, 1);
  assert.equal(machine.points[0].z, 38);
  assert.ok(Math.abs(machine.points[0].normal.z - 1) < 1e-9);
  assert.deepEqual(machine.points[0].approach, { x: 0, y: 0, z: -1 });
  machine.update(.05, { z: 1 });
  assert.equal(machine.touching, false);
  assert.equal(machine.sensingForce, 0);
  assert.ok(machine.position.z > 38);
});

test('opposite bore walls and a cylinder OD can be probed laterally within tessellation tolerance', () => {
  const machine = new Machine();
  const piece = newPart();
  piece.bodies[0].holes.push({ face: 'top', u: 0, v: 0, diameter: 16, depth: 10, through: true });
  assert.ok(machine.installPart(placePart(piece, 450, 655)));
  machine.position = { x: 450, y: 655, z: 25 };
  machine.speed = 100;
  for (let i = 0; i < 50 && !machine.touching; i++) machine.update(.05, { x: 1 });
  assert.equal(machine.fault, '');
  const contact = machine.points[0];
  assert.ok(contact.normal.x < -0.999 && contact.approach.x === 1);
  const center = machine.workContact.center;
  assert.ok(Math.abs(Math.hypot(center.x - contact.x, center.y - contact.y, center.z - contact.z) - 1.5) < 1e-7);

  for (let i = 0; i < 50 && !machine.fault; i++) machine.update(.05, { x: 1 });
  assert.equal(machine.fault, 'Probe overload');
  assert.equal(machine.points.length, 1);
  assert.deepEqual(machine.workContact.center, center);
  const halted = { ...machine.position };
  machine.update(.05, { x: -1 });
  assert.deepEqual(machine.position, halted);
  machine.slow = true;
  for (let i = 0; i < 150 && machine.points.length < 2; i++) machine.update(.05, { x: -1 });
  assert.equal(machine.fault, '');
  assert.equal(machine.points.length, 2);
  assert.ok(Math.abs(machine.points[0].x - machine.points[1].x + 16) < .005);

  const cylinder = new Machine();
  cylinder.speed = 100;
  assert.ok(cylinder.installPart(placePart({ name: 'Steel cylinder', bodies: [newBody('cylinder')] }, 450, 655)));
  cylinder.position = { x: 510, y: 655, z: 18 };
  for (let i = 0; i < 50 && !cylinder.touching; i++) cylinder.update(.05, { x: -1 });
  assert.equal(cylinder.fault, '');
  assert.ok(Math.abs(cylinder.points[0].x - 488) < .005);
  assert.ok(cylinder.points[0].normal.x > .999);
});

test('a shoulder hitting the shaft stops movement without creating a point', () => {
  const machine = new Machine();
  const piece = { name: 'Overhang', bodies: [
    { ...newBody(), size: { width: 50, height: 30, depth: 50 } },
    { ...newBody('box', { parent: 0, face: 'top', source: 'bottom', u: 0, v: 0, twist: 0 }),
      size: { width: 100, height: 10, depth: 50 } },
  ] };
  assert.ok(machine.installPart(placePart(piece, 450, 655)));
  machine.position = { x: 515, y: 655, z: 15 };
  machine.speed = 100;
  for (let i = 0; i < 15 && !machine.fault; i++) machine.update(.05, { x: -1 });
  assert.equal(machine.fault, 'Stylus assembly obstruction');
  assert.equal(machine.points.length, 0);
});

test('SLOW matches a five percent override and respects a lower slider setting', () => {
  const slow = new Machine(), five = new Machine();
  slow.slow = true;
  five.speed = 5;
  for (const input of [{ x: 1, z: -1 }, { y: .42 }, { x: -.2 }]) {
    slow.update(.05, input);
    five.update(.05, input);
    assert.deepEqual(slow.position, five.position);
  }
  slow.speed = five.speed = 2;
  slow.update(.05, { x: 1 });
  five.update(.05, { x: 1 });
  assert.deepEqual(slow.position, five.position);
});

test('the master gauge length changes only the tip readout and every ruby clears its shaft', () => {
  assert.ok(ports.every(stylus => stylus.shaftDiameter < stylus.diameter));
  assert.equal(masterStylus.diameter, 8);
  assert.equal(masterStylus.shaftDiameter, 6);
  assert.equal(masterStylus.componentLength, 63.5);
  const m = new Machine();
  m.loaded = masterStylus.id;
  m.installPart(null);
  m.speed = 100;
  for (let i = 0; i < 100; i++) m.update(0.05, { z: -1 });
  assert.equal(m.tipPosition.z, 0);
  assert.equal(m.position.z, 10);
});

const masterSettings = { number: 1, coverage: 180, mode: 'dynamic', pressure: 200 };

test('master calibration swaps the tool, samples eight per ring and scans the equator then upper lateral', () => {
  const m = new Machine();
  m.speed = 100;
  assert.ok(m.startMasterCalibration(masterSettings));
  const scans = m.plan.steps.filter(step => step.circle);
  assert.deepEqual(scans.map(step => [step.rate, step.circle.angle]), [[5, 2 * Math.PI], [5, Math.PI], [10, 2 * Math.PI], [10, Math.PI]]);
  const radius = referenceSphere.radius + masterStylus.diameter / 2;
  let maxLateralHeight = 0;
  for (let i = 0; i < 8000 && m.plan; i++) {
    const step = m.plan.steps[m.plan.index];
    m.update(0.05, still);
    if (!step.circle) continue;
    const tip = m.tipPosition;
    const z = tip.z + masterStylus.diameter / 2 - referenceSphere.z;
    assert.ok(Math.abs(Math.hypot(tip.x - referenceSphere.x, tip.y - referenceSphere.y, z) - radius) < 1e-8);
    if (step.circle.angle === Math.PI) {
      assert.ok(Math.abs(tip.y - referenceSphere.y) < 1e-8);
      assert.ok(z > -1e-8);
      maxLateralHeight = Math.max(maxLateralHeight, z);
    } else assert.ok(Math.abs(z) < 1e-8);
  }
  assert.ok(maxLateralHeight > radius - .001);
  assert.equal(m.loaded, masterStylus.id);
  assert.equal(m.calibration.state, 'complete');
  assert.equal(m.calibration.samples.length, 25);
  assert.equal(m.calibration.scans, 4);
  assert.ok(m.calibration.resultSphere.sigma > 0);
  for (const axis of ['x', 'y', 'z', 'diameter']) {
    assert.ok(Math.abs(m.calibration.resultSphere[axis] - referenceSphere[axis]) < .001);
  }
});

test('calibration cancelled on the equator preserves the mounted master and can restart', () => {
  const m = new Machine();
  m.loaded = masterStylus.id;
  m.speed = 100;
  assert.ok(m.startMasterCalibration(masterSettings));
  run(m, () => m.message.includes('Slow equator scan'));
  m.update(0.05, still);
  assert.ok(m.touching);
  m.emergencyStop();
  assert.equal(m.calibration.state, 'cancelled');
  assert.equal(m.touching, false);
  assert.equal(m.sphereRecords[1], undefined);
  m.releaseStop();
  m.enableDrives();
  assert.ok(m.startMasterCalibration(masterSettings));
  finishMaster(m);
  assert.equal(m.calibration.state, 'complete');
});

function finishMaster(machine) {
  for (let i = 0; i < 8000 && machine.plan; i++) machine.update(.05, still);
  assert.equal(machine.plan, null);
}

test('console separates host keys, MAN probe clamps and travel direction locks', () => {
  const m = new Machine();
  const c = new Console(m);
  c.press('f6');
  assert.equal(m.mode, 'AUTO');
  c.press('shift');
  c.press('return');
  c.press('f6');
  c.press('z');
  assert.equal(m.mode, 'MAN');
  assert.equal(m.clamps.z, true);
  assert.equal(m.locks.z, false);
  c.press('shift');
  c.press('z');
  assert.equal(m.force.z, 1);
  c.press('shift');
  c.press('return');
  c.press('f12');
  run(m, () => !m.plan);
  assert.deepEqual(m.position, cmmOrigin);
});

test('manual and programmed travel use the reduced speed range', () => {
  const machine = new Machine();
  machine.speed = 100;
  machine.update(.1, { x: 1 });
  assert.ok(Math.abs(machine.velocity.x - 110) < 1e-8);
  machine.update(.1, { z: -.45 });
  assert.ok(Math.abs(machine.velocity.z + 4) < 1e-8);
  assert.ok(machine.startPlan([{ goal: { x: 680 }, label: 'Test feed', rate: 60 }], 'Done'));
  machine.update(.1, still);
  assert.ok(Math.abs(machine.velocity.x - 30) < 1e-8);
});
