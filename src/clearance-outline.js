import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const up = new Vector3(0, 1, 0);
const edgeGeometry = new CylinderGeometry(1, 1, 1, 5);
const edgeMaterial = new MeshBasicMaterial({ color: 0x178aa5 });

export function clearanceOutline() {
  const group = new Group();
  const edges = [];
  for (let vertex = 0; vertex < 8; vertex++) for (const bit of [1, 2, 4]) {
    if (vertex & bit) continue;
    const mesh = new Mesh(edgeGeometry, edgeMaterial);
    mesh.renderOrder = 2;
    group.add(mesh);
    edges.push({ mesh, from: vertex, to: vertex | bit });
  }
  group.visible = false;
  return {
    group,
    update(corners, convert, width = .00075) {
      group.visible = Boolean(corners);
      if (!corners) return;
      const points = corners.map(point => new Vector3(...convert(point)));
      for (const { mesh, from, to } of edges) {
        const length = points[from].distanceTo(points[to]);
        mesh.scale.set(width, length, width);
        mesh.position.lerpVectors(points[from], points[to], .5);
        mesh.quaternion.setFromUnitVectors(up, points[to].clone().sub(points[from]).normalize());
        mesh.updateMatrix();
      }
    },
  };
}
