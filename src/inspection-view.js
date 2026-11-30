import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inspectionTargets, clearanceLimits } from './inspection.js';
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
  surface.setAttribute('aria-label', 'Interactive inspection model of the placed part');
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
  const datum = new THREE.Vector3(0, 0.035, 0);
  let part,
    model,
    view = 'iso',
    span = 0.19;
  const markers = Array.from({ length: 5 }, () => {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 13, 9), new THREE.MeshStandardMaterial());
    marker.visible = false;
    scene.add(marker);
    return marker;
  });
  const captured = new THREE.Group();
  const dotGeometry = new THREE.SphereGeometry(0.0016, 14, 10);
  const arrowStem = new THREE.CylinderGeometry(0.00048, 0.00048, 0.011, 10);
  const arrowTip = new THREE.ConeGeometry(0.00165, 0.004, 12);
  const normalMaterial = new THREE.MeshStandardMaterial({ color: 0x1a714d, emissive: 0x08331c });
  const selectedMaterial = new THREE.MeshStandardMaterial({ color: 0xf2ad36, emissive: 0x633600 });
  const vertical = new THREE.Vector3(0, 1, 0);
  scene.add(captured);
  let capturedPoints, capturedPart, capturedSelection;
  function showCaptured(points, selected) {
    if (points === capturedPoints && part === capturedPart && selected === capturedSelection) return;
    capturedPoints = points;
    capturedPart = part;
    capturedSelection = selected;
    captured.clear();
    if (!part) return;
    for (const [index, point] of (points ?? []).entries()) {
      if (point.fixture.name !== part.design.name || point.fixture.x !== part.x || point.fixture.y !== part.y) continue;
      const feature = `captured-${index}`;
      const material = selected === feature ? selectedMaterial : normalMaterial;
      const marker = new THREE.Group();
      marker.position.set((point.x - part.x) / 1000, point.z / 1000, (part.y - point.y) / 1000);
      marker.quaternion.setFromUnitVectors(vertical, new THREE.Vector3(point.normal.x, point.normal.z, -point.normal.y).normalize());
      const dot = new THREE.Mesh(dotGeometry, material);
      const stem = new THREE.Mesh(arrowStem, material);
      const arrow = new THREE.Mesh(arrowTip, material);
      for (const mesh of [dot, stem, arrow]) mesh.userData.feature = feature;
      stem.position.y = .0055;
      arrow.position.y = .013;
      marker.add(dot, stem, arrow);
      captured.add(marker);
    }
  }
  const rim = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x407bac }));
  rim.visible = false;
  scene.add(rim);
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
    camera.position.set(...angles[name]).add(datum);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }
  function changePart(next) {
    if (model) scene.remove(model);
    part = next;
    model = null;
    if (part) {
      model = part.group.clone(true);
      const wrapper = new THREE.Group();
      wrapper.scale.setScalar(0.001);
      wrapper.add(model);
      scene.add(wrapper);
      model = wrapper;
      span = Math.max(0.053, Math.hypot(part.width, part.depth, part.top) * 0.00065);
      datum.y = part.top * 0.00052;
      const x = (part.width + 30) * 0.0005,
        z = (part.depth + 30) * 0.0005;
      rim.geometry.dispose();
      rim.geometry = new THREE.BufferGeometry().setFromPoints(
        [
          [-x, -z],
          [x, -z],
          [x, z],
          [-x, z],
        ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
      );
    }
    size();
    setView(view);
  }
  function update({ plan, selected, run, showClearance, machine }) {
    if (part !== machine.part) changePart(machine.part);
    showCaptured(plan.surfacePoints, selected);
    const targets = inspectionTargets(plan.features, part);
    for (const [i, marker] of markers.entries()) {
      const t = targets[i];
      marker.visible = Boolean(t);
      if (!t) continue;
      marker.position.set((t.x - part.x) / 1000, (t.z + 5) / 1000, (part.y - t.y) / 1000);
      marker.userData.feature = t.feature.toLowerCase();
      marker.material.color.set(
        i < (run?.samples.length ?? 0) ? 0x227548 : t.feature === 'Point' ? 0x7951bf : 0x007d8a,
      );
      marker.scale.setScalar(selected === marker.userData.feature ? 1.35 : 1);
    }
    rim.visible = Boolean(
      part && showClearance && plan.clearance >= clearanceLimits.min && plan.clearance <= clearanceLimits.max,
    );
    if (part) rim.position.y = (part.top + plan.clearance) / 1000;
    const tip = machine.tipPosition;
    probe.visible = Boolean(part && run?.state === 'running' && tip.z < part.top + 110);
    if (probe.visible) probe.position.set((tip.x - part.x) / 1000, tip.z / 1000, (part.y - tip.y) / 1000);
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
      [...markers.filter((marker) => marker.visible), captured],
      true,
    )[0];
    if (hit) selectFeature(hit.object.userData.feature);
  });
  return {
    setView,
    fit: () => setView(view),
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
