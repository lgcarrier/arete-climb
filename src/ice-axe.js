// Classical alpine axe in piolet-canne grip. Dimensions in millimetres in
// this module. The origin is the socket, +Y points up, the pick points left.
import * as THREE from 'three';
import { noise2 } from './noise.js';
import { selfLit } from './shaders.js';

export const AXE_LENGTH = 0.653;
const TAU = Math.PI * 2;
const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const curve = points => new THREE.CatmullRomCurve3(points);
const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

function part(group, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function plate(shape, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel,
    bevelSegments: 2, curveSegments: 24
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

// Worn enamel, engraved length mark and a pair of ridge lines. The artwork
// wraps around the tube so the registration follows the axe through the swing.
function enamel() {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 2048;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#45b7a6'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#173235'; ctx.fillRect(156, 385, 84, 368);
  ctx.fillStyle = '#d8e5d7';
  ctx.beginPath();
  ctx.moveTo(163, 448); ctx.lineTo(191, 405); ctx.lineTo(209, 430);
  ctx.lineTo(219, 418); ctx.lineTo(235, 448); ctx.lineTo(218, 436);
  ctx.lineTo(207, 445); ctx.lineTo(191, 423); ctx.fill();
  ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('65', 198, 513);
  for (let i = 0; i < 4; i++) ctx.fillRect(167 + i * 19, 588 + 25 * Math.sin(i * 2), 4, 138);
  let seed = 1337;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 8500; i++) {
    const y = rnd() * c.height, x = rnd() * c.width;
    const wear = y > 1450 ? 1 : 0.45;
    ctx.strokeStyle = rnd() > 0.28 ? '#e7efee' : '#201d1c';
    ctx.globalAlpha = wear * rnd() ** 4;
    ctx.lineWidth = rnd() * 3;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 10, y + rnd() ** 6 * 67); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function head(group, steel, iron, edge) {
  // Tapering, slightly drooped pick with undercut teeth and a ground edge.
  const sh = new THREE.Shape();
  sh.moveTo(14, 11); sh.bezierCurveTo(-47, 16, -114, 9, -174, -17);
  sh.quadraticCurveTo(-180, -20, -185, -31);
  const underside = d => -16 - 13 * ((d - 65) / 115) ** 2;
  for (let d = 179; d > 49; d -= 10) {
    sh.lineTo(-d, underside(d));
    sh.lineTo(-d + 3.5, underside(d) + 4);
    sh.lineTo(-d + 7.5, underside(d) + 3.8);
  }
  sh.quadraticCurveTo(-13, -12, 14, -15); sh.closePath();
  const blade = plate(sh, 4.6, 0.7);
  const p = blade.attributes.position, uv = blade.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, p.getZ(i) * (0.32 + 0.68 * smooth(-185, -80, x)));
    uv.setXY(i, x * 0.0017, y * 0.01);
  }
  blade.computeVertexNormals();
  part(group, blade, steel);
  const flute = new THREE.Shape();
  flute.moveTo(-154, -13); flute.quadraticCurveTo(-118, -0.5, -68, 1);
  flute.quadraticCurveTo(-110, -3, -154, -13);
  part(group, plate(flute, 0.12, 0.12), edge, 0, 0, 2.21).rotation.y = 0.009;
  const boss = part(group, new THREE.CylinderGeometry(9.2, 10.1, 1, 40), iron, -91, -5.5, 3.35);
  boss.rotation.x = Math.PI / 2;
  part(group, new THREE.CylinderGeometry(8, 8, 1.1, 40), steel, -91, -5.5, 3.5).rotation.x = Math.PI / 2;
  part(group, new THREE.CylinderGeometry(2.2, 2.2, 1, 6), iron, -91, -5.5, 3.8).rotation.x = Math.PI / 2;

  part(group, adzeGeometry(), edge);
}

// The scoop bends in both directions. A regular cross section keeps the
// bevels continuous along the curved edge and around the oval clip hole.
function adzeGeometry() {
  const points = [], uv = [], indices = [];
  for (const side of [1, -1]) {
    let previous = -1;
    for (let i = 0; i <= 52; i++) {
      const arc = Math.PI * (i - 16) / 24;
      const x = i < 16 ? i * 4.25 : i > 40 ? 100 + (i - 40) * 1.8 : 84 - 16 * Math.cos(arc);
      const hole = i < 16 || i > 40 ? 0 : Math.sin(arc) * 11.7;
      const width = 9 + 0.00177 * x * x;
      const bevel = Math.min(1, hole);
      const profile = [[hole, 2 - bevel], [hole + bevel, 2], [width * 0.5 + hole * 0.5, 2],
        [width - 1, 2], [width, 1], [width, -1], [width - 1, -2],
        [width * 0.5 + hole * 0.5, -2], [hole + bevel, -2], [hole, -2 + bevel]];
      const offset = points.length / 3;
      for (const [radius, h] of profile) {
        const angle = 0.85 * smooth(0, 75, x);
        const z = side * radius, height = h - z * z * 0.003;
        points.push(x, Math.cos(angle) * height - Math.sin(angle) * z - 0.00515 * x * x,
          Math.sin(angle) * height + Math.cos(angle) * z + 0.0013 * x * x);
        uv.push(x * 0.002, z * 0.012);
      }
      if (previous !== -1) {
        for (let j = 0; j < profile.length; j++) {
          const k = (j + 1) % profile.length;
          if (k === 0 && (i <= 16 || i > 40)) continue;
          const a = previous + j, b = previous + k, c = offset + j, d = offset + k;
          if (side > 0) indices.push(a, b, c, c, b, d);
          else indices.push(a, c, b, c, d, b);
          if (i === 52 && j < 4) {
            const u = offset + profile.length - 1 - j, v = u - 1;
            if (side > 0) indices.push(c, d, u, d, v, u);
            else indices.push(c, u, d, d, u, v);
          }
        }
      }
      previous = offset;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

function hardware(group, normalMap) {
  const metal = (color, metalness, roughness) => selfLit(new THREE.MeshStandardMaterial({
    color, metalness, roughness, normalMap, normalScale: new THREE.Vector2(0.048, 0.048)
  }));
  const steel = metal(0xafa99e, 0.78, 0.35);
  const edge = metal(0xbdb29e, 0.81, 0.42);
  const iron = metal(0x3c3b39, 0.48, 0.55);
  const shaft = selfLit(new THREE.MeshPhysicalMaterial({
    map: enamel(), metalness: 0.29, roughness: 0.35, clearcoat: 0.26, clearcoatRoughness: 0.29
  }));
  const tube = new THREE.CylinderGeometry(14.3, 13, 573, 36);
  tube.rotateY(Math.PI - 0.47);
  part(group, tube, shaft, 0, -318).scale.set(1.12, 1, 0.86);
  const lathe = (profile, material) => {
    const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
    part(group, new THREE.LatheGeometry(points, 36), material).scale.set(1.12, 1, 0.87);
  };
  lathe([[0, -653], [11, -614], [13.7, -604], [13.6, -599]], steel);
  lathe([[13, -398], [14.4, -397], [15, -381], [14, -380], [13, -380]], iron);
  lathe([[14, -393], [15, -392], [15, -390], [14, -389]], steel);
  lathe([[14, -386], [15.5, -385], [15.5, -383], [14, -382]], iron);
  lathe([[13, -66], [17, -64], [18, -60], [20, -6], [18, 12], [0, 14]], iron);
  part(group, new THREE.CylinderGeometry(3, 3.8, 33, 16), edge, 0, -49).rotation.x = Math.PI / 2;
  part(group, new THREE.CylinderGeometry(1.6, 1.6, 33.2, 6), iron, 0, -49).rotation.x = Math.PI / 2;
  head(group, steel, iron, edge);
}

// Sewn glove sections. Each section gives a centre line and two radii. Panels
// and stitching use the same parameterization so they stay on the leather.
function glovePiece(group, materials, sections, axis, panel, rings = 36, sides = 32) {
  const path = curve(sections.map(([x, y, z]) => vec(x, y, z)));
  const radii = curve(sections.map(([, , , a, b]) => vec(a, b, 0)));
  const position = [], uv = [], colors = [], index = [];
  function surface(t, u, offset = 0) {
    const tangent = path.getTangent(t);
    const across = vec().crossVectors(tangent, axis).normalize();
    const up = vec().crossVectors(across, tangent);
    const radius = radii.getPoint(t);
    const th = u * TAU, c = Math.cos(th), s = Math.sin(th);
    const flatten = v => Math.sign(v) * Math.abs(v) ** 0.79;
    const fold = (0.14 + 0.42 * Math.min(1, radius.x / 18)) * noise2(t * 12, c * 2.1 + s);
    return path.getPoint(t).addScaledVector(up, flatten(c) * (radius.x + offset + fold))
      .addScaledVector(across, flatten(s) * (radius.y + offset + fold));
  }
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= sides; i++) {
      const u = i / sides;
      const pos = surface(t, u);
      const cloth = panel(t, u > 0.5 ? u - 1 : u);
      const tint = new THREE.Color(cloth).multiplyScalar(0.9 + 0.19 * noise2(pos.x * 0.086, pos.z * 0.13 + pos.y * 0.09));
      position.push(...pos.toArray()); colors.push(...tint.toArray()); uv.push(u * 0.57, t * 0.41);
      if (i && j) {
        const d = j * (sides + 1) + i, a = d - sides - 2;
        index.push(a, a + 1, d - 1, a + 1, d, d - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index); g.computeVertexNormals();
  part(group, g, materials.hide);
  return (get, stitched = false) => {
    const points = Array.from({ length: 36 }, (_, i) => surface(...get(i / 35), 0.55));
    const seam = curve(points);
    part(group, new THREE.TubeGeometry(seam, 40, 0.77, 6), materials.welt);
    if (stitched) {
      const count = Math.floor(seam.getLength() / 4.1);
      const thread = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.39, 0.39, 1, 5), materials.thread, count);
      const up = vec(0, 1, 0), q = new THREE.Quaternion(), matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const [v, u] = get(t);
        q.setFromUnitVectors(up, seam.getTangent(t));
        matrix.compose(surface(v, u + 0.009, 0.84), q, vec(1, 2.5, 1));
        thread.setMatrixAt(i, matrix);
      }
      group.add(thread);
    }
  };
}

export const WRIST = vec(0.109, 0.044, 0.093);
export function buildAxe(gloveNormal, fabricNormal) {
  const pivot = new THREE.Group();
  const group = new THREE.Group();
  group.scale.setScalar(0.001); pivot.add(group);
  const tool = new THREE.Group(); group.add(tool);
  hardware(tool, fabricNormal);
  const glove = new THREE.Group();
  group.add(glove);
  glove.rotation.x = -0.31;
  glove.position.set(0, -2, 8);

  const materials = {
    hide: selfLit(new THREE.MeshStandardMaterial({
      vertexColors: true, normalMap: gloveNormal, normalScale: new THREE.Vector2(0.098, 0.098), roughness: 0.71
    })),
    welt: selfLit(new THREE.MeshStandardMaterial({ color: 0x493329, roughness: 0.89 })),
    thread: selfLit(new THREE.MeshStandardMaterial({ color: 0xc19c74, roughness: 0.84 }))
  };
  const leather = 0xad7550, palm = 0x734431, pad = 0x58382b, navy = 0x355065, cuff = 0x222224;
  // Palm-down grip astride the socket. The second and third fingers cradle
  // opposite sides of the shaft. The thumb opposes them on the near side.
  const seamAt = t => 0.09 + 0.053 * Math.sin(t * Math.PI);
  const back = glovePiece(glove, materials, [
    [-28, 24, 0, 11, 11], [-4, 26, 8, 22, 31], [21, 29, 20, 27, 40],
    [50, 24, 44, 33, 41], [80, 17, 70, 38, 38], [105, 17, 91, 38, 44],
    [120, 17, 105, 37, 41]
  ], vec(0, 1, 0), (t, u) => {
    if (t > 0.79) return cuff;
    if (u > seamAt(t) || u < -0.28) return leather;
    return t < 0.4 ? navy : pad;
  }, 54, 52);
  back(t => [0.12 + t * 0.67, seamAt(0.12 + t * 0.67)], true);
  back(t => [0.79, t]);
  back(t => [0.405, -0.19 + t * 0.33], true);
  for (let i = 0; i < 4; i++) {
    const x = [-38, -16, 10, 34][i], grip = [-32, -25, 23, 40][i];
    const depth = [43, 56, 51, 39][i];
    const finger = glovePiece(glove, materials, [
      [x + 21, 26, 16, 12, 12], [x + 6, 26, 0, 14.5, 16], [x, 15, -19, 14.7, 15],
      [x, -6, -24, 14, 15], [grip, -depth + 7, -18, 13, 13],
      [grip, -depth, 0, 11.8, 13], [grip, -depth + 6, 12, 10.5, 10], [grip, -depth + 14, 16, 0.5, 0.5]
    ], vec(1, 0, 0), (t, u) => t < 0.25 && Math.abs(u) > 0.18 ? navy : t > 0.41 ? palm : pad, 40, 24);
    finger(t => [0.24, t]); finger(t => [0.52, t]);
  }
  const thumb = glovePiece(glove, materials, [
    [60, 20, 54, 24, 22], [39, 19, 52, 24, 21], [14, 11, 44, 20, 17],
    [-13, 0, 34, 18, 18], [-35, -10, 29, 16, 17],
    [-50, -14, 19, 15, 14], [-58, -14, 17, 11, 11], [-62, -14, 15, 0.4, 0.4]
  ], vec(0, 1, 0), (t, u) => {
    if (t > 0.7 || u > 0.05 || u < -0.33) return leather;
    return t > 0.46 && t < 0.57 ? cuff : navy;
  }, 48, 30);
  thumb(t => [0.46, t]); thumb(t => [0.57, t]); thumb(t => [0.7, t]);
  thumb(t => [0.05 + 0.65 * t, 0.047], true);
  return pivot;
}
