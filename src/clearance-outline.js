import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const up = new Vector3(0, 1, 0);
const edgeGeometry = new CylinderGeometry(1, 1, 1, 5);

export function clearanceOutline() {
  const group = new Group();
  const edges = [];
  const solid = new MeshBasicMaterial({ color: 0x116ee5, toneMapped: false, depthTest: false, depthWrite: false });
  const estimate = new MeshBasicMaterial({ color: 0x6da8e6, toneMapped: false, depthTest: false, depthWrite: false });
  const axes = ['X', 'Y', 'Z'];
  for (let vertex = 0; vertex < 8; vertex++) for (const bit of [1, 2, 4]) {
    if (vertex & bit) continue;
    const mesh = new Mesh(edgeGeometry, solid);
    mesh.renderOrder = 12;
    group.add(mesh);
    const faces = axes.flatMap((axis, index) => bit === (1 << index) ? [] : [((vertex & (1 << index)) ? '+' : '-') + axis]);
    edges.push({ mesh, from: vertex, to: vertex | bit, faces });
  }
  group.visible = false;
  return {
    group,
    update(corners, convert, width = .00075, confirmed) {
      group.visible = Boolean(corners);
      if (!corners) return;
      const points = corners.map(point => new Vector3(...convert(point)));
      for (const { mesh, from, to, faces } of edges) {
        const length = points[from].distanceTo(points[to]);
        const fixed = !confirmed || faces.some(face => confirmed.includes(face));
        const thickness = fixed ? width : width * .68;
        mesh.visible = length > 1e-6;
        mesh.material = fixed ? solid : estimate;
        mesh.scale.set(thickness, length, thickness);
        mesh.position.lerpVectors(points[from], points[to], .5);
        mesh.quaternion.setFromUnitVectors(up, points[to].clone().sub(points[from]).normalize());
        mesh.updateMatrix();
      }
    },
  };
}
