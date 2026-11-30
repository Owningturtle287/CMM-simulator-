import * as THREE from 'three';
import { buildPart, disposePart } from './part-model.js';
import { createSoftwareView } from './software-view.js';

let renderer;
export function partThumbnail(design) {
  renderer ??= createSoftwareView({ gridVisible: false, contactShadow: false });
  let part;
  try {
    part = buildPart(design);
    part.scale.setScalar(0.001);
    const box = new THREE.Box3().setFromObject(part);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    if (!Number.isFinite(size) || size === 0) return '';
    const scene = new THREE.Scene();
    scene.add(part);
    const field = size * 0.45;
    const camera = new THREE.OrthographicCamera(-field * 1.6, field * 1.6, field, -field, 0.001, 20);
    camera.position.copy(center).add(new THREE.Vector3(0.42, 0.33, 0.49).setLength(size * 2));
    camera.lookAt(center);
    renderer.setSize(112, 70);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/webp', 0.8);
  } catch {
    return '';
  } finally {
    disposePart(part);
  }
}
