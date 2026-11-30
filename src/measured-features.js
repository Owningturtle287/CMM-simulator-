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
  if (!plan.surfacePoints?.length) return;
  if (!Array.isArray(raw)) {
    for(let index=0;index<plan.surfacePoints.length;index++) advanceFeature(plan,index);
    finishMeasuredFeature(plan);
    return;
  }
  const seen = new Set(), ids = new Set(), records = [];
  for(const row of raw){
    if (!row || !/^datum:[a-z0-9-]+$/.test(row.id) || ids.has(row.id) || !Array.isArray(row.points)) continue;
    const indexes = row.points.filter(index=>Number.isInteger(index)&&plan.surfacePoints[index]&&!seen.has(index));
    if (!indexes.length) continue;
    const points = [...new Set(indexes)].filter(index=>samePlacement(plan.surfacePoints[indexes[0]],plan.surfacePoints[index]));
    points.forEach(index=>seen.add(index));
    ids.add(row.id);
    const reference = row.reference==='base'?'base':'machine';
    records.push({id:row.id, points, closed:row.closed===true, name:typeof row.name==='string'?row.name.trim().slice(0,64):'',
      comment:typeof row.comment==='string'?row.comment.slice(0,640):'', reference,
      nominal:savedValues(row.nominal), tolerances:savedValues(row.tolerances,true),
      clearance: /^[+-][XYZ]$/.test(row.clearance) ? row.clearance : '',
    });
  }
  if (records.length) plan.measuredFeatures=records;
}
