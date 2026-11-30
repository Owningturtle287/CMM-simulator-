import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { boxCorners, cadClearanceBox, planClearance } from './clearance-box.js';
import { clearanceOutline } from './clearance-outline.js';
import { featureOutline, originTriad } from './feature-outline.js';
import { frameBasis, workspaceFrame } from './alignment.js';
import { cmmOrigin } from './machine.js';
import { fitFeature } from './measured-features.js';
import { createSoftwareView } from './software-view.js';

const angles = { iso: [0.47, 0.37, 0.49], top: [0, 0.72, 0.00001], front: [0, 0.07, 0.69] };
export function createInspectionView(container, selectFeature) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  const renderer = gl
    ? new THREE.WebGLRenderer({ canvas, context: gl, antialias: true })
    : createSoftwareView({ gridSize: 1.2, gridDivisions: 48, contactShadow: false });
  if (gl) renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const surface = renderer.domElement;
  surface.setAttribute('aria-label', 'Measured features and alignment origin');
  container.prepend(surface);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xecf1f7);
  scene.add(new THREE.HemisphereLight(0xf6faff, 0x8497ad, 2.1), new THREE.GridHelper(1.2, 48, 0xaab9cb, 0xc5d1df));
  const light = new THREE.DirectionalLight(0xfff8ee, 2.2);
  light.position.set(-0.5, 1, 0.6);
  scene.add(light);
  const camera = new THREE.OrthographicCamera(-0.29, 0.29, 0.2, -0.2, 0.01, 10);
  const controls = new OrbitControls(camera, surface);
  controls.minZoom = 0.35;
  controls.maxZoom = 12;
  controls.zoomToCursor = true;
  const datum = new THREE.Vector3();
  const convert = point => new THREE.Vector3(point.x / 1000, point.z / 1000, -point.y / 1000);
  const arrows = originTriad();
  const fitted = new THREE.Group();
  scene.add(arrows.group,fitted);
  let lastFeatures,lastSelected;
  let hasData = false, framingPart, frameKey;
  let part,
    view = 'iso',
    span = 0.19;
  const markers = Array.from({ length: 5 }, () => {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 13, 9), new THREE.MeshStandardMaterial());
    marker.visible = false;
    scene.add(marker);
    return marker;
  });
  const captured = new THREE.Group();
  const dotGeometry = new THREE.SphereGeometry(0.00095, 14, 10);
  const arrowStem = new THREE.CylinderGeometry(0.00048, 0.00048, 0.011, 10);
  const arrowTip = new THREE.ConeGeometry(0.00165, 0.004, 12);
  arrowTip.userData.renderTriangles = true;
  const dotMaterial = new THREE.MeshStandardMaterial({ color: 0x8ddbff, emissive: 0x12628a });
  const arrowMaterial = new THREE.MeshStandardMaterial({ color: 0xffdf29, emissive: 0x826400 });
  const vertical = new THREE.Vector3(0, 1, 0);
  scene.add(captured);
  let capturedPoints, capturedIndices, capturedSelection;
  function showCaptured(points, indices, selected) {
    if (points === capturedPoints && indices === capturedIndices && selected === capturedSelection) return;
    capturedPoints = points;
    capturedIndices = indices;
    capturedSelection = selected;
    captured.clear();
    for (const index of indices) {
      const point = points[index];
      const feature = `captured-${index}`;

      const marker = new THREE.Group();
      marker.position.copy(convert(point));
      marker.quaternion.setFromUnitVectors(vertical, new THREE.Vector3(point.normal.x, point.normal.z, -point.normal.y).normalize());
      const dot = new THREE.Mesh(dotGeometry, dotMaterial);
      if (selected === feature) dot.scale.setScalar(1.25);
      const stem = new THREE.Mesh(arrowStem, arrowMaterial);
      const arrow = new THREE.Mesh(arrowTip, arrowMaterial);
      for (const mesh of [dot, stem, arrow]) mesh.userData.feature = feature;
      stem.position.y = .0055;
      arrow.position.y = .013;
      marker.add(dot, stem, arrow);
      captured.add(marker);
    }
  }
  const clearance = clearanceOutline();
  scene.add(clearance.group);
  const probe = new THREE.Group();
  const sty = new THREE.Mesh(
    new THREE.CylinderGeometry(0.003, 0.003, 0.054, 10),
    new THREE.MeshStandardMaterial({ color: 0x788b9d }),
  );
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.004, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0xba2246 }),
  );
  sty.position.y = 0.033;
  ball.position.y = 0.004;
  probe.add(sty, ball);
  probe.visible = false;
  scene.add(probe);
  function render() {
    if (container.clientWidth && container.clientHeight) renderer.render(scene, camera);
  }
  controls.addEventListener('change', render);
  function size() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    const ratio = w / h,
      field = span * Math.max(1, 0.9 / ratio);
    Object.assign(camera, { left: -field * ratio, right: field * ratio, top: field, bottom: -field });
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    render();
  }
  new ResizeObserver(size).observe(container);
  function setView(name) {
    view = name;
    controls.target.copy(datum);
    const distanceScale = Math.max(1, span * 2);
    camera.position.set(...angles[name]).multiplyScalar(distanceScale).add(datum);
    camera.far = Math.max(10, distanceScale * 4);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }
  function frameWorkspace(plan, frame, corners) {
    const origin = frame ?? cmmOrigin;
    const bounds = new THREE.Box3();
    const points = plan.surfacePoints ?? [];
    if (corners) {
      for (const corner of corners) bounds.expandByPoint(convert(corner));
    } else {
      bounds.expandByPoint(convert(origin));
      for (const point of points) bounds.expandByPoint(convert(point));
      if (frame && !points.length && part) bounds.expandByPoint(convert({x:part.x,y:part.y,z:part.top}));
    }
    span = Math.max(.035,bounds.getSize(new THREE.Vector3()).length()*.65);
    bounds.getCenter(datum);
    arrows.update(convert(origin), frameBasis(frame).map(direction => convert(direction).normalize()),
      Math.min(.043, Math.max(.023, span * .19)));
    size();
    setView(view);
  }
  let latestPlan, latestFrame, latestCorners, clearanceBounds;
  function update({ plan, selected, run, visiblePoints, showClearance, machine, previewClearance, editingClearance }) {
    part = machine.part;
    const frame=workspaceFrame(plan,part);
    const key=JSON.stringify(frame);
    latestPlan=plan;
    latestFrame=frame;
    const points=plan.surfacePoints??[];
    let corners=previewClearance?.corners;
    if (showClearance && !editingClearance) {
      const route=planClearance(plan,machine);
      corners=route.corners;
      if (!corners && route.height != null) corners=boxCorners(cadClearanceBox(part, plan.clearance));
    }
    latestCorners=corners;
    const boundsKey = corners ? JSON.stringify(corners) : null;
    if (framingPart!==part || key!==frameKey || hasData!==Boolean(points.length) || clearanceBounds!==boundsKey) {
      framingPart=part;
      frameKey=key;
      hasData=Boolean(points.length);
      clearanceBounds=boundsKey;
      frameWorkspace(plan,frame,corners);
    }
    if (lastFeatures!==plan.measuredFeatures || lastSelected!==selected) {
      lastFeatures=plan.measuredFeatures;
      lastSelected=selected;
      fitted.clear();
      for (const record of plan.measuredFeatures??[]) fitted.add(featureOutline(record.id,fitFeature(plan,record),convert,selected===record.id));
    }
    showCaptured(plan.surfacePoints, visiblePoints, selected);
    const targets = run?.state === 'running' ? run.targets : [];
    for (const [i, marker] of markers.entries()) {
      const t=targets[i];
      marker.visible=Boolean(t);
      if (!t) continue;
      marker.position.copy(convert(t)).y+=.005;
      marker.userData.feature=t.feature.toLowerCase();
      marker.material.color.set(i < (run?.samples.length ?? 0) ? 0x8ddbff : t.feature === 'Point' ? 0x7951bf : 0x007d8a);
      marker.scale.setScalar(selected === marker.userData.feature ? 1.35 : 1);
    }
    clearance.update(corners, point => convert(point).toArray(), Math.max(.00018, span * .007), previewClearance?.confirmed);
    const tip=machine.tipPosition;
    probe.visible=Boolean(part && run?.state==='running' && tip.z<part.top+110);
    if (probe.visible) probe.position.copy(convert(tip));
    render();
  }
  const ray = new THREE.Raycaster(),
    cursor = new THREE.Vector2();
  let press;
  surface.addEventListener('pointerdown', (event) => {
    press = [event.clientX, event.clientY];
  });
  surface.addEventListener('pointerup', (event) => {
    if (!press || Math.hypot(event.clientX - press[0], event.clientY - press[1]) > 8) return;
    press = null;
    const r = surface.getBoundingClientRect();
    cursor.set((2 * (event.clientX - r.x)) / r.width - 1, 1 - (2 * (event.clientY - r.y)) / r.height);
    ray.setFromCamera(cursor, camera);
    const hit = ray.intersectObjects(
      [...markers.filter((marker) => marker.visible), captured, fitted],
      true,
    )[0];
    if (hit) selectFeature(hit.object.userData.feature);
  });
  return {
    setView,
    fit: () => latestPlan ? frameWorkspace(latestPlan,latestFrame,latestCorners) : setView(view),
    update,
    snapshot() {
      if (!surface.width || !surface.height) return null;
      render();
      const image = document.createElement('canvas');
      image.width = surface.width;
      image.height = surface.height;
      image.getContext('2d').drawImage(surface, 0, 0);
      return image;
    },
  };
}
