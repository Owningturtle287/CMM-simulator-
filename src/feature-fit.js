import { Vector3 } from 'three';
import { circleFit, coordinates, directions, fitDatum, solveLinearSystem, vector } from './datum-features.js';

export const featureTypes = {
  point: { name: 'Point', glyph: 'target', minimum: 1 },
  line: { name: 'Line', glyph: 'datumLine', minimum: 2 },
  plane: { name: 'Plane', glyph: 'datumPlane', minimum: 3 },
  circle: { name: 'Circle', glyph: 'datumCircle', minimum: 3 },
  cylinder: { name: 'Cylinder', glyph: 'datumCylinder', minimum: 6 },
  cone: { name: 'Cone', glyph: 'datumCone', minimum: 6 },
};

const epsilon = 1e-8;
const rad = 180 / Math.PI;
const dot = (a, b) => a.dot(b);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const unit = (i) => new Vector3().setComponent(i, 1);

function centroid(points) {
  return points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
}
function dominant(axis) {
  return [0, 1, 2].reduce((best, i) => Math.abs(axis.getComponent(i)) > Math.abs(axis.getComponent(best)) ? i : best, 0);
}
function canonical(axis) {
  if (axis.getComponent(dominant(axis)) < 0) axis.negate();
  return axis;
}
function perpendicular(axis) {
  return unit((dominant(axis) + 1) % 3).cross(axis).normalize();
}
function projected(offset, axis) {
  return offset.clone().addScaledVector(axis, -dot(offset, axis));
}
function normalsOf(samples) {
  return samples.map(point => vector(point.normal).normalize());
}
function distinctSamples(samples) {
  const selected = [];
  for (const [index, sample] of samples.entries()) {
    const p = vector(sample);
    if (selected.some(item => item.point.distanceToSquared(p) < .008 ** 2)) continue;
    selected.push({ sample, point: p, index });
  }
  return selected;
}

function orientationCoverage(radials, threshold = 1.5 * Math.PI) {
  if (radials.length < 3) return false;
  const reference = radials[0].clone().normalize();
  const direction = radials.reduce((best, radial) => {
    const cross = reference.clone().cross(radial);
    return cross.lengthSq() > best.lengthSq() ? cross : best;
  }, new Vector3()).normalize();
  if (!direction.lengthSq()) return false;
  const v = direction.cross(reference);
  const angles = radials.map(point => Math.atan2(dot(point,v), dot(point,reference))).sort((a,b)=>a-b);
  let gap = angles[0] + 2 * Math.PI - angles.at(-1);
  for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i-1]);
  return gap < threshold;
}

function optimise(params, error) {
  let current = params, residuals = error(current);
  const energy = (values) => values.reduce((sum, item) => sum + item*item, 0);
  let loss = energy(residuals), damping = .000001;
  for (let turn = 0; turn < 36; turn++) {
    if (loss < 1e-18) break;
    const jac = current.map((entry, i) => {
      const precision = 1e-5 * Math.max(Math.abs(entry), 1);
      const positive = [...current], negative = [...current];
      positive[i] += precision;
      negative[i] -= precision;
      const plus = error(positive), minus = error(negative);
      return plus.map((value, j) => (value-minus[j])/(2*precision));
    });
    const lhs = jac.map((column, i) => jac.map((other, j) => (
      column.reduce((sum, v, k) => sum + v*other[k], 0) + (i === j ? damping : 0)
    )));
    const rhs = jac.map(column => column.reduce((sum,v,k)=>sum-v*residuals[k],0));
    const delta = solveLinearSystem(lhs, rhs);
    if (!delta) break;
    const next = current.map((value,i)=>value+delta[i]);
    const result = error(next), value = energy(result);
    if (!Number.isFinite(value) || value >= loss) { damping *= 10; continue; }
    const change = loss - value;
    current = next;
    loss = value;
    residuals = result;
    damping = Math.max(1e-9, damping/3);
    if (change < 1e-14) break;
  }
  return { params: current, residuals, loss };
}

function tubeSeed(points, normals, candidate, useSlope) {
  const axis = canonical(candidate.clone().normalize());
  const u = perpendicular(axis), v = axis.clone().cross(u);
  const scale = Math.max(1, ...points.map(point=>point.length()));
  // A dimensionless fit keeps radial and angular parameters at similar scales.
  const scaled = points.map(point => point.clone().divideScalar(scale));
  const circle = circleFit(scaled, axis);
  if (!circle || circle.radius > 12 || circle.radius < epsilon) return null;
  const heights = scaled.map(point=>dot(point,axis));
  const distances = scaled.map(point=>projected(point.clone().sub(circle.offset),axis).length());
  const initialSlope = heights.reduce((sum,h,i)=>sum + h*distances[i],0) / (heights.reduce((sum,h)=>sum+h*h,0) || 1);
  const params = [dot(circle.offset,u), dot(circle.offset,v), 0, 0, mean(distances)];
  if (useSlope) params.push(initialSlope);
  const transform = ([x,y,p,q,r,slope=0]) => ({
    center: u.clone().multiplyScalar(x).addScaledVector(v,y),
    axis: axis.clone().addScaledVector(u,p).addScaledVector(v,q).normalize(), radius:r, slope,
  });
  const error = (current) => {
    const model = transform(current);
    return scaled.map(point => tubeResidual(point.clone().sub(model.center), model));
  };
  const fit = optimise(params,error);
  const model = transform(fit.params);
  model.radius *= scale;
  model.center.multiplyScalar(scale);
  model.residuals = fit.residuals.map(value=>value*scale);
  if (model.radius < .02 || model.radius > scale*6 || Math.abs(model.slope) > 5) return null;
  const sections = points.map((point,i) => {
    const offset = point.clone().sub(model.center);
    const h = dot(offset,model.axis);
    return { h, radial: projected(offset,model.axis), normal: normals[i] };
  }).sort((a,b)=>a.h-b.h);
  const split = Math.floor(sections.length/2), sectionsByLevel = [sections.slice(0,split), sections.slice(split)];
  if (sections.at(-1).h - sections[0].h < .25 ||
      mean(sectionsByLevel[1].map(item=>item.h))-mean(sectionsByLevel[0].map(item=>item.h)) < .16 ||
      sectionsByLevel.some(level=>!orientationCoverage(level.map(item=>item.radial)))) return null;
  const travel = sections.map(({radial,normal}) => dot(
    radial.clone().normalize().addScaledVector(model.axis,-model.slope).normalize(), normal,
  ));
  const polarity = Math.sign(mean(travel)) || 1;
  const expectedAxialNormal = -model.slope / Math.hypot(1,model.slope);
  const enough = travel.every((value,index) => value*polarity > .94 &&
    Math.abs(dot(sections[index].normal,model.axis)*polarity-expectedAxialNormal)<.12);
  const range = [sections[0].h,sections.at(-1).h];
  if (!enough || range.some(h=>model.radius+h*model.slope <= 0)) return null;
  if (Math.max(...model.residuals.map(Math.abs)) > Math.max(.24, Math.min(.5, model.radius*.012))) return null;
  return { ...model, polarity, range };
}

function tubeResidual(offset, model) {
  const height = dot(offset,model.axis);
  return (projected(offset,model.axis).length()-model.radius-model.slope*height)/Math.hypot(1,model.slope);
}

function fitTube(points, normals) {
  const center = centroid(points), offsets=points.map(point=>point.clone().sub(center));
  const normalCenter = centroid(normals);
  const candidates = [
    directions(normals)[0].axis,
    directions(normals.map(normal=>normal.clone().sub(normalCenter)))[0].axis,
    ...[0,1,2].map(unit),
  ];
  const unique = candidates.filter((axis,index)=>!candidates.slice(0,index).some(other=>Math.abs(dot(axis,other))>.9998));
  const best = (taper) => unique.map(axis=>tubeSeed(offsets,normals,axis,taper)).filter(Boolean)
    .sort((a,b)=>a.residuals.reduce((sum,n)=>sum+n*n,0)-b.residuals.reduce((sum,n)=>sum+n*n,0))[0];
  const cylinder = best(false), cone = best(true);
  if (!cone && !cylinder) return null;
  const span = cone ? cone.range[1]-cone.range[0] : 0;
  const significant = cone && Math.abs(cone.slope) > .002 &&
    Math.abs(cone.slope)*span > Math.max(.018, Math.hypot(...cone.residuals)/Math.sqrt(points.length)*3);
  const useCone = significant && (!cylinder || Math.hypot(...cone.residuals) < Math.hypot(...cylinder.residuals)*.72);
  const fit = useCone ? cone : cylinder;
  if (!fit) return null;
  return { ...fit, center:center.add(fit.center), type:useCone?'cone':'cylinder' };
}

function fitCircle(points, normals, samples) {
  const fit = fitDatum('circle',samples);
  if (!fit) return null;
  const center = vector(fit.origin), axis = canonical(vector(fit.axis));
  const offsets = points.map(point=>point.clone().sub(center));
  if (offsets.some(offset=>Math.abs(dot(offset,axis)) > .16)) return null;
  const radials = offsets.map(offset=>projected(offset,axis));
  if (!orientationCoverage(radials)) return null;
  const align = radials.map((point,i)=>dot(point.clone().normalize(),projected(normals[i],axis).normalize()));
  const polarity = Math.sign(mean(align)) || 1;
  if (align.some(value=>value*polarity < .83) || normals.some(normal=>Math.abs(dot(normal,axis))>.97)) return null;
  const radii = radials.map(point=>point.length());
  const residuals = radii.map(r=>r-fit.radius);
  if (Math.max(...residuals.map(Math.abs)) > .25) return null;
  return { type:'circle', center, axis, radius:fit.radius, polarity, residuals, range:[0,0] };
}

export function featureAnalysis(samples) {
  const unique = distinctSamples(samples);
  if (!unique.length) return null;
  const measured = unique.map(item=>item.sample), points=unique.map(item=>item.point), normals=normalsOf(measured);
  const first = points[0], count = points.length;
  if (count === 1) return { type:'point', center:first, axis:normals[0], count, measured, unique };
  const normal = centroid(normals).normalize();
  if (normals.every(direction=>dot(direction,normal) > .9995)) {
    const plane = count >= 3 && fitDatum('plane',measured);
    if (plane) {
      const axis = vector(plane.axis);
      const center = vector(plane.origin);
      const residuals=points.map(point=>dot(point.clone().sub(center),axis));
      if (Math.abs(dot(axis,normal)) > .94 && Math.max(...residuals.map(Math.abs)) <= .28)
        return { type:'plane', center, axis, residuals, count, measured, unique };
    }
    const line = fitDatum('line',measured);
    if (line) {
      const center=vector(line.origin), axis=vector(line.axis);
      const residuals=points.map(point=>projected(point.clone().sub(center),axis).length());
      if (Math.max(...residuals) <= .2) return { type:'line', center, axis, residuals, count, measured, unique };
    }
  }
  if (count >= 6) {
    const tube = fitTube(points,normals);
    if (tube) return { ...tube, count, measured, unique };
  }
  if (count >= 3) {
    const circle = fitCircle(points,normals,measured);
    if (circle) return { ...circle, count, measured, unique };
  }
  return null;
}

export function compatibleTouch(fit, point) {
  if (!fit || fit.type === 'point') return true;
  const offset = vector(point).sub(fit.center), normal=vector(point.normal).normalize();
  if (fit.type === 'plane' || fit.type === 'line') {
    const direction = fit.type === 'plane' ? fit.axis : vector(fit.measured[0].normal).normalize();
    return Math.abs(dot(offset,direction)) <= .45 && dot(direction,normal) > .985;
  }
  const radial = projected(offset,fit.axis), axial = dot(offset,fit.axis);
  const component = dot(radial.clone().normalize(),normal);
  if (component*fit.polarity < .76) return false;
  const expectedSlope = fit.type === 'circle' ? -dot(normal,fit.axis)/component : fit.slope;
  return Math.abs(radial.length() - fit.radius - axial*expectedSlope) < .48;
}

export function provisionalCircle(samples) {
  // Three contacts on one level can still be a circle while a second level is being taught.
  if (samples.length < 4) return null;
  const fit = featureAnalysis(samples.slice(0,3));
  if (fit?.type !== 'circle') return null;
  const near = samples.filter(point=>Math.abs(dot(vector(point).sub(fit.center),fit.axis))<.16);
  return near.length < samples.length ? featureAnalysis(near) : null;
}

export function featureStatistics(fit) {
  if (!fit?.residuals || fit.count <= featureTypes[fit.type].minimum) return null;
  const residuals = fit.residuals;
  let min=0,max=0;
  for (let i=1;i<residuals.length;i++) {
    if (residuals[i]<residuals[min]) min=i;
    if (residuals[i]>residuals[max]) max=i;
  }
  const average=mean(residuals);
  const sigma=Math.sqrt(residuals.reduce((sum,value)=>sum+(value-average)**2,0)/(residuals.length-1));
  return { sigma, form:residuals[max]-residuals[min], min:residuals[min], max:residuals[max],
    minPoint:fit.unique[min].index+1, maxPoint:fit.unique[max].index+1 };
}

export function planarAxes(axis, reference = unit((dominant(axis)+1)%3)) {
  let u = projected(reference,axis).normalize();
  if (!u.lengthSq()) u=perpendicular(axis);
  return [u,axis.clone().cross(u)];
}

export function planeRectangle(points, center, u, v) {
  const set=points.map(point=>{ const d=vector(point).sub(center); return [dot(d,u),dot(d,v)]; });
  const order=[...set].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const half=values=>{
    const hull=[];
    for (const point of values) {
      while(hull.length>=2&&cross(hull.at(-2),hull.at(-1),point)<=1e-10)hull.pop();
      hull.push(point);
    }
    return hull.slice(0,-1);
  };
  const hull=[...half(order),...half(order.reverse())];
  let best;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length];
    let angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
    angle=((angle+Math.PI)% (Math.PI/2)+Math.PI/2)%(Math.PI/2);
    const c=Math.cos(angle),s=Math.sin(angle);
    const x=hull.map(([p,q])=>p*c+q*s),y=hull.map(([p,q])=>q*c-p*s);
    const minX=Math.min(...x), maxX=Math.max(...x), minY=Math.min(...y), maxY=Math.max(...y);
    const length=maxX-minX,width=maxY-minY, area=length*width;
    if (!best || area<best.area-1e-6 || Math.abs(area-best.area)<1e-6 && angle<best.angle)
      best={length,width,angle,area,hull:[[minX,minY],[maxX,minY],[maxX,maxY],[minX,maxY]]
        .map(([p,q])=>[p*c-q*s,p*s+q*c])};
  }
  return best;
}

export function angleReadout(axis) {
  const number=dominant(axis), main='XYZ'[number], sign=axis.getComponent(number)<0?'-':'+';
  const other=[0,1,2].filter(i=>i!==number).reverse();
  const height=Math.abs(axis.getComponent(number));
  return { axis:sign+main, a1:{label:'A1 '+ 'XYZ'[other[0]]+'/'+main,value:rad*Math.atan2(axis.getComponent(other[0]),height)},
    a2:{label:'A2 '+'XYZ'[other[1]]+'/'+main,value:rad*Math.atan2(axis.getComponent(other[1]),height)} };
}

export function serialFeature(fit) {
  return { type:fit.type, origin:coordinates(fit.center), axis:coordinates(fit.axis), ...(fit.radius ? { radius:fit.radius } : {}) };
}
