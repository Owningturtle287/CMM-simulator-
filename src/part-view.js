import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSoftwareView } from './software-view.js';
import { buildPart, disposePart, faceAt, partFace } from './part-model.js';

export function createPartView(container, onFace) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: true });
  const renderer = gl
    ? new THREE.WebGLRenderer({ canvas, context: gl, antialias: true })
    : createSoftwareView({ gridSize: 1, gridDivisions: 24 });
  const surface = renderer.domElement;
  container.prepend(surface);
  surface.setAttribute('aria-label', '3D part model. Tap a face to select it.');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdce7ee);
  scene.add(new THREE.HemisphereLight(0xf6f8fd, 0x69839a, 2.45));
  const light = new THREE.DirectionalLight(0xfff4e7, 2.1);
  light.position.set(1, 2, 1);
  scene.add(light, new THREE.GridHelper(1, 30, 0x90a9bc, 0xb8cad7));
  const camera = new THREE.OrthographicCamera(-0.1, 0.1, 0.1, -0.1, 0.001, 15);
  const controls = new OrbitControls(camera, surface);
  controls.minZoom = 0.16;
  controls.maxZoom = 24;
  controls.zoomToCursor = true;
  let model,
    design,
    span = 0.1,
    overlay;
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

  function rebuild(next, fit) {
    design = next;
    if (overlay) {
      overlay.geometry.dispose();
      overlay.removeFromParent();
      overlay = null;
    }
    if (model) {
      scene.remove(model);
      disposePart(model);
    }
    model = buildPart(next);
    model.scale.setScalar(0.001);
    scene.add(model);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    if (fit) {
      span = Math.max(0.024, box.getSize(new THREE.Vector3()).length() * 0.6);
      camera.position.copy(center).add(new THREE.Vector3(0.36, 0.29, 0.46));
      controls.target.copy(center);
      camera.zoom = 1;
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
    if (!press || !model || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 8) return;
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

  return {
    rebuild,
    select(index, face, u, v) {
      if (overlay) {
        overlay.removeFromParent();
        overlay.geometry.dispose();
        overlay = null;
      }
      marker.visible = Boolean(model && face);
      if (marker.visible) {
        const mesh = model.children[index];
        const body = design.bodies[index];
        const basis = partFace(body, face, u, v);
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
          if (faceAt(body, middle)?.face === face)
            for (const corner of corners) points.push(corner.x, corner.y, corner.z);
        }
        overlay = new THREE.Mesh(new THREE.BufferGeometry(), highlight);
        overlay.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
        overlay.renderOrder = 2;
        mesh.add(overlay);
        marker.position.copy(mesh.localToWorld(basis.point));
        const normal = basis.n.applyQuaternion(mesh.quaternion);
        marker.position.addScaledVector(normal, 0.0003);
        marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        marker.scale.setScalar(Math.max(0.6, span / 0.08));
      }
      render();
    },
  };
}
