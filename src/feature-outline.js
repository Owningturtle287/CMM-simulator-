import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { planarAxes, planeRectangle } from './feature-fit.js';
import { vector } from './datum-features.js';

const yAxis=new Vector3(0,1,0);
const segmentGeometry=new CylinderGeometry(1,1,1,5);
const tipGeometry=new ConeGeometry(1,1,14);
tipGeometry.userData.renderTriangles = true;
const materials={
  fitted:new MeshBasicMaterial({color:0x318bac}),
  selected:new MeshBasicMaterial({color:0x0060a6}),
};

function segment(geometry, material, a, b, radius) {
  const line=new Mesh(geometry,material);
  line.position.lerpVectors(a,b,.5);
  line.quaternion.setFromUnitVectors(yAxis,b.clone().sub(a).normalize());
  line.scale.set(radius,a.distanceTo(b),radius);
  return line;
}

export function originTriad() {
  const group=new Group();
  const shafts=[], tips=[];
  for(const color of [0xe14843,0x269957,0x2b62e2]){
    const material=new MeshBasicMaterial({color});
    const shaft=new Mesh(segmentGeometry,material), tip=new Mesh(tipGeometry,material);
    shafts.push(shaft);tips.push(tip);group.add(shaft,tip);
  }
  return {
    group,
    update(origin,directions,length) {
      group.position.copy(origin);
      directions.forEach((axis,i)=>{
        const [shaft,tip]=[shafts[i],tips[i]];
        shaft.position.copy(axis).multiplyScalar(length*.4);
        shaft.scale.set(length*.031,length*.8,length*.031);
        shaft.quaternion.setFromUnitVectors(yAxis,axis);
        tip.position.copy(axis).multiplyScalar(length*.9);
        tip.scale.set(length*.075,length*.2,length*.075);
        tip.quaternion.copy(shaft.quaternion);
      });
    },
  };
}

export function featureOutline(id,fit,convert,selected=false) {
  const group=new Group();
  if (!fit || fit.type==='point') return group;
  const material=selected?materials.selected:materials.fitted;
  const add=(a,b)=>{
    const first=convert(a), second=convert(b);
    if(first.distanceToSquared(second)<1e-12)return;
    const edge=segment(segmentGeometry,material,first,second,selected?.00052:.00033);
    edge.userData.feature=id;
    group.add(edge);
  };
  const chain=(nodes)=>{
    for(let i=0;i<nodes.length;i++)add(nodes[i],nodes[(i+1)%nodes.length]);
  };
  const {center,axis}=fit;
  if(fit.type==='plane'){
    const [u,v]=planarAxes(axis);
    const rect=planeRectangle(fit.measured,center,u,v);
    if(rect)chain(rect.hull.map(([x,y])=>center.clone().addScaledVector(u,x).addScaledVector(v,y)));
  } else if(fit.type==='line'){
    const distances=fit.measured.map(point=>vector(point).sub(center).dot(axis));
    add(center.clone().addScaledVector(axis,Math.min(...distances)),center.clone().addScaledVector(axis,Math.max(...distances)));
  } else if(fit.radius){
    const [u,v]=planarAxes(axis);
    const levels=fit.type==='circle'?[0]:fit.range;
    const rings=levels.map(height=>Array.from({length:40},(_,i)=>{
      const angle=i*2*Math.PI/40,radius=fit.radius+height*(fit.slope??0);
      return center.clone().addScaledVector(axis,height).addScaledVector(u,radius*Math.cos(angle)).addScaledVector(v,radius*Math.sin(angle));
    }));
    rings.forEach(chain);
    if(rings.length===2)for(const i of [0,10,20,30])add(rings[0][i],rings[1][i]);
  }
  return group;
}
