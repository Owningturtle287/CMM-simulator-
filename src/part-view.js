import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSoftwareView } from './software-view.js';
import { millimetersPerInch } from './calibration.js';
import { buildPart, disposePart, faceAt, partFace, prismDatum } from './part-model.js';

const gridDivisions = 60;
const gridSize = (gridDivisions * millimetersPerInch) / 1000;

export function createPartView(container, onFace) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true });
  const renderer = gl
    ? new THREE.WebGLRenderer({ canvas, context: gl, antialias: true })
    : createSoftwareView({ floorY: 0, gridSize, gridDivisions, contactShadow: false, gridVisible: false });
  const surface = renderer.domElement;
  container.prepend(surface);
  surface.setAttribute('aria-label', '3D part model. Tap a face to select it.');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdce7ee);
  scene.add(new THREE.HemisphereLight(0xf6f8fd, 0x69839a, 2.45));
  const light = new THREE.DirectionalLight(0xfff4e7, 2.1);
  light.position.set(1, 2, 1);
  const grid = new THREE.GridHelper(gridSize, gridDivisions, 0x90a9bc, 0xb8cad7);
  grid.visible = false;
  const datum = new THREE.AxesHelper(0.023);
  const axisColors = datum.geometry.getAttribute('color');
  // Three.js Y is the vertical workshop Z axis.
  for (const i of [2, 3]) axisColors.setXYZ(i, 0.1, 0.35, 1);
  for (const i of [4, 5]) axisColors.setXYZ(i, 0.1, 0.8, 0.25);
  datum.visible = false;
  scene.add(light, grid, datum);
  const camera = new THREE.OrthographicCamera(-0.1, 0.1, 0.1, -0.1, 0.001, 15);
  const controls = new OrbitControls(camera, surface);
  controls.minZoom = 0.16;
  controls.maxZoom = 24;
  controls.zoomToCursor = true;
  let model,
    design,
    span = 0.1,
    overlay,
    activeFace,
    activeBody;
  const boreLayer = new THREE.Group();
  const ringGeometry = new THREE.RingGeometry(0.9, 1, 48);
  ringGeometry.userData.renderTriangles = true;
  const rings = {
    valid: new THREE.MeshBasicMaterial({ color: 0x006cbe, side: THREE.DoubleSide }),
    invalid: new THREE.MeshBasicMaterial({ color: 0x9e2e22, side: THREE.DoubleSide }),
    skipped: new THREE.MeshBasicMaterial({
      color: 0x596d76,
      opacity: 0.55,
      transparent: true,
      side: THREE.DoubleSide,
    }),
  };
  scene.add(boreLayer);
  const highlight = new THREE.MeshBasicMaterial({
    color: 0x0d83c6,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.002, 0.003, 32),
    new THREE.MeshBasicMaterial({ color: 0x0b5b96, side: THREE.DoubleSide, depthTest: false }),
  );
  marker.renderOrder = 5;
  marker.visible = false;
  scene.add(marker);
  function render() {
    if (container.clientWidth && container.clientHeight) renderer.render(scene, camera);
  }
  controls.addEventListener('change', render);
  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    const ratio = w / h,
      field = span * Math.max(1, 0.85 / ratio);
    Object.assign(camera, { left: -field * ratio, right: field * ratio, bottom: -field, top: field });
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    render();
  }
  new ResizeObserver(resize).observe(container);

  function rebuild(next, fit, track = false) {
    const replacement = buildPart(next);
    design = next;
    activeFace = activeBody = null;
    boreLayer.clear();
    if (overlay) {
      overlay.geometry.dispose();
      overlay.removeFromParent();
      overlay = null;
    }
    if (model) {
      scene.remove(model);
      disposePart(model);
    }
    model = replacement;
    datum.visible = Boolean(next.bodies && prismDatum(next.bodies[0]));
    model.scale.setScalar(0.001);
    scene.add(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    if (fit || track) {
      span = Math.max(0.024, box.getSize(new THREE.Vector3()).length() * 0.6);
      if (fit) {
        camera.position.copy(center).add(new THREE.Vector3(0.36, 0.29, 0.46));
        camera.zoom = 1;
      } else camera.position.add(center.clone().sub(controls.target));
      controls.target.copy(center);
      controls.update();
    }
    resize();
  }

  const ray = new THREE.Raycaster(),
    cursor = new THREE.Vector2();
  let press;
  surface.addEventListener('pointerdown', (e) => {
    press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  surface.addEventListener('pointercancel', () => {
    press = null;
  });
  surface.addEventListener('pointerup', (e) => {
    if (!press || !model || design.mesh || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 8) return;
    press = null;
    const rect = surface.getBoundingClientRect();
    cursor.set((2 * (e.clientX - rect.left)) / rect.width - 1, 1 - (2 * (e.clientY - rect.top)) / rect.height);
    ray.setFromCamera(cursor, camera);
    const hit = ray.intersectObjects(model.children, false)[0];
    if (!hit) return;
    const index = hit.object.userData.body;
    const face = faceAt(design.bodies[index], hit.object.worldToLocal(hit.point.clone()));
    if (face) onFace(index, face);
  });

  function positionRing(ring, mesh, body, face, u, v, lift) {
    const basis = partFace(body, face, u, v);
    ring.position.copy(mesh.localToWorld(basis.point));
    const normal = basis.n.applyQuaternion(mesh.quaternion);
    ring.position.addScaledVector(normal, lift);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }

  return {
    rebuild,
    setGrid(visible) {
      grid.visible = visible;
      renderer.setGridVisible?.(visible);
      render();
    },
    select(index, face, u, v, bores, valid = true) {
      if (design?.mesh) return;
      const changed = index !== activeBody || face !== activeFace;
      if (changed && overlay) {
        overlay.removeFromParent();
        overlay.geometry.dispose();
        overlay = null;
      }
      boreLayer.clear();
      marker.visible = Boolean(model && face && !bores);
      if (model && face) {
        const mesh = model.children[index];
        const body = design.bodies[index];
        if (changed) {
          const points = [],
            geometry = mesh.geometry,
            position = geometry.getAttribute('position');
          const corners = Array.from({ length: 3 }, () => new THREE.Vector3());
          const middle = new THREE.Vector3();
          const count = geometry.index?.count ?? position.count;
          for (let i = 0; i < count; i += 3) {
            for (let k = 0; k < 3; k++)
              corners[k].fromBufferAttribute(position, geometry.index ? geometry.index.getX(i + k) : i + k);
            middle
              .copy(corners[0])
              .add(corners[1])
              .add(corners[2])
              .multiplyScalar(1 / 3);
            const hit = faceAt(body, middle);
            if (hit?.face === face) {
              const normal = partFace(body, face, hit.u, hit.v).n;
              for (const corner of corners) {
                corner.addScaledVector(normal, 0.025);
                points.push(corner.x, corner.y, corner.z);
              }
            }
          }
          overlay = new THREE.Mesh(new THREE.BufferGeometry(), highlight);
          overlay.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
          overlay.geometry.userData.renderTriangles = true;
          overlay.renderOrder = 2;
          mesh.add(overlay);
          activeBody = index;
          activeFace = face;
        }
        if (marker.visible) {
          positionRing(marker, mesh, body, face, u, v, 0.0003);
          marker.scale.setScalar(Math.max(0.6, span / 0.08));
        }
        for (const bore of bores ?? []) {
          if (![bore.u, bore.v, bore.diameter].every(Number.isFinite) || bore.diameter <= 0) continue;
          const material = bore.skipped ? rings.skipped : valid ? rings.valid : rings.invalid;
          for (const diameter of [bore.diameter, bore.counterbore?.diameter]) {
            if (!Number.isFinite(diameter) || diameter <= 0) continue;
            const ring = new THREE.Mesh(ringGeometry, material);
            ring.userData = { boreIndex: bore.index, diameter, skipped: bore.skipped };
            positionRing(ring, mesh, body, face, bore.u, bore.v, 0.0005);
            ring.scale.setScalar(diameter / 2000);
            ring.renderOrder = 5;
            boreLayer.add(ring);
          }
        }
      }
      render();
    },
  };
}
