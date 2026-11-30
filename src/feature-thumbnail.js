import { Vector3 } from 'three';
import { featurePaths } from './feature-outline.js';
import { featureTypes } from './feature-fit.js';
import { icon } from './icons.js';

const eye = new Vector3(.85, -1.2, .9).normalize();
const right = new Vector3(0, 0, 1).cross(eye).normalize();
const up = eye.clone().cross(right).normalize();

export function paintFeatureThumbnail(tile, feature) {
  tile.replaceChildren();
  if (!feature) {
    tile.hidden = true;
    tile.removeAttribute('aria-label');
    return;
  }
  tile.hidden = false;
  tile.setAttribute('aria-label', feature.name + ' shape preview');
  const paths = featurePaths(feature).map(path => ({
    closed: path.closed,
    points: path.points.map(point => [point.dot(right), point.dot(up)]),
  }));
  if (!paths.length) {
    tile.innerHTML = icon(featureTypes[feature.type]?.glyph ?? 'featureSolids');
    return;
  }

  const size = 112, pad = 18;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const points = paths.flatMap(path => path.points);
  const xs = points.map(([x]) => x), ys = points.map(([,y]) => y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = (size - 2 * pad) / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-4);
  ctx.strokeStyle = '#206b9a';
  ctx.fillStyle = '#4f9bc626';
  ctx.lineWidth = 3;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { closed, points } of paths) {
    ctx.beginPath();
    for (const [i, [x,y]] of points.entries()) {
      const px = size / 2 + (x - centerX) * scale;
      const py = size / 2 - (y - centerY) * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    if (closed) {
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
  }
  tile.append(canvas);
}
