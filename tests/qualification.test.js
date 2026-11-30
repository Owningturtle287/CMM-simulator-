import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Machine, masterStylus, ports } from '../src/machine.js';
import { formatInches, formatMeasurement, millimetersPerInch, qualificationDirections, sphereOrientations, systemStyli } from '../src/calibration.js';

const standard = { mode: 'tensor', tip: 1, pressure: 200, dynamics: 100 };
function finish(machine) {
  for (let i = 0; i < 12000 && machine.plan; i++) machine.update(.05, {});
  assert.equal(machine.plan, null);
}

test('the sphere keeps its inch radius and all four positions share a 45-degree tilted shaft', () => {
  assert.deepEqual(sphereOrientations.map(sphere => sphere.rotate), [45, 135, 225, 315]);
  assert.equal(new Set(sphereOrientations.map(sphere => [sphere.x, sphere.y].join(','))).size, 4);
  for (const sphere of sphereOrientations) {
    assert.equal(formatMeasurement(sphere.radius / millimetersPerInch), '0.590600');
    assert.equal(formatMeasurement(sphere.diameter), '30.002480');
    assert.equal(sphere.tilt, 135);
    assert.ok(Math.abs(sphere.axis.z - Math.SQRT1_2) < 1e-12);
    assert.ok(Math.abs(Math.abs(sphere.axis.x) - .5) < 1e-12);
    assert.ok(Math.abs(Math.abs(sphere.axis.y) - .5) < 1e-12);
  }
  assert.deepEqual(systemStyli(ports[0]).map(tip => tip.no), [1]);
  assert.deepEqual(systemStyli({ styli: [5, 2, 4, 3, 1] }).map(tip => [tip.no, tip.direction]),
    [[1, 'Down'], [2, 'Back'], [3, 'Right'], [4, 'Front'], [5, 'Left']]);
});

function calibrateAndLoadRegular(machine, number = 1, coverage = 180) {
  machine.speed = 100;
  assert.ok(machine.startMasterCalibration({ number, coverage, pressure: 300 }));
  finish(machine);
  assert.ok(machine.startChange(1));
  finish(machine);
}

test('automatic qualification spaces eight samples around each layer through the selected coverage', () => {
  for (const [coverage, layers] of [[60, 1], [120, 2], [135, 3], [180, 3]]) {
    const points = qualificationDirections(coverage);
    assert.deepEqual(points[0], [0, 0, 1]);
    assert.equal(points.length, 1 + layers * 8);
    for (let layer = 0; layer < layers; layer++) {
      const azimuths = points.slice(1 + layer * 8, 9 + layer * 8).map(([x, y, z], point) => {
        assert.ok(Math.abs(z - Math.cos(coverage * Math.PI / 360 * (layer + 1) / layers)) < 1e-12);
        return Math.round(Math.atan2(y, x) * 180 / Math.PI);
      });
      assert.deepEqual(azimuths, [0, 45, 90, 135, 180, -135, -90, -45]);
    }
  }
});

test('ordinary qualification inherits the master position and coverage and saves individual pressure limits', () => {
  const machine = new Machine();
  assert.equal(machine.startStylusQualification(standard), false);
  assert.match(machine.message, /MasterProbe first/);
  calibrateAndLoadRegular(machine, 2, 120);
  assert.equal(machine.startStylusQualification({ ...standard, pressure: 250 }), false);
  assert.ok(machine.startStylusQualification({ ...standard, mode: 'six', pressure: 400 }));
  assert.equal(machine.qualification.sphere.number, 2);
  finish(machine);
  const result = machine.stylusQualification();
  assert.equal(machine.qualification.samples.length, 17);
  assert.equal(formatInches(result.radius), '0.059055');
  assert.ok(result.sigma / millimetersPerInch >= .000003);
  assert.ok(result.sigma / millimetersPerInch <= .000008);
  assert.ok(result.passed);
  assert.equal(result.pressure, 400);
  assert.equal(machine.pressureLimit(6, 1), 300);
  assert.equal(machine.pressureLimit(1, 1), 400);
  assert.equal(machine.pressureLimit(1, 2), 200);
  assert.equal(machine.startStylusQualification({ ...standard, mode: 'dynamic-repeat' }), false);
  assert.ok(machine.startStylusQualification({ ...standard, mode: 'geometry-repeat' }));
  finish(machine);
  assert.equal(machine.stylusQualification().mode, 'geometry-repeat');
  assert.notEqual(formatInches(machine.stylusQualification().sigma), formatInches(result.sigma));
});

test('the MasterProbe only runs via a complete sphere calibration request', () => {
  const machine = new Machine();
  machine.loaded = masterStylus.id;
  machine.speed = 100;
  assert.equal(machine.startMasterCalibration(), false);
  assert.equal(machine.startMasterCalibration({ number: 2, coverage: 180 }), false);
  assert.equal(machine.sphereNumber, 1);
  assert.equal(machine.startStylusQualification(standard), false);
  assert.match(machine.message, /Ref\. sphere position/);
  assert.ok(machine.startMasterCalibration({ number: 2, coverage: 180, pressure: 200 }));
  assert.equal(machine.setSphereOrientation(3), false);
  finish(machine);
  const match = machine.sphereRecords[2];
  assert.ok(Math.abs(match.x - machine.referenceSphere.x) < .001);
  assert.ok(Math.abs(match.y - machine.referenceSphere.y) < .001);
  assert.ok(Math.abs(match.z - machine.referenceSphere.z) < .001);
  assert.equal(formatInches(machine.stylusQualification().z), '0.000000');
  assert.equal(machine.startStylusQualification(standard), false);
});

test('ordinary Dynamic Tensor completes the four scans before flagging the result', () => {
  const machine = new Machine();
  calibrateAndLoadRegular(machine);
  assert.ok(machine.startStylusQualification({ ...standard, mode: 'dynamic' }));
  const tracks = machine.plan.steps.filter(step => step.circle);
  assert.deepEqual(tracks.map(step => step.rate), [5, 5, 10, 10]);
  assert.equal(machine.stylusQualification(), undefined);
  finish(machine);
  assert.equal(machine.qualification.scans, 4);
  assert.ok(machine.stylusQualification().dynamic);
});

test('manual qualification records sphere touches and rejects duplicate samples', () => {
  const machine = new Machine();
  calibrateAndLoadRegular(machine, 1, 60);
  assert.ok(machine.startStylusQualification({ ...standard, mode: 'manual' }));
  finish(machine);
  assert.equal(machine.qualification.state, 'manual');
  assert.equal(machine.recordPoint('Measurement'), false);
  const { x, y, z, radius } = machine.referenceSphere;
  const ruby = ports[0].diameter / 2;
  for (const [dx, dy] of [[0, 0], [.5, 0], [-.5, 0], [0, .5], [0, -.5]]) {
    const lx = x + dx * (radius + ruby), ly = y + dy * (radius + ruby);
    machine.position = { x: lx, y: ly, z: z + 55 };
    machine.applyJog({ x: lx, y: ly, z: z - ruby + (radius + ruby) * Math.sqrt(1 - dx ** 2 - dy ** 2) - .01 });
    assert.ok(machine.recordPoint('Measurement'));
    assert.equal(machine.recordPoint('Measurement'), false);
  }
  assert.ok(machine.finishManualQualification());
  assert.ok(machine.stylusQualification().passed);
});
