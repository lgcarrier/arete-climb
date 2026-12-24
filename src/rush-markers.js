// Ridge Rush. The wands and their ferrules share a single static mesh.
// The second mesh carries all the printed nylon, including the wind indicators.
import * as THREE from 'three';
import { crestX, crestW, trenchC, heightAt, pathYaw } from './world.js';
import { START, SPLIT, FINISH, FORKS, ICE } from './course.js';
import { hazeProp } from './shaders.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const orange = '#ff481d', cream = '#fff8df', ink = '#162735', teal = '#008686';
const centre = s => crestX(s) + trenchC(s);

// All the emblems and type are printed into one mipmapped atlas. Every
// rectangle gets a small bleed so the seams stay sharp as the gates recede.
function printNylon() {
  const sheet = document.createElement('canvas'), rects = {};
  sheet.width = 1536; sheet.height = 1024;
  const c = sheet.getContext('2d');
  function patch(name, x, y, w, h, color, paint) {
    rects[name] = [x, y, w, h];
    c.save();
    c.translate(x, y);
    c.fillStyle = color; c.fillRect(-7, -7, w + 14, h + 14);
    c.beginPath(); c.rect(0, 0, w, h); c.clip();
    paint();
    c.fillStyle = 'rgba(5,10,15,0.065)';
    for (let i = 0; i < h; i += 5) c.fillRect(0, i, w, 1);
    for (let i = 0; i < w; i += 5) c.fillRect(i, 0, 1, h);
    c.strokeStyle = 'rgba(0,0,0,0.19)'; c.lineWidth = 6;
    c.strokeRect(2, 2, w - 4, h - 4);
    c.strokeStyle = 'rgba(255,246,223,0.55)'; c.lineWidth = 1.4;
    c.setLineDash([5, 3]); c.strokeRect(7, 7, w - 14, h - 14);
    c.restore();
  }
  function polygon(color, ...xy) {
    c.fillStyle = color; c.beginPath(); c.moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) c.lineTo(xy[i], xy[i+1]);
    c.closePath(); c.fill();
  }
  function word(label, x, y, w, h, color = cream) {
    c.save(); c.translate(x, y);
    c.font = 'italic 1000 100px "Arial Black", Arial, sans-serif';
    c.textAlign = 'center'; c.fillStyle = color;
    c.scale(w / c.measureText(label).width, h / 72);
    c.fillText(label, 0, 36);
    c.restore();
  }
  function checks(x, y, size, nx, ny) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      c.fillStyle = (i + j) % 2 ? ink : cream;
      c.fillRect(x + i * size, y + j * size, size, size);
    }
  }
  const types = ['RUSH', 'SPLIT', 'FINISH'];
  types.forEach((name, i) => patch(name, 12 + 232 * i, 12, 216, 660, orange, () => {
    polygon(ink, 0, 0, 216, 0, 216, 118, 0, 173);
    // Offset twin peaks, echoed by the diagonal slashes at the foot.
    polygon(cream, 24, 132, 96, 24, 134, 83, 117, 87, 95, 62, 59, 123);
    polygon(cream, 80, 118, 144, 43, 188, 96, 157, 103, 143, 80, 117, 110);
    c.save(); c.translate(107, 353); c.rotate(-Math.PI/2);
    word(name, 0, 0, 345, 112);
    c.restore();
    if (i === 2) checks(0, 552, 36, 6, 3);
    else for (const y of [591, 639]) polygon(cream, 0, y, 216, y - 56, 216, y - 27, 0, y + 29);
  }));
  ['FAST','SAFE','ICE'].forEach((name, i) => patch(name, 708 + 276 * i, 12, 260, 290, [orange, teal, ink][i], () => {
    if (i === 0) {
      for (const y of [23, 90]) polygon(cream, 45,y+50, 130,y, 215,y+50, 215,y+91, 130,y+43, 45,y+91);
    } else if (i === 1) {
      polygon(cream, 54,46, 130,20, 206,46, 199,119, 176,153, 130,183, 84,153, 61,119);
      polygon(teal, 78,62, 130,44, 182,62, 177,110, 163,134, 130,156, 97,134, 83,110);
      polygon(cream, 87,93, 102,82, 121,100, 158,65, 172,82, 121,133);
    } else {
      c.save(); c.translate(130,102);
      c.lineWidth = 13; c.strokeStyle = cream;
      for (let j = 0; j < 6; j++) {
        c.beginPath(); c.moveTo(0,0); c.lineTo(0,-82);
        c.moveTo(-22,-65); c.lineTo(0,-44); c.lineTo(22,-65);
        c.stroke(); c.rotate(Math.PI/3);
      }
      c.restore();
    }
    word(name, 130, 232, 211, 61);
  }));
  for (const [i, color] of [orange, teal].entries()) {
    patch('fly' + i, 708, 330 + 142 * i, 540, 122, color, () => {
      c.fillStyle = ink; c.fillRect(0, 0, 28, 122);
      c.fillStyle = cream;
      for (const x of [72,112,392]) c.fillRect(x,0,22,122);
    });
  }
  patch('line', 12, 706, 1220, 264, orange, () => {
    checks(0, 0, 53, 4, 5); checks(1008, 0, 53, 4, 5);
    word('FINISH', 610, 132, 651, 158);
  });
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return { map, rects };
}

export function buildRushMarkers(scene) {
  const group = new THREE.Group();
  group.name = 'Ridge Rush'; group.visible = false; scene.add(group);
  const {map, rects} = printNylon();
  const stakes = [], colors = [], normals = [], indices = [];
  const uv = [], faces = [], pieces = [];
  const steel = '#b7c4c9', graphite = '#24303b';

  // Cylinders share topology, then bake all the positions and normals once.
  const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
  const up = V(0,1,0), v = V(), q = new THREE.Quaternion();
  function rod(from, to, radius, paint) {
    const {position, normal} = tube.attributes;
    const start = stakes.length/3, color = new THREE.Color(paint);
    const length = from.distanceTo(to);
    q.setFromUnitVectors(up, v.subVectors(to, from).normalize());
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      v.set(v.x*radius, (v.y+0.5)*length, v.z*radius).applyQuaternion(q).add(from);
      stakes.push(v.x,v.y,v.z);
      v.fromBufferAttribute(normal, i).applyQuaternion(q);
      normals.push(v.x,v.y,v.z); colors.push(color.r,color.g,color.b);
    }
    for (const i of tube.index.array) indices.push(i+start);
  }

  // Local UV runs from the hoist to the free edge and down from the rail.
  // Reverse the print on the left so the lettering always reads uphill.
  function cloth(name, s, origin, width, height, angle, stream = false) {
    const start = uv.length / 2;
    const [x,y,w,h] = rects[name];
    const cols = stream ? 12 : name === 'line' ? 20 : 6, rows = stream ? 2 : h > w*2 ? 12 : 5;
    pieces.push({start, s, origin, width, height, stream, cols, rows,
      dx: width*Math.cos(angle), dz: -width*Math.sin(angle), phase: s*7.89 + origin.x*1.52});
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const u = width > 0 ? i/cols : 1-i/cols;
      uv.push((x + w*u)/map.image.width, 1 - (y + h*j/rows)/map.image.height);
      if (i === cols || j === rows) continue;
      const a = start + j*(cols+1) + i, b = a + cols + 1;
      faces.push(a,b,a+1, a+1,b,b+1);
    }
  }

  function wand(s, offset, height, name, wind = false) {
    const x = centre(s) + offset, y = heightAt(x, -s);
    const marker = name === 'SAFE' ? teal : orange;
    const gate = name === 'RUSH' || name === 'SPLIT' || name === 'FINISH';
    const r = s === FINISH ? 0.027 : gate ? 0.021 : 0.014;
    const at = h => V(x, y+h, -s);
    const band = (lo, hi, scale, color) => rod(at(lo), at(hi), scale*r, color);
    band(-0.28, height, 1, marker);
    band(-0.12, 0.12, 1.19, graphite);
    band(0.12, 0.15, 1.2, steel);
    band(0.22, 0.31, 1.03, cream);
    band(0.34, 0.37, 1.03, cream);
    band(height-0.05, height+0.012, 1.16, graphite);
    if (wind) {
      band(height-0.21, height-0.18, 1.11, steel);
      cloth(marker === teal ? 'fly1' : 'fly0', s, at(height - 0.044), 0.61, 0.15, 0, true);
    }
    if (name && (!wind || gate)) {
      const side = Math.sign(offset), angle = pathYaw(s) + side*0.14;
      const width = (gate ? 0.4 : 0.51)*side;
      const h = gate ? 1.13 : 0.56;
      const top = height - (wind ? 0.25 : 0.055);
      const start = at(top);
      const end = V(x + Math.cos(angle)*width, start.y, -s - Math.sin(angle)*width);
      rod(start, end, 0.0095, graphite);
      for (const t of [top, top-h+0.03]) band(t-0.024, t+0.01, 1.16, graphite);
      cloth(name, s, start, width, h, angle);
    }
    return at(height);
  }

  for (const side of [-1,1]) {
    wand(START+5, 1.18*side, 1.63, 'RUSH', true);
    wand(SPLIT, 1.10*side, 1.74, 'SPLIT', true);
    for (const {start:s, shelter} of FORKS) {
      const name = side === shelter ? 'SAFE' : 'FAST';
      wand(s, 0.93*side, 1.19, name);
      for (const delta of [4.5, 9.5]) wand(s+delta, 0.89*side, 0.85, name, true);
    }
  }
  wand(ICE.start-0.5, -0.9, 1.17, 'ICE');
  wand(ICE.end-0.2, 0.9, 0.93, '', true);
  wand(76, -0.86, 1.02, '', true);

  // Sleeve the right upright over the existing belay wand. Level the lintel
  // over the trench even where the two snow banks differ in height.
  const x = centre(FINISH), z = -FINISH;
  const lintel = heightAt(x,z) + 2.59;
  const belay = 0.55*crestW(FINISH) + 0.1 - trenchC(FINISH);
  const upright = offset => {
    const foot = heightAt(x+offset,z);
    const pole = wand(FINISH, offset, lintel + 0.25 - foot, 'FINISH', true);
    pole.y = lintel;
    return pole;
  };
  const left = upright(-0.95), right = upright(belay);
  rod(left, right, 0.018, graphite);
  cloth('line', FINISH, left, right.x-left.x, 0.4, 0);
  tube.dispose();

  function mesh(g, params) {
    const material = hazeProp(new THREE.MeshStandardMaterial(params));
    const object = new THREE.Mesh(g, material);
    object.castShadow = object.receiveShadow = true;
    group.add(object);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(stakes,3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  mesh(g, {vertexColors:true, roughness:0.53, metalness:0.18});
  const flags = new THREE.BufferGeometry();
  const positions = new THREE.Float32BufferAttribute(uv.length/2 * 3,3).setUsage(THREE.DynamicDrawUsage);
  flags.setAttribute('position', positions);
  flags.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  flags.setIndex(faces);
  mesh(flags, {map, side:THREE.DoubleSide, roughness:0.88,
    emissive:0xffffff, emissiveMap:map, emissiveIntensity:0.14});

  // A loose pennant hangs in a lull, then straightens into the gust. Its
  // lower edge twists around the centreline while its hoist stays pinned.
  let last = null, lastS, gust = 0;
  function update(s, time, dir, strength) {
    if (last === time && s === lastS) return;
    // A light breeze keeps the ribbons off the poles between strong gusts.
    const target = dir * (0.115 + 0.885*Math.min(1, strength/1.7));
    const dt = time - last;
    gust = last == null || dt < 0 ? target : gust + (target-gust)*(1-Math.exp(-dt*8));
    const tension = Math.abs(gust);
    for (const p of pieces) {
      if (last != null && Math.abs(s-p.s) > 28) continue;
      const {origin:o, width, height, cols, rows, phase, dx, dz} = p;
      const reach = Math.tanh(gust*3.1 + 0.08*Math.sin(phase+time*2));
      const drop = Math.sqrt(1-reach*reach);
      let k = p.start;
      for (let j=0; j<=rows; j++) for (let i=0; i<=cols; i++) {
        const u=i/cols, v=j/rows;
        const ripple = Math.sin(phase + time*9 - u*8 + v*(p.stream ? 0.5*(1-u) : 1.3))
          + 0.33*Math.sin(time*16 - u*13 + phase);
        if (p.stream) {
          const span = width*u, edge = height*(0.5-v)*(1-0.96*u);
          positions.setXYZ(k++, o.x + span*reach + 0.043*u*drop*ripple,
            o.y-height*0.5 + edge - drop*span*(0.52+0.45*u) + 0.026*u*ripple,
            o.z - span*drop*0.51 + u*(0.032+0.028*tension)*ripple);
        } else {
          const curtain = p.width > 1 ? Math.sin(u*Math.PI) : u;
          const bow = curtain*v;
          positions.setXYZ(k++, o.x + dx*u + 0.04*gust*bow,
            o.y - height*v - 0.023*bow + 0.006*bow*ripple,
            o.z + dz*u + bow*(0.016+0.014*tension)*ripple);
        }
      }
    }
    positions.needsUpdate = true;
    flags.computeVertexNormals();
    last = time; lastS = s;
  }
  update(START, 0, 1, 0);
  flags.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  flags.computeBoundingSphere(); flags.boundingSphere.radius += 1.4;
  return {group, update};
}
