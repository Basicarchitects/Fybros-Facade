import * as THREE from 'three';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json';
import type { BuildingConfig } from '../model/config';
import type { Materials } from '../materials/materials';
import { group, mesh } from './util';

const font = new FontLoader().parse(fontJson as never);

/**
 * TODO(logo): placeholder wordmark. Replace with public/assets/logo.svg (SVGLoader → shapes)
 * once supplied. The text is fitted to the measured signage box on the front face.
 */
export function buildSignage(cfg: BuildingConfig, m: Materials): THREE.Group {
  const s = cfg.signage;
  const geo = new TextGeometry(s.text, { font, size: 1, depth: s.depth, curveSegments: 6, bevelEnabled: false });
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const sx = (s.x1 - s.x0) / (bb.max.x - bb.min.x);
  const sy = (s.y1 - s.y0) / (bb.max.y - bb.min.y);
  geo.translate(-bb.min.x, -bb.min.y, 0);
  geo.scale(sx, sy, 1);
  geo.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0.18, 0, 0, 0)); // italic lean, as on the façade
  geo.translate(s.x0, s.y0, s.zFace);
  return group('Signage', [mesh('Signage_Wordmark', geo, m.signage)]);
}
