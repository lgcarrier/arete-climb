// Exposed granite ribs beside the snow crest. The central climbing lane is
// kept clear. Coordinates are along-route metres, side, height and length.
import * as THREE from 'three';
import { crestX, crestY, crestW } from './world.js';
import { noise2, fbm2 } from './noise.js';
import { makeTerrainMaterial, SUN_DIR } from './shaders.js';

const ribs = [
  [17, -1, 2.1, 3], [57, 1, 0.67, 3], [65, 1, 2.22, 6],
  [89, -1, 2.1, 5], [122, 1, 3.5, 4], [161, -1, 1.3, 3],
  [208, 1, 5.5, 9], [218, 1, 2.8, 5], [273, -1, 3.3, 5],
  [322, 1, 2.8, 4], [357, -1, 2.2, 3], [391, 1, 4.6, 7],
  [423, 1, 1.1, 4], [481, -1, 4.0, 6], [525, 1, 3.6, 4],
  [538, 1, 5.2, 8], [577, -1, 2.0, 3], [602, 1, 1.4, 4],
];

// Each buttress comprises intersecting slabs split along a common bedding
// angle. Warp a six-sided grid, leaving real corners along the faults.
function buttress(s, side, height, length) {
  let seed = s;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pos = [], idx = [];
  const dip = (rand()-0.5)*0.86;
  const count = Math.ceil(length*1.9);
  for (let i = 0; i < count; i++) {
    const t = (i + rand())/count - 0.5;
    const station = s + t*length;
    const top = height * (1 - 3.4*t*t) * (0.58 + 0.5*rand());
    const bottom = -9.5 - height*0.65;
    const halfWidth = 0.5 + 0.9*rand(), halfLength = 0.41+0.61*rand();
    const offset = 1.28 + halfWidth + 0.95*rand();
    const tilt = (rand()-0.5)*0.65;
    const rock = new THREE.BoxGeometry(2,2,2,8,28,9);
    const p = rock.attributes.position;
    const base = pos.length/3;
    for (let j = 0; j < p.count; j++) {
      let x = p.getX(j), y = p.getY(j), z = p.getZ(j);
      const bevel = Math.pow(x**6 + y**6 + z**6, -1/6);
      x *= bevel; y *= bevel; z *= bevel;
      const h = bottom + (top-bottom)*(y+1)*0.5;
      const u = station + z*halfLength + Math.max(-3.8,h)*dip;
      // The high end tapers into a broken edge. Slabs flare toward
      // the lower face where they meet the snow, with offset ribs.
      const face = x*halfWidth*(1.0-0.46*y);
      // Split and weather joints at several scales. Continue the fractures
      // around the corners and across the faces of adjacent slabs.
      const a = u + 0.17*h;
      const b = h + u*0.41 + face*0.35;
      const split = Math.abs(noise2(a*0.6,b*0.28));
      const crack = Math.abs(noise2(a*2.2,b*0.65));
      const rough = fbm2(a*3+face,b*1.8,3);
      const d = offset + face + 0.43*split + 0.2*crack + 0.17*rough + tilt*y;
      const v = u + face*0.21 + 0.16*noise2(face,b*0.46) + rough*0.095;
      const safe = Math.max(d, crestW(v) + 0.44 + 0.1*split);
      pos.push(crestX(v) + side*safe,
        crestY(station) + h + x*(0.28+0.1*height) + z*tilt + rough*0.23 + 0.35*split, -v);
    }
    const order = rock.index.array;
    for (let j=0;j<order.length;j+=3) {
      idx.push(base+order[j],base+order[j+(side===1?2:1)],base+order[j+(side===1?1:2)]);
    }
    rock.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function buildGranite(scene) {
  const material = makeTerrainMaterial(1);
  material.defines.GRANITE = '';
  material.customProgramCacheKey = () => 'arete-crags';
  const group = new THREE.Group();
  group.name = 'Granite';
  for (const rib of ribs) {
    const mesh = new THREE.Mesh(buttress(...rib), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  scene.add(group);
  group.updateMatrixWorld();
  // Estimate the local bounce light at chest height. Direct shading and
  // penumbrae are still evaluated per-pixel in the sun shadow map.
  const ray = new THREE.Raycaster(undefined, SUN_DIR, 0, 14);
  const hits = [];
  return function inShade(eye) {
    ray.ray.origin.copy(eye);
    ray.ray.origin.y -= 0.38;
    hits.length = 0;
    ray.intersectObjects(group.children, false, hits);
    return hits.length > 0;
  };
}
