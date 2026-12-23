/* ตัวเยลลี่ 8 ตัวแบบโมเดล 3D (three.js, WebGL) — ไฟล์ต้นฉบับ
 * สร้าง js/jelly.js ด้วย: tools/build-jelly.sh (รวม three.js ไว้ในไฟล์เดียว ไม่โหลดจากภายนอก)
 * ใช้: const el = Jelly.create('drop', { size: 96 });  container.appendChild(el);
 *      Jelly.jumpAll();  Jelly.setCalm(true|false);  Jelly.setReducedMotion(true|false|null)
 * ใช้ตัววาด WebGL ตัวเดียวร่วมกันทุกตัว แล้วคัดลอกภาพลง canvas ของแต่ละตัว (ไม่ติดขีดจำกัดจำนวน WebGL context ของ Safari)
 */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, SphereGeometry, CapsuleGeometry, LatheGeometry,
  ExtrudeGeometry, Shape, TorusGeometry, CylinderGeometry, BufferGeometry, Float32BufferAttribute, PlaneGeometry,
  MeshPhysicalMaterial, MeshBasicMaterial, CanvasTexture, Color, Vector2, Vector3, Quaternion,
  DirectionalLight, HemisphereLight, Raycaster, PMREMGenerator, SRGBColorSpace, NoToneMapping
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const INK = '#2a2438';
const VIEW = 1.5;          // canvas ใหญ่กว่ากล่อง 1.5 เท่า เพื่อให้กระโดด/แขนเลยขอบได้
const FRAME_H = 2.75;      // ความสูงตัวละครที่พอดีกับกล่อง (หน่วยโลก)
const CENTER_Y = 1.12;

// ---------- รูปทรง ----------
function crescentGeometry(R, rMax, a0, a1) {
  const segU = 72, segV = 24, pos = [], idx = [];
  for (let i = 0; i <= segU; i++) {
    const u = i / segU, a = a0 + (a1 - a0) * u;
    const cx = R * Math.cos(a), cy = R * Math.sin(a);
    const nx = Math.cos(a), ny = Math.sin(a);
    const r = rMax * Math.pow(Math.sin(Math.PI * u), 0.7) + 0.025;
    for (let j = 0; j <= segV; j++) {
      const v = j / segV * Math.PI * 2;
      pos.push(cx + r * Math.cos(v) * nx, cy + r * Math.cos(v) * ny, r * Math.sin(v));
    }
  }
  for (let i = 0; i < segU; i++) for (let j = 0; j < segV; j++) {
    const a = i * (segV + 1) + j, b = a + segV + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function dropGeometry() {
  const pts = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const t = i / n * Math.PI * 0.62;
    pts.push(new Vector2(Math.max(0.0001, 0.86 * Math.sin(t)), 0.9 - 0.86 * Math.cos(t)));
  }
  const p0 = pts[pts.length - 1], c = new Vector2(0.42, 1.78), p1 = new Vector2(0.0001, 2.32);
  for (let i = 1; i <= 18; i++) {
    const t = i / 18, it = 1 - t;
    pts.push(new Vector2(it * it * p0.x + 2 * it * t * c.x + t * t * p1.x, it * it * p0.y + 2 * it * t * c.y + t * t * p1.y));
  }
  return new LatheGeometry(pts, 56);
}

function heartGeometry() {
  const k = 0.02, X = x => (x - 60) * k, Y = y => (106 - y) * k;
  const s = new Shape();
  s.moveTo(X(60), Y(106));
  s.bezierCurveTo(X(30), Y(90), X(14), Y(70), X(18), Y(50));
  s.bezierCurveTo(X(22), Y(33), X(43), Y(29), X(53), Y(40));
  s.bezierCurveTo(X(56), Y(43), X(58), Y(47), X(60), Y(51));
  s.bezierCurveTo(X(62), Y(47), X(64), Y(43), X(67), Y(40));
  s.bezierCurveTo(X(77), Y(29), X(98), Y(33), X(102), Y(50));
  s.bezierCurveTo(X(106), Y(70), X(90), Y(90), X(60), Y(106));
  const depth = 0.42;
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.34, bevelSize: 0.24, bevelSegments: 10, curveSegments: 40 });
  g.translate(0, 0.32, -depth / 2);
  g.computeVertexNormals();
  return g;
}

function sphere(r, sx, sy, sz, x, y, z) {
  const g = new SphereGeometry(r, 48, 32);
  g.scale(sx, sy, sz); g.translate(x, y, z);
  return g;
}

// ทรงแคปซูลจากจุดหนึ่งไปอีกจุด (แขน/ขา)
function limbGeometry(from, to, r) {
  const a = new Vector3(...from), b = new Vector3(...to);
  const dir = b.clone().sub(a), len = dir.length();
  const g = new CapsuleGeometry(r, Math.max(0.001, len), 6, 12);
  g.translate(0, len / 2, 0);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  return g; // จุดเริ่มอยู่ที่ (0,0,0) — วางที่ from
}

// ---------- ตัวละคร ----------
// colors: [สีไล่ 1, 2, 3] · eyes: [[x,y]] หน้าตัว · limbs: {from, to, r, wave}
const TYPES = {
  drop: {
    name: 'หยดน้ำ', colors: ['#4df2ff', '#2f7dff', '#9b4dff'],
    body: () => [dropGeometry()],
    eyes: [[-0.27, 1.0], [0.27, 1.0]], eyeR: 0.21, mouth: [0, 0.68, 0.13],
    limbs: [{ from: [-0.8, 0.88, 0], to: [-1.12, 1.22, 0.05], r: 0.09 }, { from: [0.8, 0.88, 0], to: [1.12, 1.22, 0.05], r: 0.09, wave: true }],
    shadow: 0.85
  },
  mochi: {
    name: 'โมจิ', colors: ['#ff8fd6', '#b66bff', '#5c6bff'],
    body: () => { const g = new RoundedBoxGeometry(1.95, 1.5, 1.4, 8, 0.6); g.translate(0, 0.95, 0); return [g]; },
    eyes: [[-0.27, 1.12], [0.27, 1.12]], eyeR: 0.21, mouth: [0, 0.84, 0.12],
    cheeks: [[-0.6, 0.86], [0.6, 0.86]], cheekColor: '#ff6fa8',
    limbs: [{ from: [-0.38, 0.28, 0.1], to: [-0.38, 0.06, 0.12], r: 0.16 }, { from: [0.38, 0.28, 0.1], to: [0.38, 0.06, 0.12], r: 0.16 },
            { from: [-0.95, 0.85, 0], to: [-1.18, 0.55, 0.05], r: 0.09 }, { from: [0.95, 0.85, 0], to: [1.18, 0.55, 0.05], r: 0.09 }],
    shadow: 1.0
  },
  yolk: {
    name: 'ไข่แดง', colors: ['#ffee3a', '#ffa400', '#ff4d2e'],
    body: () => [sphere(1, 1.12, 0.78, 0.95, 0, 0.8, 0)],
    eyes: [[-0.27, 0.95], [0.27, 0.95]], eyeR: 0.21, mouth: [0, 0.66, 0.15],
    limbs: [{ from: [-1.05, 0.9, 0], to: [-1.38, 1.3, 0.05], r: 0.09, wave: true }, { from: [1.08, 0.75, 0], to: [1.35, 0.48, 0.05], r: 0.09 }],
    shadow: 1.05
  },
  cloud: {
    name: 'ก้อนเมฆ', colors: ['#ffffff', '#86ccff', '#7a7dff'],
    body: () => [sphere(0.56, 1, 1, 0.9, -0.62, 0.72, 0), sphere(0.74, 1, 1, 0.95, 0, 1.02, 0.02), sphere(0.56, 1, 1, 0.9, 0.62, 0.74, 0),
                 sphere(0.5, 1, 1, 0.9, -0.32, 0.5, 0.05), sphere(0.5, 1, 1, 0.9, 0.32, 0.5, 0.05)],
    eyes: [[-0.25, 0.92], [0.25, 0.92]], eyeR: 0.2, mouth: [0, 0.64, 0.12],
    limbs: [], shadow: 1.1
  },
  sprout: {
    name: 'ต้นอ่อน', colors: ['#e6ff3d', '#5fdc3c', '#00b97a'],
    body: () => [sphere(0.82, 1, 1, 1, 0, 1.02, 0)],
    eyes: [[-0.27, 1.04], [0.27, 1.04]], eyeR: 0.21, mouth: [0, 0.74, 0.12],
    limbs: [{ from: [-0.27, 0.32, 0], to: [-0.3, 0.04, 0.05], r: 0.065 }, { from: [0.27, 0.32, 0], to: [0.3, 0.04, 0.05], r: 0.065 },
            { from: [-0.78, 0.92, 0], to: [-1.1, 1.18, 0.05], r: 0.075 }, { from: [0.78, 0.92, 0], to: [1.1, 1.18, 0.05], r: 0.075, wave: true }],
    sprout: true, shadow: 0.8
  },
  peach: {
    name: 'ลูกพีช', colors: ['#ffc93d', '#ff6f5e', '#ff3d9a'],
    body: () => [heartGeometry()],
    eyes: [[-0.27, 1.25], [0.27, 1.25]], eyeR: 0.21, mouth: [0, 0.98, 0.12],
    limbs: [{ from: [-0.95, 1.15, 0], to: [-1.25, 0.85, 0.05], r: 0.09 }, { from: [0.95, 1.15, 0], to: [1.25, 1.5, 0.05], r: 0.09, wave: true }],
    shadow: 0.85
  },
  pebble: {
    name: 'ก้อนกรวด', colors: ['#6dffd0', '#4ea0ff', '#b46bff'],
    body: () => [sphere(1, 1.1, 0.72, 0.9, 0, 0.92, 0)],
    eyes: [[-0.27, 1.02], [0.27, 1.02]], eyeR: 0.21, mouth: [0, 0.74, 0.12],
    limbs: [{ from: [-0.42, 0.34, 0.1], to: [-0.44, 0.06, 0.12], r: 0.16 }, { from: [0.42, 0.34, 0.1], to: [0.44, 0.06, 0.12], r: 0.16 }],
    shadow: 1.0
  },
  moon: {
    name: 'พระจันทร์เสี้ยว', colors: ['#ffee3a', '#ff9f1c', '#ff5c45'],
    body: () => { const g = crescentGeometry(0.78, 0.46, 0.28 * Math.PI, 1.72 * Math.PI); g.translate(0.3, 1.06, 0); return [g]; },
    eyes: [[-0.66, 1.1], [-0.3, 1.1]], eyeR: 0.17, mouth: [-0.48, 0.84, 0.1],
    limbs: [{ from: [-0.92, 0.9, 0], to: [-1.28, 1.2, 0.05], r: 0.08, wave: true }],
    shadow: 0.85
  }
};
const ORDER = ['drop', 'mochi', 'yolk', 'cloud', 'sprout', 'peach', 'pebble', 'moon'];
// จังหวะลอย/หายใจของแต่ละตัวไม่ตรงกัน [ลอย(s), เฟส(s), หายใจ(s)]
const RHYTHM = {
  drop: [3.6, 0.0, 3.1], mochi: [4.2, 1.3, 3.5], yolk: [3.9, 2.1, 2.9], cloud: [4.6, 0.7, 3.8],
  sprout: [3.4, 2.6, 3.3], peach: [4.0, 1.8, 3.0], pebble: [4.4, 3.0, 3.6], moon: [3.8, 0.4, 3.2]
};

// ไล่สีตามแนวทแยง (บนซ้าย → ล่างขวา) ด้วยสีที่จุดยอด
const GDIR = new Vector3(1, -1.15, 0.35).normalize();
function paint(geom, stops, range, offset) {
  const p = geom.attributes.position, cols = new Float32Array(p.count * 3);
  const c = stops.map(h => new Color(h)), tmp = new Color(), v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); if (offset) v.add(offset);
    let t = (v.dot(GDIR) - range[0]) / (range[1] - range[0]);
    t = Math.min(1, Math.max(0, t));
    if (t < 0.55) tmp.copy(c[0]).lerp(c[1], t / 0.55); else tmp.copy(c[1]).lerp(c[2], (t - 0.55) / 0.45);
    cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
  }
  geom.setAttribute('color', new Float32BufferAttribute(cols, 3));
}
function projRange(geoms) {
  let lo = Infinity, hi = -Infinity; const v = new Vector3();
  geoms.forEach(g => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const d = v.fromBufferAttribute(p, i).dot(GDIR); if (d < lo) lo = d; if (d > hi) hi = d; } });
  return [lo, hi];
}

// ---------- วัสดุ/ทรัพยากรร่วม ----------
let R = null; // { renderer, scene, camera, glCanvas, w, h, mats... }
function shared() {
  if (R) return R;
  const glCanvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  } catch (e) { R = { failed: true }; return R; }
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);
  const w = 256, h = 256;
  renderer.setSize(w, h, false);
  const scene = new Scene();
  const pm = new PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  scene.add(new HemisphereLight(0xffffff, 0xd8d0ff, 0.35));
  const key = new DirectionalLight(0xffffff, 1.25); key.position.set(-2.5, 4, 5); scene.add(key);
  const rim = new DirectionalLight(0xfff2f8, 0.7); rim.position.set(3, 2, -3); scene.add(rim);
  const fov = 28;
  const dist = (FRAME_H * VIEW / 2) / Math.tan(fov / 2 * Math.PI / 180);
  const camera = new PerspectiveCamera(fov, 1, 0.1, 50);
  camera.position.set(0, CENTER_Y + 0.35, dist); camera.lookAt(0, CENTER_Y, 0);

  const sc = document.createElement('canvas'); sc.width = sc.height = 64;
  const g2 = sc.getContext('2d'), rg = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(60,50,80,0.32)'); rg.addColorStop(1, 'rgba(60,50,80,0)');
  g2.fillStyle = rg; g2.fillRect(0, 0, 64, 64);
  const shadowTex = new CanvasTexture(sc);

  R = {
    renderer, scene, camera, glCanvas, w, h,
    shadowGeo: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    shadowMat: new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    eyeWhite: new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.6 }),
    ink: new MeshPhysicalMaterial({ color: INK, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.25 }),
    glint: new MeshBasicMaterial({ color: 0xffffff }),
    eyeGeo: new SphereGeometry(1, 32, 24),
    raycaster: new Raycaster()
  };
  glCanvas.addEventListener('webglcontextlost', e => { e.preventDefault(); R.lost = true; });
  glCanvas.addEventListener('webglcontextrestored', () => { R.lost = false; });
  return R;
}
function bodyMaterial() {
  return new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.4 });
}

// สร้างโมเดลของตัวละครหนึ่งตัว
function buildModel(type) {
  const S = shared(), t = TYPES[type];
  const root = new Group();          // ตำแหน่งบนพื้น
  const mover = new Group();         // ลอย/กระโดด
  const squash = new Group();        // ยืดหด (จุดหมุนที่พื้น)
  const turn = new Group();          // หมุนซ้ายขวา/ก้มเงย (จุดหมุนกลางตัว)
  const inner = new Group();
  turn.position.y = CENTER_Y; inner.position.y = -CENTER_Y;
  root.add(mover); mover.add(squash); squash.add(turn); turn.add(inner);

  const shadow = new Mesh(S.shadowGeo, S.shadowMat);
  shadow.scale.set(t.shadow * 2.2, 1, t.shadow * 1.1); shadow.position.y = 0.002;
  root.add(shadow);

  const mat = bodyMaterial();
  const bodyGeoms = t.body();
  const range = projRange(bodyGeoms);
  const bodyMeshes = bodyGeoms.map(g => { paint(g, t.colors, range); const m = new Mesh(g, mat); inner.add(m); return m; });

  // แขนขา
  let wave = null;
  t.limbs.forEach(l => {
    const g = limbGeometry(l.from, l.to, l.r);
    paint(g, t.colors, range, new Vector3(...l.from));
    const pivot = new Group(); pivot.position.set(...l.from);
    pivot.add(new Mesh(g, mat)); inner.add(pivot);
    if (l.wave) wave = { pivot, side: Math.sign(l.to[0] - l.from[0]) };
  });

  // ต้นอ่อน: ก้านและใบ
  if (t.sprout) {
    const leafMat = new MeshPhysicalMaterial({ color: '#3fc23a', roughness: 0.4, clearcoat: 0.5, envMapIntensity: 0.4 });
    const stem = new Mesh(new CylinderGeometry(0.045, 0.05, 0.3, 12), leafMat); stem.position.set(0, 1.95, 0); inner.add(stem);
    [-1, 1].forEach(sd => {
      const leaf = new Mesh(new SphereGeometry(0.3, 24, 16), leafMat);
      leaf.scale.set(1.15, 0.28, 0.6); leaf.position.set(sd * 0.3, 2.12, 0); leaf.rotation.z = sd * 0.45;
      inner.add(leaf);
    });
  }

  // หน้า: วางบนผิวตัวด้วยการยิงรังสีจากด้านหน้า
  root.updateMatrixWorld(true);
  const hit = (x, y) => {
    // ยิงในพิกัดของ inner (ตัว inner อยู่ใต้ turn ที่ยกขึ้น CENTER_Y)
    S.raycaster.set(inner.localToWorld(new Vector3(x, y, 10)), new Vector3(0, 0, -1));
    const h = S.raycaster.intersectObjects(bodyMeshes, false)[0];
    if (!h) return { p: new Vector3(x, y, 0.8), n: new Vector3(0, 0, 1) };
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    n.lerp(new Vector3(0, 0, 1), 0.45).normalize(); // หันหน้ามาทางกล้องมากขึ้นเล็กน้อย
    return { p: inner.worldToLocal(h.point.clone()), n };
  };
  const face = new Group(); inner.add(face);
  const orient = (obj, n) => obj.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n);
  const eyes = t.eyes.map(([x, y]) => {
    const { p, n } = hit(x, y);
    const g = new Group(); g.position.copy(p).addScaledVector(n, t.eyeR * 0.25); orient(g, n);
    const lid = new Group(); g.add(lid);
    const white = new Mesh(S.eyeGeo, S.eyeWhite); white.scale.set(t.eyeR, t.eyeR, t.eyeR * 0.7); lid.add(white);
    const pupil = new Group(); lid.add(pupil);
    const pr = t.eyeR * 0.52;
    const pm = new Mesh(S.eyeGeo, S.ink); pm.scale.set(pr, pr, pr * 0.6); pm.position.z = t.eyeR * 0.55; pupil.add(pm);
    const gl = new Mesh(S.eyeGeo, S.glint); const gr = pr * 0.3; gl.scale.set(gr, gr, gr * 0.5); gl.position.set(-pr * 0.35, pr * 0.38, t.eyeR * 0.55 + pr * 0.45); pupil.add(gl);
    pupil.position.set(t.eyeR * 0.08, -t.eyeR * 0.06, 0);
    face.add(g);
    return { lid, pupil, base: pupil.position.clone() };
  });
  // ปาก: ส่วนโค้งของวงแหวน (ยิ้ม)
  const mh = hit(t.mouth[0], t.mouth[1]);
  const arc = Math.PI * 0.62;
  const mouth = new Mesh(new TorusGeometry(t.mouth[2], 0.032, 10, 24, arc), S.ink);
  const mg = new Group(); mg.position.copy(mh.p).addScaledVector(mh.n, 0.045); orient(mg, mh.n);
  mouth.rotation.z = -Math.PI / 2 - arc / 2; mouth.position.y = t.mouth[2]; // จุดต่ำสุดของส่วนโค้งอยู่ที่จุดบนผิว
  const mouthWrap = new Group(); mouthWrap.add(mouth); mg.add(mouthWrap); face.add(mg);
  // แก้ม
  (t.cheeks || []).forEach(([x, y]) => {
    const h = hit(x, y);
    const ck = new Mesh(S.eyeGeo, new MeshBasicMaterial({ color: t.cheekColor, transparent: true, opacity: 0.55 }));
    ck.scale.set(0.15, 0.085, 0.02); ck.position.copy(h.p).addScaledVector(h.n, 0.015); orient(ck, h.n);
    face.add(ck);
  });

  root.visible = false;
  S.scene.add(root);
  return { root, mover, squash, turn, eyes, mouthWrap, wave, shadow, materials: [mat] };
}

// ---------- สถานะรวม ----------
let all = [];
const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let rmOverride = null, calm = false;
const pointer = { x: 0, y: 0, active: false, releaseAt: 0 };
let running = false, last = 0, dirtyAll = true;

function reduced() { return rmOverride !== null ? rmOverride : !!(mq && mq.matches); }
function motionAllowed() { return !reduced() && !calm; }
function applyRootClasses() {
  const r = document.documentElement;
  r.classList.toggle('jelly-rm', reduced());
  r.classList.toggle('jelly-calm', calm);
}

class Instance {
  constructor(type, el, canvas) {
    this.type = type; this.el = el; this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.m = buildModel(type);
    const rh = RHYTHM[type];
    this.fd = rh[0]; this.ph = rh[1]; this.bd = rh[2];
    this.s = 0; this.vs = 0; this.y = 0; this.vy = 0; this.air = false; this.pending = null;
    this.ex = 0; this.ey = 0;          // ทิศมองตามนิ้ว (-1..1)
    this.drag = 0; this.vdrag = 0;     // หมุนด้วยการลากนิ้ว (เรเดียน)
    this.blink = 0; this.blinkTimer = 0;
    this.floatY = 0; this.dirty = true;
  }
  tap() {
    if (!motionAllowed()) return;
    this.vs += 2.6;
    if (!this.air) { this.vy = 2.6; this.air = true; }
    wake();
  }
  jump(now) {
    if (!motionAllowed()) return;
    this.s = 0.12; this.vs = 0; this.pending = now + 130; wake();
  }
  reset() {
    this.s = this.vs = this.y = this.vy = this.ex = this.ey = this.drag = this.vdrag = this.floatY = 0;
    this.air = false; this.pending = null; this.dirty = true; wake();
  }
  scheduleBlink() {
    clearTimeout(this.blinkTimer);
    const wait = (calm ? 3500 : 2000) + Math.random() * 4500;
    this.blinkTimer = setTimeout(() => {
      if (!this.el.isConnected) return;
      this.setBlink(true);
      setTimeout(() => {
        this.setBlink(false);
        if (Math.random() < 0.2) setTimeout(() => { this.setBlink(true); setTimeout(() => this.setBlink(false), 110); }, 170);
        this.scheduleBlink();
      }, 120);
    }, wait);
  }
  setBlink(on) { this.blink = on ? 1 : 0; this.el.classList.toggle('is-blink', on); this.dirty = true; wake(); }

  update(dt, now) {
    const t = now / 1000, move = motionAllowed(), m = this.m;
    if (this.pending && now >= this.pending) { this.pending = null; this.air = true; this.vy = 5.4; this.vs = -2.2; }
    // สปริงยืดหด + แรงโน้มถ่วง
    const a = -260 * this.s - 9 * this.vs;
    this.vs += a * dt; this.s += this.vs * dt;
    if (this.air) {
      this.vy -= 22 * dt; this.y += this.vy * dt;
      if (this.y <= 0 && this.vy < 0) { this.vs += Math.min(3, -this.vy * 0.5); this.y = 0; this.vy = 0; this.air = false; }
    }
    const hop = this.el.classList.contains('is-hop') && move;
    let fy = 0, br = 0;
    if (hop) {
      const u = (t % 1.1) / 1.1; fy = Math.max(0, Math.sin(u * Math.PI)) * 0.32; br = -Math.cos(u * Math.PI * 2) * 0.04;
    } else if (move) {
      fy = (Math.sin((t + this.ph) / this.fd * Math.PI * 2) * 0.5 + 0.5) * 0.12;
      br = Math.sin((t + this.ph * 0.7) / this.bd * Math.PI * 2) * 0.035;
    } else if (calm && !reduced()) {
      br = Math.sin((t + this.ph * 0.7) / 7 * Math.PI * 2) * 0.012;  // โหมดสงบ: หายใจช้าๆ เบาๆ
    }
    this.floatY = fy;
    const stretch = this.air ? -Math.min(0.07, Math.abs(this.vy) * 0.012) : 0;
    const sq = Math.max(-0.2, Math.min(0.22, this.s + stretch)) + br;
    m.mover.position.y = this.y + fy;
    m.squash.scale.set(1 + sq, 1 - sq, 1 + sq * 0.6);
    const lift = this.y + fy;
    m.shadow.material.opacity = 1;
    m.root.children[1].scale.set(TYPES[this.type].shadow * 2.2 * (1 - Math.min(0.4, lift * 0.5)), 1, TYPES[this.type].shadow * 1.1 * (1 - Math.min(0.4, lift * 0.5)));

    // มองตามนิ้ว: หันทั้งตัว + เลื่อนลูกตา
    let tx = 0, ty = 0;
    if (move && (pointer.active || now < pointer.releaseAt)) {
      const r = this.el.getBoundingClientRect();
      if (r.width) {
        const dx = pointer.x - (r.left + r.width / 2), dy = pointer.y - (r.top + r.height * 0.45);
        const dist = Math.hypot(dx, dy) || 1, k = Math.min(1, dist / 160);
        tx = dx / dist * k; ty = dy / dist * k;
      }
    }
    const lerp = 1 - Math.exp(-dt * 10);
    this.ex += (tx - this.ex) * lerp; this.ey += (ty - this.ey) * lerp;
    // ลากนิ้วเพื่อหมุน: ปล่อยแล้วหมุนต่อเล็กน้อยและกลับมาหันหน้า
    if (!this.dragging) {
      this.vdrag += (-this.drag * 30 - this.vdrag * 6) * dt;
      this.drag += this.vdrag * dt;
      if (Math.abs(this.drag) < 0.0005 && Math.abs(this.vdrag) < 0.001) { this.drag = 0; this.vdrag = 0; }
    }
    const sway = move ? Math.sin((t + this.ph) * 0.55) * 0.22 : 0;   // แกว่งช้าๆ ให้เห็นมิติ
    m.turn.rotation.y = sway + this.ex * 0.45 + this.drag;
    m.turn.rotation.x = this.ey * 0.25;
    const er = TYPES[this.type].eyeR;
    m.eyes.forEach(e => {
      e.pupil.position.set(e.base.x + this.ex * er * 0.32, e.base.y - this.ey * er * 0.3, 0);
      e.lid.scale.y = this.blink ? 0.1 : 1;
    });
    m.mouthWrap.scale.y = calm ? 0.35 : 1;
    // โบกมือ (2.6 วินาที/รอบ)
    if (m.wave) {
      let r = 0;
      if (move) {
        const u = ((t + this.ph) % 2.6) / 2.6;
        if (u > 0.6) r = Math.sin((u - 0.6) / 0.4 * Math.PI * 3) * 0.35 * Math.sin((u - 0.6) / 0.4 * Math.PI);
      }
      m.wave.pivot.rotation.z = r * m.wave.side;
    }
  }
  busy() {
    return this.air || this.pending || Math.abs(this.s) > 0.001 || Math.abs(this.vs) > 0.01 ||
      Math.abs(this.ex) > 0.01 || Math.abs(this.ey) > 0.01 || this.dragging || Math.abs(this.drag) > 0.001;
  }
  // ขนาด canvas ที่ต้องวาด (พิกเซล) หรือ 0 ถ้าอยู่นอกจอ
  measure() {
    const rect = this.el.getBoundingClientRect();
    if (!rect.width || rect.bottom < -rect.height || rect.top > innerHeight + rect.height) return 0; // อยู่นอกจอ ไม่วาด
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const px = Math.max(16, Math.round(rect.width * VIEW * dpr));
    // เช็กความสูงด้วย: canvas ใหม่มีขนาดเริ่มต้น 300×150 ถ้า px = 300 พอดี ความสูงจะค้างที่ 150
    if (this.canvas.width !== px || this.canvas.height !== px) { this.canvas.width = px; this.canvas.height = px; }
    return px;
  }
  // วาดลงช่องหนึ่งของแผ่นรวม (x, y นับจากมุมซ้ายบน)
  render(x, y, px) {
    const S = R, gy = S.h - y - px;
    this.m.root.visible = true;
    S.renderer.setViewport(x, gy, px, px); S.renderer.setScissor(x, gy, px, px);
    S.renderer.clear();
    S.renderer.render(S.scene, S.camera);
    this.m.root.visible = false;
  }
  blit(x, y, px) {
    this.ctx.clearRect(0, 0, px, px);
    this.ctx.drawImage(R.glCanvas, x, y, px, px, 0, 0, px, px);
    this.dirty = false;
  }
}

// วาดทุกตัวลงแผ่นรวมแผ่นเดียว แล้วค่อยคัดลอกออกทีเดียว (ลดการรอ GPU จากการคัดลอกทีละตัว)
function drawBatch(list) {
  const S = R;
  const max = Math.min(4096, S.renderer.capabilities.maxTextureSize || 4096);
  const items = [];
  let need = 0;
  for (const j of list) { const px = j.measure(); if (px) { items.push([j, px]); need = Math.max(need, px); } }
  if (!items.length) return;
  // จัดเป็นแถวในความกว้าง W
  const W = Math.min(max, Math.max(1024, need));
  let x = 0, y = 0, rowH = 0;
  const pos = items.map(([j, px]) => { if (x + px > W) { x = 0; y += rowH; rowH = 0; } const p = [x, y]; x += px; rowH = Math.max(rowH, px); return p; });
  const H = Math.min(max, y + rowH);
  if (W > S.w || H > S.h) { S.w = Math.max(S.w, W); S.h = Math.max(S.h, H); S.renderer.setSize(S.w, S.h, false); }
  let start = 0;
  const flush = (end) => { for (let i = start; i < end; i++) items[i][0].blit(pos[i][0], pos[i][1] - pos[start][1], items[i][1]); start = end; };
  for (let i = 0; i < items.length; i++) {
    // ถ้าแผ่นไม่พอ (จอใหญ่มาก) คัดลอกส่วนที่วาดแล้วออกก่อน แล้วเริ่มใหม่จากบนสุด
    if (pos[i][1] - pos[start][1] + items[i][1] > S.h) flush(i);
    items[i][0].render(pos[i][0], pos[i][1] - pos[start][1], items[i][1]);
  }
  flush(items.length);
}

// ---------- ลูป ----------
function wake() { if (running) return; running = true; last = 0; requestAnimationFrame(loop); }
function loop(now) {
  const dt = last ? Math.min(1 / 30, (now - last) / 1000) : 1 / 60;
  last = now;
  if (!R || R.failed || R.lost) { running = false; return; }
  const animate = !reduced();          // โหมดลดการเคลื่อนไหว: วาดเฉพาะตอนกะพริบตา
  let any = false;
  const list = [];
  for (const j of all) {
    if (!j.el.isConnected) continue;
    if (animate || j.dirty || dirtyAll) { j.update(dt, now); list.push(j); }
  }
  drawBatch(list);
  for (const j of all) if (j.el.isConnected && (animate || j.busy() || j.dirty)) any = true;
  dirtyAll = false;
  if (any || pointer.active || now < pointer.releaseAt) requestAnimationFrame(loop); else running = false;
}

function onPointer(e) {
  if (e.type === 'pointermove' && !pointer.active && e.pointerType !== 'mouse') return;
  pointer.x = e.clientX; pointer.y = e.clientY;
  if (e.pointerType === 'mouse' && e.type === 'pointermove') pointer.releaseAt = performance.now() + 1200;
  else pointer.active = true;
  if (motionAllowed()) wake();
}
function onPointerEnd() { pointer.active = false; pointer.releaseAt = performance.now() + 1200; wake(); }
document.addEventListener('pointerdown', onPointer, { passive: true });
document.addEventListener('pointermove', onPointer, { passive: true });
document.addEventListener('pointerup', onPointerEnd, { passive: true });
document.addEventListener('pointercancel', onPointerEnd, { passive: true });
document.addEventListener('mouseleave', onPointerEnd, { passive: true });
if (mq) {
  const onMq = () => { applyRootClasses(); if (!motionAllowed()) all.forEach(j => j.reset()); dirtyAll = true; wake(); };
  if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
}
window.addEventListener('resize', () => { dirtyAll = true; wake(); });
window.addEventListener('scroll', () => { if (reduced()) { dirtyAll = true; wake(); } }, { passive: true });

// ลากนิ้วซ้าย-ขวาบนตัวเพื่อหมุน, แตะเฉยๆ = กระโดด
function bindTouch(inst) {
  const el = inst.el;
  let sx = 0, sy = 0, lastX = 0, lastT = 0, moved = false, id = null;
  el.addEventListener('pointerdown', e => {
    id = e.pointerId; sx = lastX = e.clientX; sy = e.clientY; lastT = performance.now(); moved = false;
  });
  el.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx;
    if (!moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - sy)) {
      moved = true; inst.dragging = true;
      try { el.setPointerCapture(id); } catch (err) { /* ไม่รองรับ */ }
    }
    if (moved && motionAllowed()) {
      const now = performance.now(), d = (e.clientX - lastX) * 0.025;
      inst.drag += d; inst.vdrag = d / Math.max(0.008, (now - lastT) / 1000);
      lastX = e.clientX; lastT = now; wake();
    }
  });
  const end = e => {
    if (e.pointerId !== id) return;
    if (!moved && e.type === 'pointerup') inst.tap();
    inst.dragging = false; id = null; wake();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- API ----------
const Jelly = {
  types: ORDER.slice(),
  name: type => TYPES[type].name,
  create(type, opts) {
    opts = opts || {};
    if (!TYPES[type]) throw new Error('unknown jelly: ' + type);
    const el = document.createElement('div');
    el.className = 'jelly jelly--' + type;
    if (opts.size) { el.style.width = opts.size + 'px'; el.style.height = opts.size + 'px'; }
    const S = shared();
    if (S.failed) { el.classList.add('jelly-nogl'); return el; }  // เครื่องไม่รองรับ WebGL: ไม่แสดงตัว
    const canvas = document.createElement('canvas');
    canvas.className = 'j-canvas'; canvas.setAttribute('aria-hidden', 'true');
    el.appendChild(canvas);
    const inst = new Instance(type, el, canvas);
    el._jelly = inst;
    if (opts.tappable !== false) bindTouch(inst);
    all.push(inst);
    inst.scheduleBlink();
    applyRootClasses();
    wake();
    return el;
  },
  jumpAll() { const now = performance.now(); all.forEach(j => { if (j.el.isConnected) j.jump(now); }); },
  setCalm(on) { calm = !!on; applyRootClasses(); if (calm) all.forEach(j => j.reset()); dirtyAll = true; wake(); },
  isCalm: () => calm,
  setReducedMotion(v) {
    rmOverride = (v === null || v === undefined) ? null : !!v;
    applyRootClasses();
    if (!motionAllowed()) all.forEach(j => j.reset());
    dirtyAll = true; wake();
  },
  isReducedMotion: reduced,
  // เด้งเบาๆ ไม่กระโดด (เช่น ตอนเลือกคำตอบ)
  nudge(el) { const inst = el && el._jelly; if (!inst || !motionAllowed()) return; inst.vs += 1.5; wake(); },
  destroy(el) {
    const inst = el && el._jelly;
    if (!inst) { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
    clearTimeout(inst.blinkTimer);
    all = all.filter(j => j !== inst);
    R.scene.remove(inst.m.root);
    inst.m.root.traverse(o => { if (o.isMesh && o.geometry !== R.eyeGeo && o.geometry !== R.shadowGeo) o.geometry.dispose(); });
    inst.m.materials.forEach(m => m.dispose());
    if (el.parentNode) el.parentNode.removeChild(el);
  },
  // สำหรับทดสอบ: สถานะการเคลื่อนไหวของตัวหนึ่ง
  debug(el) {
    const j = el && el._jelly; if (!j) return null;
    return { y: j.y, s: j.s, vs: j.vs, floatY: j.floatY, air: j.air, yaw: j.m.turn.rotation.y, blink: j.blink,
             wave: j.m.wave ? j.m.wave.pivot.rotation.z : null, pupilX: j.m.eyes[0].pupil.position.x };
  },
  supported: () => !shared().failed
};
window.Jelly = Jelly;
