import { Vector3 } from 'three';
import { cadClearanceBox, clearanceSpan, planClearance } from './clearance-box.js';
import { featureContacts, replaceActuals } from './measured-features.js';
import { axisTravel, ports, probingRate } from './machine.js';
import { vector } from './datum-features.js';

export function removePointLogEntries(machine, points) {
  if (!points.length) return;
  const removed = new Set(points);
  machine.points = machine.points.filter(point => !removed.has(point));
}

export function replayFeatures(machine, plan, records, onComplete = () => {}) {
  if (!machine.canStart()) return null;
  const refuse = message => { machine.report(message); return null; };
  if (!records.length) return refuse('This item has no recorded probing strategy.');
  if (machine.mode !== 'AUTO' || !machine.loaded || !machine.speed) {
    return refuse('Select AUTO, mount the recorded stylus, and set a speed above 0%.');
  }
  if (machine.workContact || machine.dock) return refuse('Jog clear of the part or rack before executing.');
  const { part, tipOffset } = machine;
  if (!part) return refuse('Place the recorded workpiece on the granite first.');
  const clearance = planClearance(plan, machine);
  const box = clearance.box ?? (!clearance.issue && cadClearanceBox(part, plan.clearance));
  if (!box) return refuse(clearance.issue || 'Set the six clearance faces before executing.');

  const above = new Vector3(0, 0, 1);
  const ruby = ports[machine.loaded - 1].diameter / 2;
  const toHead = ({ x, y, z }) => ({ x, y, z: z - tipOffset });
  const inside = point => {
    const span = clearanceSpan(box, point, tipOffset);
    return span && point.x >= 0 && point.x <= axisTravel.x && point.y >= 0 && point.y <= axisTravel.y &&
      point.z >= span.min - 1e-8 && point.z <= span.max + 1e-8;
  };
  const pending = [];
  const byFeature = records.map(record => ({ id: record.id, samples: [] }));
  const execution = { motion: null, activeId: records[0].id, complete: false };
  const steps = [];
  for (const [recordIndex, record] of records.entries()) {
    const contacts = featureContacts(plan, record);
    if (!contacts.length) return refuse('This feature has no recorded probing strategy.');
    for (const [index, contact] of contacts.entries()) {
      const { fixture, tool } = contact;
      if (!fixture || fixture.name !== part.design.name || fixture.x !== part.x || fixture.y !== part.y) {
        return refuse('Place the original workpiece at its recorded position to execute this feature.');
      }
      if (tool && tool !== machine.loaded) return refuse(`Mount the stylus system recorded for this feature (slot ${tool}).`);
      const normal = vector(contact.normal).normalize();
      const approach = contact.approach ? vector(contact.approach).normalize() : normal.clone().negate();
      const incidence = -approach.dot(normal);
      if (incidence < .15) return refuse(`Touch ${index + 1} has no usable probing direction.`);
      const tangent = vector(contact).addScaledVector(normal, ruby).addScaledVector(above, -ruby);
      const start = tangent.clone().addScaledVector(approach, -2);
      const end = tangent.clone().addScaledVector(approach, machine.triggerDeflection / incidence + .15);
      if (!inside(start) || !inside(end)) {
        return refuse(`Touch ${index + 1} needs room for the approach and sensing stroke inside the clearance box.`);
      }
      const top = clearanceSpan(box, start, tipOffset).max;
      const safe = toHead({ x: start.x, y: start.y, z: top });
      steps.push(
        { goal: safe, label: `Positioning for touch ${index + 1}`, action: () => { execution.activeId = record.id; } },
        { goal: toHead(start), label: `Approaching touch ${index + 1}` },
        { goal: toHead(end), label: `Probing touch ${index + 1}`, rate: probingRate, partProbe: true, dwell: .1,
          action: () => {
            const measured = machine.saveSurfacePoint('Inspection');
            pending.push(measured);
            byFeature[recordIndex].samples.push(measured);
          } },
        { goal: toHead(start), label: 'Backing away along the approach' },
        { goal: safe, label: 'Retracting to clearance' },
      );
    }
  }
  // Enter at the top face before lowering to the first recorded approach.
  if (machine.position.z < steps[0].goal.z) {
    steps.unshift({ goal: { z: steps[0].goal.z }, label: 'Raising to clearance' });
  }
  steps.at(-1).action = () => {
    const old = byFeature.flatMap(({ id, samples }) => replaceActuals(plan, id, samples) ?? []);
    removePointLogEntries(machine, old);
    execution.complete = true;
    onComplete();
  };
  machine.startPlan(steps, 'Recorded probing complete.');
  execution.motion = machine.plan;
  execution.discard = () => removePointLogEntries(machine, pending);
  return execution;
}
