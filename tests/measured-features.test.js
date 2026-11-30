import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { alignedPoint, defaultAlignment, planFrame } from '../src/alignment.js';
import { featureAnalysis, featureStatistics, planeRectangle } from '../src/feature-fit.js';
import { defaultPlan, savedPlan } from '../src/inspection.js';
import { featureName, finishMeasuredFeature, fitFeature, measuredDatums, observeTouch } from '../src/measured-features.js';

const part = { x:450, y:655, design:{name:'Workpiece'} };
const fixture={x:part.x,y:part.y,name:part.design.name};
const axis=new Vector3(.15,-.2,.96824583655).normalize();
const center=new Vector3(452,653,35);
const u=new Vector3(0,1,0).cross(axis).normalize(), v=axis.clone().cross(u);
const touch=(p,n)=>({x:p.x,y:p.y,z:p.z,normal:{x:n.x,y:n.y,z:n.z},approach:{x:-n.x,y:-n.y,z:-n.z},fixture,kind:'Measurement'});
const near=(actual,expected,tolerance=.00001)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} vs ${expected}`);
const ring=(height,slope=0,noise=0)=>[0,120,240].map((degrees,i)=>{
  const angle=degrees*Math.PI/180;
  const radial=u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v,Math.sin(angle));
  return touch(center.clone().addScaledVector(axis,height).addScaledVector(radial,8+height*slope+(i===0?noise:0)),
    radial.clone().addScaledVector(axis,-slope).normalize());
});
const planePoints=(shift=0)=>[[0,0],[24,0],[0,16],[24,16]].map(([x,y],i)=>touch(
  new Vector3(430+x,630+y,38+(i===3?shift:0)),new Vector3(0,0,1),
));

test('a plane needs three located touches and a fourth produces its signed form',()=>{
  const samples=planePoints(.04);
  assert.equal(featureAnalysis(samples.slice(0,1)).type,'point');
  assert.equal(featureAnalysis(samples.slice(0,2)).type,'line');
  const triangle=featureAnalysis(samples.slice(0,3));
  assert.equal(triangle.type,'plane');
  assert.equal(featureStatistics(triangle),null);
  const full=featureAnalysis(samples);
  assert.equal(full.type,'plane');
  assert.equal(full.count,4);
  const {form,min,max,sigma,minPoint,maxPoint}=featureStatistics(full);
  near(form,.02,.0001);
  near(form,max-min);
  assert.ok(sigma>0&&minPoint!==maxPoint);
  assert.equal(featureStatistics(featureAnalysis([...samples.slice(0,3),samples[0]])),null);
  const perfect=featureAnalysis(planePoints());
  const rectangle=planeRectangle(perfect.measured,perfect.center,new Vector3(1,0,0),new Vector3(0,1,0));
  near(rectangle.length,24);
  near(rectangle.width,16);
  near(rectangle.angle,0);
});

test('tilted cylinder and cone fits use two levels and give form only at seven points',()=>{
  for(const slope of [0,.27,-.27]){
    const samples=[...ring(-6,slope),...ring(6,slope)];
    assert.equal(featureAnalysis(samples.slice(0,3)).type,'circle');
    const fit=featureAnalysis(samples);
    assert.ok(fit);
    assert.equal(fit.type,slope===0?'cylinder':'cone');
    near(fit.axis.dot(axis),1);
    near(fit.radius,8,.0005);
    near(fit.slope,slope,.0005);
    assert.equal(featureStatistics(fit),null);
    const radial=u.clone().multiplyScalar(Math.cos(Math.PI/3)).addScaledVector(v,Math.sin(Math.PI/3));
    const final=touch(center.clone().addScaledVector(axis,5).addScaledVector(radial,8+slope*5+.02),
      radial.clone().addScaledVector(axis,-slope).normalize());
    const noisy=featureAnalysis([...samples,final]);
    assert.equal(noisy.type,fit.type);
    assert.ok(featureStatistics(noisy).form>.006);
  }
  const partial=[...ring(0),ring(0)[0],ring(0)[1],ring(0)[2]];
  assert.equal(featureAnalysis(partial).type,'circle');
});

test('a second level promotes the same feature, and a different surface starts a new one',()=>{
  const plan=defaultPlan();
  const samples=[...ring(-6,.16),...ring(6,.16)];
  samples.slice(0,4).forEach(point=>observeTouch(plan,point));
  const id=plan.measuredFeatures[0].id;
  assert.equal(fitFeature(plan,plan.measuredFeatures[0]).provisional,true);
  samples.slice(4).forEach(point=>observeTouch(plan,point));
  assert.equal(plan.measuredFeatures.length,1);
  assert.equal(plan.measuredFeatures[0].id,id);
  assert.equal(featureName(plan,plan.measuredFeatures[0]),'Cone 1');
  observeTouch(plan,planePoints()[0]);
  assert.equal(plan.measuredFeatures.length,2);
  assert.equal(plan.measuredFeatures[0].closed,true);
  assert.equal(finishMeasuredFeature(plan),true);
  assert.equal(finishMeasuredFeature(plan),false);
  assert.equal(savedPlan(JSON.parse(JSON.stringify(plan))).measuredFeatures[0].id,id);
});

test('measured plane and points can be assigned directly as base-alignment datums',()=>{
  const plan=defaultPlan();
  planePoints().forEach(point=>observeTouch(plan,point));
  finishMeasuredFeature(plan);
  const flat=plan.measuredFeatures[0].id;
  observeTouch(plan,planePoints()[0]);
  const origin=plan.measuredFeatures[1].id;
  plan.alignment={ ...defaultAlignment(),spatial:flat,spatialAxis:'+Z',x:origin,y:origin,z:flat };
  assert.deepEqual(measuredDatums(plan).map(item=>item.type),['plane','point']);
  const frame=planFrame(plan,part);
  const local=alignedPoint(planePoints()[1],frame);
  near(local.x,24);
  near(local.y,0);
  near(local.z,0);
});
