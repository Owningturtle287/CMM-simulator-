import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Line3, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const epsilon = 1e-7;
const vector = (point, x, y) => new Vector3(point.x - x, point.z, y - point.y);
const machine = (point, x = 0, y = 0) => ({ x: x + point.x, y: y - point.z, z: point.y });

// Bake the same triangles and transforms used by the rendered workpiece.
export function probeSurface(group, x, y, bounds) {
  const positions = [];
  const vertex = new Vector3();
  for (const mesh of group.children) {
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      vertex.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      positions.push(vertex.x, vertex.y, vertex.z);
    }
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
  const tree = new MeshBVH(geometry, { indirect: true, maxLeafSize: 12 });
  const line = new Line3();
  const sweepBounds = new Box3();
  const closest = new Vector3(), along = new Vector3(), center = new Vector3(), normal = new Vector3();

  function sweep(from, to, radius) {
    line.start.copy(vector(from, x, y));
    line.end.copy(vector(to, x, y));
    const delta = line.delta(new Vector3());
    if (delta.lengthSq() < epsilon ** 2) return null;
    sweepBounds.makeEmpty().expandByPoint(line.start).expandByPoint(line.end).expandByScalar(radius + epsilon);
    if (!sweepBounds.intersectsBox(bounds)) return null;
    let hit;
    const r2 = radius * radius;
    tree.shapecast({
      intersectsBounds: (box) => box.intersectsBox(sweepBounds),
      intersectsTriangle(triangle) {
        if (triangle.closestPointToSegment(line, closest, along) > radius + epsilon) return false;
        let high = line.closestPointToPointParameter(along, true);
        let low = 0;
        triangle.closestPointToPoint(line.start, closest);
        normal.subVectors(line.start, closest);
        if (normal.lengthSq() <= r2 + epsilon) {
          // A previously tangent ruby can move away or across a planar face without sticking.
          if (normal.dot(delta) >= -epsilon) return false;
          high = 0;
        } else {
          for (let i = 0; i < 32; i++) {
            const mid = (low + high) / 2;
            line.at(mid, center);
            triangle.closestPointToPoint(center, closest);
            if (center.distanceToSquared(closest) > r2) low = mid;
            else high = mid;
          }
        }
        if (hit && high >= hit.fraction) return false;
        line.at(high, center);
        triangle.closestPointToPoint(center, closest);
        normal.subVectors(center, closest).normalize();
        if (normal.dot(delta) >= -epsilon) return false;
        hit = {
          fraction: high,
          center: machine(center, x, y),
          point: machine(closest, x, y),
          normal: machine(normal),
          approach: machine(delta.clone().normalize()),
        };
        return false;
      },
    });
    return hit;
  }

  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  function heightAt(mx, my) {
    let height = null;
    // CSG can leave sub-micron rounding gaps along coplanar triangle edges.
    for (const [dx, dz] of [[0, 0], [.00006, 0], [-.00006, 0], [0, .00006], [0, -.00006]]) {
      ray.origin.set(mx - x + dx, bounds.max.y + 1, y - my + dz);
      const hit = tree.raycastFirst(ray, DoubleSide)?.point.y;
      if (hit != null && (height == null || hit > height)) height = hit;
      if (height === bounds.max.y) break;
    }
    return height;
  }

  // Check the stylus assembly separately so a shaft, puck, or housing collision cannot acquire a point.
  function obstruction(from, to, { head, shaft, collar, plate }) {
    const start = vector(from, x, y), end = vector(to, x, y);
    const sample = new Vector3(), min = new Vector3(), max = new Vector3();
    const span = new Line3();
    const sections = [shaft, collar, plate].filter(Boolean);
    const count = Math.max(1, Math.ceil(start.distanceTo(end) / 1.5));
    const segment = new Box3().makeEmpty().expandByPoint(start).expandByPoint(end);
    if (segment.min.y + (shaft?.bottom ?? head.bottom) > bounds.max.y ||
        segment.max.x + head.half < bounds.min.x || segment.min.x - head.half > bounds.max.x ||
        segment.max.z + head.half < bounds.min.z || segment.min.z - head.half > bounds.max.z) return false;
    const boxAt = (half, bottom, top) => sweepBounds.set(
      min.set(sample.x - half, sample.y + bottom, sample.z - half),
      max.set(sample.x + half, sample.y + top, sample.z + half),
    );
    for (let i = 1; i <= count; i++) {
      sample.lerpVectors(start, end, i / count);
      const equipment = boxAt(head.half, head.bottom, head.top);
      if (equipment.intersectsBox(bounds) && tree.shapecast({
        intersectsBounds: (box) => box.intersectsBox(equipment),
        intersectsTriangle: (triangle) => equipment.intersectsTriangle(triangle),
      })) return true;
      for (const { radius, bottom, top } of sections) {
        const envelope = boxAt(radius, bottom, top);
        if (!envelope.intersectsBox(bounds)) continue;
        span.start.set(sample.x, sample.y + bottom + radius, sample.z);
        span.end.set(sample.x, sample.y + top - radius, sample.z);
        if (span.end.y < span.start.y) span.start.y = span.end.y = sample.y + (bottom + top) / 2;
        if (tree.shapecast({
          intersectsBounds: (box) => box.intersectsBox(envelope),
          intersectsTriangle: (triangle) =>
            (top - bottom >= 2 * radius
              ? triangle.closestPointToSegment(span)
              : triangle.closestPointToPoint(span.start, closest).distanceTo(span.start)) < radius - epsilon &&
            envelope.intersectsTriangle(triangle),
        })) return true;
      }
    }
    return false;
  }
  return { sweep, heightAt, obstruction };
}
