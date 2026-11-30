import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { characteristicSpecs } from '../src/characteristic-catalog.js';
import { characteristicFeatures, evaluateCharacteristic } from '../src/characteristics.js';
import { cmmOrigin } from '../src/machine.js';
import { defaultPlan, savedPlan } from '../src/inspection.js';
import { observeTouch, finishMeasuredFeature } from '../src/measured-features.js';

const xyz = (x, y, z) => ({ x, y, z });
const inch = 25.4;
const vectorZ = xyz(0, 0, 1);
const fixture = { name: 'Block', x: 450, y: 650 };
const sample = (point, normal = vectorZ) => ({ ...point, normal, approach: xyz(-normal.x, -normal.y, -normal.z), fixture });
const axis = (name, type, direction, origin) => ({ id: 'datum:' + name, name, fixture, type, origin, axis: direction });
const near = (n, expected) => assert.ok(Math.abs(n - expected) < 1e-7, `${n} versus ${expected}`);

test('Cartesian Distance measures along the second plane normal and applies two independent optional datums', () => {
  const plan = defaultPlan();
  const reference = axis('wall','plane', xyz(Math.SQRT1_2, Math.SQRT1_2, 0), xyz(0,0,0));
  plan.datums = [reference,
    axis('depth','plane', xyz(0,1,0), xyz(0,0,0)),
    axis('deck','plane', xyz(0,0,1), xyz(0,0,0)),
  ];
  observeTouch(plan, sample(xyz(2*inch, 3*inch, inch)));
  const row = { id: 'check:cart', name: 'Wall distance', type: 'cartesian', first: plan.measuredFeatures[0].id,
    second: reference.id, alignment: 'machine', nominal: 2, upper: .001, lower: -.001 };
  near(evaluateCharacteristic(plan, null, row).values[0].value, 5 * Math.SQRT1_2);
  const constrained = { ...row, datum1: 'datum:depth', datum2: 'datum:deck' };
  const result = evaluateCharacteristic(plan, null, constrained);
  near(result.values[0].value, 2);
  assert.equal(result.pass, true);
  assert.match(evaluateCharacteristic(plan, null, { ...constrained, axis: 'z' }).issue, /no measuring direction/);
});

test('form evaluation needs an extra point and calculates actual sampled flatness', () => {
  const plan = defaultPlan();
  for (const position of [xyz(0,0,0), xyz(80,0,0), xyz(0,80,0)]) observeTouch(plan, sample(position));
  const first = plan.measuredFeatures[0].id;
  const row = { id: 'check:flat', name: 'Deck flatness', type: 'flatness', first, upper: .001 };
  assert.match(evaluateCharacteristic(plan, null, row).issue, /distinct surface points/);
  observeTouch(plan, sample(xyz(80,80,.08)));
  finishMeasuredFeature(plan);
  const measured = evaluateCharacteristic(plan, null, row);
  near(measured.values[0].value, .04 / inch);
  assert.equal(measured.pass, false);
});

test('fitted diameters use inches and two-point size uses opposing sampled contacts', () => {
  const plan = defaultPlan();
  for (let i = 0; i < 8; i++) {
    const theta = i * Math.PI / 4;
    const x = Math.cos(theta), y = Math.sin(theta);
    observeTouch(plan, sample(xyz(x * inch, y * inch, 12), xyz(x,y,0)));
  }
  const [feature] = plan.measuredFeatures;
  const row = { id: 'check:bore', name: 'Bore diameter', type: 'diameter', first: feature.id, nominal: 2, lower: -.01, upper: .01 };
  assert.equal(characteristicFeatures(plan).get(feature.id).type, 'circle');
  const result = evaluateCharacteristic(plan, null, row);
  near(result.values[0].value, 2);
  assert.equal(result.pass, true);
  const extrema = evaluateCharacteristic(plan, null, { ...row, type: 'two-diameter' });
  assert.equal(extrema.values.length, 2);
  extrema.values.forEach(item => near(item.value, 2));
});

test('characteristics survive plan saves and circular result links return no numerical result', () => {
  const plan = defaultPlan();
  plan.characteristics = [
    { id: 'check:input', name: 'Signed reading', type: 'result', input: -.5, operation: 'manual', unit: 'in' },
    { id: 'check:absolute', name: 'Absolute reading', type: 'result', operation: 'absolute', inputs: ['check:input'] },
    { id: 'check:mean', name: 'Average reading', type: 'average', inputs: ['check:input', 'check:absolute'] },
  ];
  const reopened = savedPlan(JSON.parse(JSON.stringify(plan)));
  assert.deepEqual(reopened.characteristics, plan.characteristics);
  near(evaluateCharacteristic(reopened, null, reopened.characteristics[1]).values[0].value, .5);
  near(evaluateCharacteristic(reopened, null, reopened.characteristics[2]).values[0].value, 0);
  reopened.characteristics[0] = { ...reopened.characteristics[0], operation: 'absolute', inputs: ['check:mean'] };
  assert.ok(evaluateCharacteristic(reopened, null, reopened.characteristics[2]).issue);
  assert.ok(characteristicSpecs['curve-length'].unavailable);
});

test('old CMM coordinate nominals convert on load without changing aligned values', () => {
  const data = { name: 'Old coordinates', characteristics: [
    { id: 'check:y', type: 'y', name: 'Machine Y', alignment: 'machine', nominal: 20, upper: .005 },
    { id: 'check:z', type: 'z', name: 'Aligned Z', alignment: 'base', nominal: 2 },
  ] };
  const plan = savedPlan(data);
  near(plan.characteristics[0].nominal, 20 - cmmOrigin.y / inch);
  assert.equal(plan.characteristics[0].upper, .005);
  assert.equal(plan.characteristics[1].nominal, 2);
  assert.deepEqual(savedPlan(plan).characteristics, plan.characteristics);
});
