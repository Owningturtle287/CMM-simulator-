import { compatibleTouch, featureAnalysis, featureTypes, provisionalCircle, serialFeature } from './feature-fit.js';

const cache = new WeakMap();
const pointList = (plan, record) => record.points.map(index => plan.surfacePoints?.[index]).filter(Boolean);

export function fitFeature(plan, record) {
  if (!cache.has(record)) {
    const samples = pointList(plan,record);
    const fit = featureAnalysis(samples);
    const prior = fit ? null : provisionalCircle(samples);
    cache.set(record, fit ?? (prior && { ...prior, provisional:true }));
  }
  return cache.get(record);
}

export function featureName(plan, record) {
  if (record.name) return record.name;
  const fit = fitFeature(plan, record);
  const name = featureTypes[fit?.type]?.name ?? 'Unclassified touches';
  const count = plan.measuredFeatures.slice(0,plan.measuredFeatures.indexOf(record))
    .filter(entry=>fitFeature(plan,entry)?.type===fit?.type).length+1;
  return `${name} ${count}`;
}

export function measuredDatums(plan) {
  return (plan.measuredFeatures ?? []).flatMap(record=>{
    const fit = fitFeature(plan, record);
    if (!fit || fit.provisional) return [];
    return [{ ...serialFeature(fit), id:record.id, name:featureName(plan,record), fixture:fit.measured[0].fixture }];
  });
}

function samePlacement(a,b) {
  const left = a?.fixture, right = b?.fixture;
  return Boolean(left && right && left.name === right.name && left.x === right.x && left.y === right.y);
}

function advanceFeature(plan, index) {
  const records = plan.measuredFeatures ?? [];
  const point = plan.surfacePoints[index];
  const active = records.at(-1);
  const started = active && plan.surfacePoints[active.points[0]];
  const fit = active && fitFeature(plan,active);
  if (!active || active.closed || !samePlacement(started,point) || !compatibleTouch(fit,point)) {
    if (active && !active.closed) finishMeasuredFeature(plan);
    const entry = { id:'datum:'+crypto.randomUUID(), points:[index], closed:false };
    plan.measuredFeatures = [...(plan.measuredFeatures??[]),entry];
    return entry;
  }
  const entry = { ...active, points:[...active.points,index] };
  plan.measuredFeatures = [...records.slice(0,-1),entry];
  return entry;
}

export function observeTouch(plan, point) {
  plan.surfacePoints = [...(plan.surfacePoints??[]),point];
  return advanceFeature(plan,plan.surfacePoints.length-1);
}

export function finishMeasuredFeature(plan) {
  const active = plan.measuredFeatures?.at(-1);
  if (!active || active.closed) return false;
  const fit = fitFeature(plan,active);
  const next = { ...active, closed:true };
  // Hold the type and its display name when switching surfaces or assigning it to a datum.
  if (!next.name && fit) next.name = featureName(plan,active);
  plan.measuredFeatures = [...plan.measuredFeatures.slice(0,-1),next];
  return true;
}

export function editMeasuredFeature(plan, id, changes) {
  const record = plan.measuredFeatures?.find(entry=>entry.id===id);
  if (!record) return false;
  const next={ ...record,...changes };
  if (cache.has(record)) cache.set(next,cache.get(record));
  plan.measuredFeatures=plan.measuredFeatures.map(entry=>entry===record?next:entry);
  return true;
}

const settings = new Set(['x','y','z','a1','a2','diameter','length','width','start','small','large','included']);
function savedValues(source, nonnegative=false) {
  if (!source || typeof source!=='object') return {};
  return Object.fromEntries(Object.entries(source).filter(([key,value])=>settings.has(key)&&Number.isFinite(value)&&(!nonnegative||value>=0)));
}

export function restoreMeasuredFeatures(plan, raw) {
  if (!Array.isArray(raw)) {
    if (!plan.surfacePoints?.length) return;
    for(let index=0;index<plan.surfacePoints.length;index++) advanceFeature(plan,index);
    finishMeasuredFeature(plan);
    return;
  }
  const seen = new Set(), ids = new Set(), records = [];
  for(const row of raw){
    if (!row || !/^datum:[a-z0-9-]+$/.test(row.id) || ids.has(row.id) || !Array.isArray(row.points)) continue;
    const indexes = row.points.filter(index=>Number.isInteger(index)&&plan.surfacePoints?.[index]&&!seen.has(index));
    const vector = (point) => point && [point.x, point.y, point.z].every(Number.isFinite);
    const strategy = Array.isArray(row.strategy) ? row.strategy.filter(sample =>
      vector(sample) && vector(sample.normal) && vector(sample.approach) &&
      typeof sample.fixture?.name === 'string' && Number.isFinite(sample.fixture.x) && Number.isFinite(sample.fixture.y)) : [];
    if (!indexes.length && !strategy.length) continue;
    const points = [...new Set(indexes)].filter(index=>samePlacement(plan.surfacePoints[indexes[0]],plan.surfacePoints[index]));
    points.forEach(index=>seen.add(index));
    ids.add(row.id);
    const reference = row.reference==='base'?'base':'machine';
    records.push({id:row.id, points, closed:row.closed===true || !points.length, ...(strategy.length ? { strategy } : {}), name:typeof row.name==='string'?row.name.trim().slice(0,64):'',
      comment:typeof row.comment==='string'?row.comment.slice(0,640):'', reference,
      nominal:savedValues(row.nominal), tolerances:savedValues(row.tolerances,true),
      clearance: /^[+-][XYZ]$/.test(row.clearance) ? row.clearance : '',
    });
  }
  if (records.length) plan.measuredFeatures=records;
}

export function featureContacts(plan, record) {
  return record.strategy?.length ? record.strategy : pointList(plan, record);
}

const fields = ['first', 'second', 'datum1', 'datum2', 'datum3'];

function compactTouches(plan, removed) {
  if (!removed.size) return;
  const indices = new Map();
  plan.surfacePoints = (plan.surfacePoints ?? []).filter((_, index) => {
    if (removed.has(index)) return false;
    indices.set(index, indices.size);
    return true;
  });
  plan.measuredFeatures = (plan.measuredFeatures ?? []).map(record => ({
    ...record, points: record.points.filter(index => indices.has(index)).map(index => indices.get(index)),
  }));
  const reference = (id) => {
    if (typeof id !== 'string' || !id.startsWith('touch:')) return id;
    const index = indices.get(Number(id.slice(6)));
    return index === undefined ? undefined : 'touch:' + index;
  };
  plan.characteristics = (plan.characteristics ?? []).map(row => {
    const next = { ...row };
    for (const key of fields) if (key in row) next[key] = reference(row[key]);
    if (row.members) next.members = row.members.map(reference).filter(Boolean);
    return next;
  });
}

function forgetDatum(plan, id) {
  if (!plan.alignment) return;
  const slots = ['spatial', 'planar', 'x', 'y', 'z'].filter(key => plan.alignment[key] === id);
  if (slots.length) {
    plan.alignment = { ...plan.alignment, measured: null };
    for (const key of slots) plan.alignment[key] = '';
  }
}

export function undoLastTouch(plan, index = (plan.surfacePoints?.length ?? 0) - 1) {
  const point = plan.surfacePoints?.[index];
  if (!point) return null;
  const owner = plan.measuredFeatures?.find(record => record.points.includes(index));
  compactTouches(plan, new Set([index]));
  if (owner && owner.points.length === 1 && !owner.strategy?.length) {
    plan.measuredFeatures = plan.measuredFeatures.filter(record => record.id !== owner.id);
    forgetDatum(plan, owner.id);
  } else if (owner && plan.alignment && Object.values(plan.alignment).includes(owner.id)) {
    plan.alignment = { ...plan.alignment, measured: null };
  }
  return point;
}

export function deleteFeature(plan, id, keepStrategy = false) {
  const record = plan.measuredFeatures?.find(entry => entry.id === id);
  if (!record) return [];
  const points = pointList(plan, record);
  plan.measuredFeatures = plan.measuredFeatures.flatMap(entry => {
    if (entry !== record) return [entry];
    return keepStrategy
      ? [{ ...entry, name: featureName(plan, entry), points: [], closed: true, strategy: featureContacts(plan, entry) }]
      : [];
  });
  compactTouches(plan, new Set(record.points));
  if (!keepStrategy) forgetDatum(plan, id);
  else if (plan.alignment && Object.values(plan.alignment).includes(id)) plan.alignment = { ...plan.alignment, measured: null };
  return points;
}

export function duplicateFeature(plan, id) {
  const record = plan.measuredFeatures?.find(entry => entry.id === id);
  if (!record) return;
  const name = featureName(plan, record).slice(0, 59) + ' copy';
  finishMeasuredFeature(plan);
  plan.measuredFeatures = [...plan.measuredFeatures, {
    ...record, id: 'datum:' + crypto.randomUUID(), name,
    closed: true, points: [], strategy: featureContacts(plan, record),
  }];
}

export function replaceActuals(plan, id, samples) {
  const record = plan.measuredFeatures?.find(entry => entry.id === id);
  if (!record || !samples.length) return;
  const old = pointList(plan, record);
  const points = (plan.surfacePoints ?? []).slice();
  const indices = samples.map((sample, i) => {
    const index = record.points[i] ?? points.length;
    points[index] = sample;
    return index;
  });
  plan.surfacePoints = points;
  plan.measuredFeatures = plan.measuredFeatures.map(entry => entry === record
    ? { ...record, points: indices, strategy: record.strategy ?? old, closed: true }
    : entry);
  if (record.points.length > indices.length) compactTouches(plan, new Set(record.points.slice(indices.length)));
  if (plan.alignment && Object.values(plan.alignment).includes(id) && plan.alignment.automatic && !plan.alignment.manual) {
    plan.alignment = { ...plan.alignment, measured: null };
  }
  return old;
}
