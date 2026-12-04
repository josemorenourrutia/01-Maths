import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

type OperacionCSG = 'union' | 'interseccion' | 'diferencia' | 'smooth';
type PrimitivaImplicita = 'esfera' | 'cilindro_z' | 'cilindro_x' | 'cubo_suave' | 'toro' | 'paraboloide';

interface Module9State {
  operacion: OperacionCSG;
  s1Tipo: PrimitivaImplicita;
  s2Tipo: PrimitivaImplicita;
  r1: number;
  r2: number;
  smoothK: number;
  tx: number;
  ty: number;
  tz: number;
  mostrarSolido: boolean;
  mostrarGhostS1: boolean;
  mostrarGhostS2: boolean;
  mostrarWireframe: boolean;
  mostrarAristaCorte: boolean;
  mostrarGizmo: boolean;
}

const DOMAIN_MAX = 3.8;
const MAX_N = 72;
const MAX_TRIS = 1_400_000;

const GHOST_U = 48;
const GHOST_V = 32;
const GHOST_MAX_VERTS = (GHOST_U + 1) * (GHOST_V + 1) * 6;

type Pt3 = [number, number, number];

function describirPrimitivaLatex(
  tipo: PrimitivaImplicita,
  r: number,
  tx = 0,
  ty = 0,
  tz = 0
): string {
  const fmt = (n: number) => (Math.abs(n) < 1e-2 ? '0' : n.toFixed(2));
  const sq = (v: string, d: number) => {
    if (Math.abs(d) < 1e-2) return `${v}^2`;
    return `(${v} ${d > 0 ? '-' : '+'} ${fmt(Math.abs(d))})^2`;
  };
  const lin = (v: string, d: number) => {
    if (Math.abs(d) < 1e-2) return v;
    return `(${v} ${d > 0 ? '-' : '+'} ${fmt(Math.abs(d))})`;
  };

  switch (tipo) {
    case 'esfera':
      return `${sq('x', tx)} + ${sq('y', ty)} + ${sq('z', tz)} - ${fmt(r)}^2`;
    case 'cilindro_z':
      return `${sq('x', tx)} + ${sq('y', ty)} - ${fmt(r)}^2`;
    case 'cilindro_x':
      return `${sq('y', ty)} + ${sq('z', tz)} - ${fmt(r)}^2`;
    case 'cubo_suave':
      return `${lin('x', tx)}^4 + ${lin('y', ty)}^4 + ${lin('z', tz)}^4 - ${fmt(r)}^4`;
    case 'toro': {
      const R = r;
      const tube = r * 0.38;
      return `\\left(\\sqrt{${sq('x', tx)} + ${sq('y', ty)}} - ${fmt(R)}\\right)^2 + ${sq('z', tz)} - ${fmt(tube)}^2`;
    }
    case 'paraboloide':
      return `${sq('x', tx)} + ${sq('y', ty)} - ${lin('z', tz - r * 0.6)}`;
  }
}

function obtenerInfoCSG(st: Module9State): {
  titulo: string;
  detalle: string;
  latexOp: string;
  latexF1: string;
  latexF2: string;
  color: string;
} {
  const f1 = describirPrimitivaLatex(st.s1Tipo, st.r1, 0, 0, 0);
  const f2 = describirPrimitivaLatex(st.s2Tipo, st.r2, st.tx, st.ty, st.tz);

  if (st.operacion === 'union') {
    return {
      titulo: 'Unión Booleana (S₁ ∪ S₂)',
      detalle: 'Conjunto de puntos donde F₁ ≤ 0 o F₂ ≤ 0. Combina ambos volúmenes.',
      latexOp: `F_{\\cup}(x,y,z) = \\min\\big(F_1,\\, F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#38bdf8'
    };
  }
  if (st.operacion === 'interseccion') {
    return {
      titulo: 'Intersección Booleana (S₁ ∩ S₂)',
      detalle: 'Conjunto común donde simultáneamente F₁ ≤ 0 y F₂ ≤ 0.',
      latexOp: `F_{\\cap}(x,y,z) = \\max\\big(F_1,\\, F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#10b981'
    };
  }
  if (st.operacion === 'diferencia') {
    return {
      titulo: 'Diferencia Booleana (S₁ \\ S₂)',
      detalle: 'Resta el interior de S₂ al sólido S₁ mediante F₁ ≤ 0 y -F₂ ≤ 0.',
      latexOp: `F_{\\setminus}(x,y,z) = \\max\\big(F_1,\\, -F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#f43f5e'
    };
  }
  return {
    titulo: 'Unión Suave / Smooth Blend (C¹)',
    detalle: 'Transición polinómica cuadrática de radio k que elimina aristas vivas.',
    latexOp: `F_k = \\min(F_1, F_2) - \\frac{\\max(${st.smoothK.toFixed(2)} - |F_1 - F_2|, 0)^2}{4(${st.smoothK.toFixed(2)})}`,
    latexF1: `F_1 = ${f1}`,
    latexF2: `F_2 = ${f2}`,
    color: '#a855f7'
  };
}

const CORNER_OFFSETS: [number, number, number][] = [
  [0, 0, 0], // 0
  [1, 0, 0], // 1
  [0, 1, 0], // 2
  [1, 1, 0], // 3
  [0, 0, 1], // 4
  [1, 0, 1], // 5
  [0, 1, 1], // 6
  [1, 1, 1]  // 7
];

const KUHN_TETS: [number, number, number, number][] = [
  [0, 1, 3, 7],
  [0, 1, 5, 7],
  [0, 4, 5, 7],
  [0, 4, 6, 7],
  [0, 2, 6, 7],
  [0, 2, 3, 7]
];

export async function mountImplicitCsgModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<() => void> {
  hudLegend.innerHTML = `
    <strong>9. CSG Implícito (F(x,y,z) ≤ 0):</strong> Unión, Intersección, Diferencia y Smooth Blend<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>9. CSG mediante Ecuaciones Implícitas</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Álgebra booleana de campos escalares y extracción hermética
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Operación Booleana y Primitivas</div>
      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Operación CSG:</div>
      <select id="m9OpSelect" style="margin-bottom:8px;">
        <option value="diferencia">Diferencia (S₁ \\ S₂ — Perforación / Vaciado)</option>
        <option value="interseccion">Intersección (S₁ ∩ S₂ — Volumen Común)</option>
        <option value="union">Unión (S₁ ∪ S₂ — Fusión)</option>
        <option value="smooth">Unión Suave (Smooth Blend C¹)</option>
      </select>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <div>
          <div style="font-size:11px; color:#38bdf8; margin-bottom:3px;">Sólido base S₁:</div>
          <select id="m9S1Select">
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Supercuádrica (Cubo)</option>
            <option value="toro">Toroide</option>
            <option value="cilindro_z">Cilindro Z</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
        <div>
          <div style="font-size:11px; color:#c084fc; margin-bottom:3px;">Sólido operador S₂:</div>
          <select id="m9S2Select">
            <option value="cilindro_z">Cilindro Z</option>
            <option value="cilindro_x">Cilindro X</option>
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Supercuádrica (Cubo)</option>
            <option value="toro">Toroide</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Formulación Implícita</div>
      <div class="math-out" id="m9OpRender" style="margin-bottom:6px;"></div>
      <div class="math-out" id="m9F1Render" style="margin-bottom:4px; font-size:11px;"></div>
      <div class="math-out" id="m9F2Render" style="margin-bottom:8px; font-size:11px;"></div>
      <div class="clasif-banner" id="m9Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m9TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m9TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Dimensiones y Mezcla</div>
      <div id="m9SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div class="card-title" style="margin-bottom:0;">4. Posición de S₂ (Gizmo 3D + Sliders)</div>
        <button type="button" id="m9BtnReset" style="padding:3px 8px; font-size:11px; background:#272730;">Centrar</button>
      </div>
      <div id="m9TransBox" style="display:flex; flex-direction:column; gap:7px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div class="card-title">5. Visualización</div>
      <div style="display:flex; flex-direction:column; gap:4px;">
        <label class="check-row">
          <input type="checkbox" id="m9ChkSolido" checked />
          Mostrar superficie CSG resultante
        </label>
        <label class="check-row">
          <input type="checkbox" id="m9ChkArista" checked />
          Resaltar arista de corte tubular (F₁ = 0 ∧ F₂ = 0)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m9ChkGhostS2" checked />
          Mostrar contorno de referencia S₂ (violeta)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m9ChkGhostS1" />
          Mostrar contorno de referencia S₁ (cian)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m9ChkWire" />
          Mostrar malla de extracción (triangulación)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m9ChkGizmo" checked />
          Mostrar gizmo 3D en S₂
        </label>
      </div>
    </div>
  `;

  const opSelect = panel.querySelector('#m9OpSelect') as HTMLSelectElement;
  const s1Select = panel.querySelector('#m9S1Select') as HTMLSelectElement;
  const s2Select = panel.querySelector('#m9S2Select') as HTMLSelectElement;
  const opRender = panel.querySelector('#m9OpRender') as HTMLElement;
  const f1Render = panel.querySelector('#m9F1Render') as HTMLElement;
  const f2Render = panel.querySelector('#m9F2Render') as HTMLElement;
  const banner = panel.querySelector('#m9Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m9TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m9TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m9SlidersBox') as HTMLElement;
  const transBox = panel.querySelector('#m9TransBox') as HTMLElement;
  const btnReset = panel.querySelector('#m9BtnReset') as HTMLButtonElement;

  const chkSolido = panel.querySelector('#m9ChkSolido') as HTMLInputElement;
  const chkArista = panel.querySelector('#m9ChkArista') as HTMLInputElement;
  const chkGhostS2 = panel.querySelector('#m9ChkGhostS2') as HTMLInputElement;
  const chkGhostS1 = panel.querySelector('#m9ChkGhostS1') as HTMLInputElement;
  const chkWire = panel.querySelector('#m9ChkWire') as HTMLInputElement;
  const chkGizmo = panel.querySelector('#m9ChkGizmo') as HTMLInputElement;

  const state: Module9State = {
    operacion: 'diferencia',
    s1Tipo: 'esfera',
    s2Tipo: 'cilindro_z',
    r1: 2.3,
    r2: 1.15,
    smoothK: 0.45,
    tx: 0.75,
    ty: 0,
    tz: 0,
    mostrarSolido: true,
    mostrarGhostS1: false,
    mostrarGhostS2: true,
    mostrarWireframe: false,
    mostrarAristaCorte: true,
    mostrarGizmo: true
  };

  const L = DOMAIN_MAX;
  lab.limpiarEscena(L);

  const prevNear = lab.camera.near;
  lab.camera.near = 0.04;
  lab.camera.updateProjectionMatrix();

  const triPos = new Float32Array(MAX_TRIS * 9);
  const triNorm = new Float32Array(MAX_TRIS * 9);

  const csgGeo = new THREE.BufferGeometry();
  csgGeo.setAttribute('position', new THREE.BufferAttribute(triPos, 3));
  csgGeo.setAttribute('normal', new THREE.BufferAttribute(triNorm, 3));

  const csgMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0x3b0a14,
    emissiveIntensity: 0.55,
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
    roughness: 0.38,
    metalness: 0.06
  });
  const csgMesh = new THREE.Mesh(csgGeo, csgMat);
  csgMesh.frustumCulled = false;
  csgMesh.renderOrder = 1;
  lab.grupoEscena.add(csgMesh);

  const crearGhostMesh = (colorHex: number, opacity: number, order: number) => {
    const pos = new Float32Array(GHOST_MAX_VERTS * 3);
    const norm = new Float32Array(GHOST_MAX_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.45
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    lab.grupoEscena.add(mesh);
    return { pos, norm, geo, mesh };
  };

  const ghostS1 = crearGhostMesh(0x38bdf8, 0.13, 3);
  const ghostS2 = crearGhostMesh(0xc084fc, 0.16, 4);

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    wireframe: true,
    transparent: true,
    opacity: 0.22
  });
  const wireMesh = new THREE.Mesh(csgGeo, wireMat);
  wireMesh.frustumCulled = false;
  wireMesh.renderOrder = 5;
  wireMesh.visible = false;
  lab.grupoEscena.add(wireMesh);

  const tubeGroup = new THREE.Group();
  tubeGroup.renderOrder = 6;
  lab.grupoEscena.add(tubeGroup);

  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.1
  });

  const limpiarTubos = () => {
    while (tubeGroup.children.length > 0) {
      const child = tubeGroup.children[0] as THREE.Mesh;
      child.geometry.dispose();
      tubeGroup.remove(child);
    }
  };

  const toThree = (p: Pt3): Pt3 => [p[0], p[2], -p[1]];
  const fromThree = (v: THREE.Vector3): Pt3 => [v.x, -v.z, v.y];

  const s2Anchor = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xc084fc })
  );
  s2Anchor.renderOrder = 8;
  lab.grupoEscena.add(s2Anchor);

  const transformControls = new TransformControls(lab.camera, lab.renderer.domElement);
  transformControls.setMode('translate');
  transformControls.setSize(0.75);
  transformControls.attach(s2Anchor);
  const gizmoHelper = transformControls.getHelper();
  lab.grupoEscena.add(gizmoHelper);

  let isDragging = false;
  let transInputs: Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }> | null = null;

  const sincronizarAnchor = () => {
    const [gx, gy, gz] = toThree([state.tx, state.ty, state.tz]);
    s2Anchor.position.set(gx, gy, gz);
  };

  transformControls.addEventListener('dragging-changed', (ev) => {
    isDragging = Boolean(ev.value);
    lab.controls.enabled = !isDragging;
    if (!isDragging) {
      reconstruirCSG(MAX_N, true);
    }
  });

  transformControls.addEventListener('objectChange', () => {
    const [mx, my, mz] = fromThree(s2Anchor.position);
    const clamp = (v: number) => Math.max(-2.8, Math.min(2.8, v));
    state.tx = clamp(mx);
    state.ty = clamp(my);
    state.tz = clamp(mz);

    if (transInputs) {
      for (const k of ['tx', 'ty', 'tz'] as const) {
        transInputs[k].input.value = state[k].toFixed(2);
        transInputs[k].span.textContent = state[k].toFixed(2);
      }
    }
    actualizarEscena(false, 46, false);
  });

  const actualizarGhost = (
    target: ReturnType<typeof crearGhostMesh>,
    tipo: PrimitivaImplicita,
    r: number,
    ox: number,
    oy: number,
    oz: number
  ) => {
    const evalUV = (u: number, v: number): Pt3 => {
      const th = u * Math.PI * 2;
      const ph = v * Math.PI;
      switch (tipo) {
        case 'esfera':
          return [
            ox + r * Math.sin(ph) * Math.cos(th),
            oy + r * Math.sin(ph) * Math.sin(th),
            oz + r * Math.cos(ph)
          ];
        case 'cilindro_z':
          return [ox + r * Math.cos(th), oy + r * Math.sin(th), oz + (2 * v - 1) * L];
        case 'cilindro_x':
          return [ox + (2 * v - 1) * L, oy + r * Math.cos(th), oz + r * Math.sin(th)];
        case 'cubo_suave': {
          const sx = Math.sin(ph) * Math.cos(th);
          const sy = Math.sin(ph) * Math.sin(th);
          const sz = Math.cos(ph);
          const norm4 = Math.pow(sx ** 4 + sy ** 4 + sz ** 4, 0.25) || 1;
          return [ox + (r * sx) / norm4, oy + (r * sy) / norm4, oz + (r * sz) / norm4];
        }
        case 'toro': {
          const tube = r * 0.38;
          const psi = v * Math.PI * 2;
          const rad = r + tube * Math.cos(psi);
          return [ox + rad * Math.cos(th), oy + rad * Math.sin(th), oz + tube * Math.sin(psi)];
        }
        case 'paraboloide': {
          const rad = v * Math.sqrt(2 * L);
          const x = rad * Math.cos(th);
          const y = rad * Math.sin(th);
          return [ox + x, oy + y, oz - r * 0.6 + x * x + y * y];
        }
      }
    };

    const stride = GHOST_V + 1;
    const grid = new Float32Array((GHOST_U + 1) * stride * 3);
    for (let i = 0; i <= GHOST_U; i++) {
      for (let j = 0; j <= GHOST_V; j++) {
        const p3 = toThree(evalUV(i / GHOST_U, j / GHOST_V));
        const idx = (i * stride + j) * 3;
        grid[idx] = p3[0];
        grid[idx + 1] = p3[1];
        grid[idx + 2] = p3[2];
      }
    }

    let ptr = 0;
    const pushTri = (iA: number, iB: number, iC: number) => {
      if (ptr + 3 > GHOST_MAX_VERTS) return;
      const ax = grid[iA], ay = grid[iA + 1], az = grid[iA + 2];
      const bx = grid[iB], by = grid[iB + 1], bz = grid[iB + 2];
      const cx = grid[iC], cy = grid[iC + 1], cz = grid[iC + 2];

      if (
        Math.abs(ax) > L || Math.abs(ay) > L || Math.abs(az) > L ||
        Math.abs(bx) > L || Math.abs(by) > L || Math.abs(bz) > L ||
        Math.abs(cx) > L || Math.abs(cy) > L || Math.abs(cz) > L
      ) return;

      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      for (const [px, py, pz] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
        const o = ptr * 3;
        target.pos[o] = px; target.pos[o + 1] = py; target.pos[o + 2] = pz;
        target.norm[o] = nx; target.norm[o + 1] = ny; target.norm[o + 2] = nz;
        ptr++;
      }
    };

    for (let i = 0; i < GHOST_U; i++) {
      for (let j = 0; j < GHOST_V; j++) {
        const a = (i * stride + j) * 3;
        const b = ((i + 1) * stride + j) * 3;
        const c = ((i + 1) * stride + (j + 1)) * 3;
        const d = (i * stride + (j + 1)) * 3;
        pushTri(a, b, d);
        pushTri(b, c, d);
      }
    }

    target.geo.setDrawRange(0, ptr);
    target.geo.attributes.position.needsUpdate = true;
    target.geo.attributes.normal.needsUpdate = true;
  };

  const evalPrimitiva = (
    tipo: PrimitivaImplicita,
    r: number,
    x: number,
    y: number,
    z: number
  ): number => {
    switch (tipo) {
      case 'esfera':
        return Math.hypot(x, y, z) - r;
      case 'cilindro_z':
        return Math.hypot(x, y) - r;
      case 'cilindro_x':
        return Math.hypot(y, z) - r;
      case 'cubo_suave': {
        const x2 = x * x, y2 = y * y, z2 = z * z;
        const f = x2 * x2 + y2 * y2 + z2 * z2 - Math.pow(r, 4);
        const g = Math.hypot(4 * x * x2, 4 * y * y2, 4 * z * z2) || 1;
        return f / g;
      }
      case 'toro': {
        const tube = r * 0.38;
        const q = Math.hypot(x, y) - r;
        return Math.hypot(q, z) - tube;
      }
      case 'paraboloide': {
        const zShift = z + r * 0.6;
        const f = x * x + y * y - zShift;
        const g = Math.hypot(2 * x, 2 * y, -1);
        return f / g;
      }
    }
  };

  const evalF1 = (x: number, y: number, z: number): number =>
    evalPrimitiva(state.s1Tipo, state.r1, x, y, z);

  const evalF2 = (x: number, y: number, z: number): number =>
    evalPrimitiva(state.s2Tipo, state.r2, x - state.tx, y - state.ty, z - state.tz);

  const combinarCSG = (f1: number, f2: number): number => {
    if (state.operacion === 'union') return Math.min(f1, f2);
    if (state.operacion === 'interseccion') return Math.max(f1, f2);
    if (state.operacion === 'diferencia') return Math.max(f1, -f2);
    const k = Math.max(0.01, state.smoothK);
    const h = Math.max(k - Math.abs(f1 - f2), 0) / k;
    return Math.min(f1, f2) - h * h * k * 0.25;
  };

  const evalNormalSuperficieMath = (
    x: number,
    y: number,
    z: number,
    surfId: 0 | 1 | 2,
    eps: number,
    boxLimit: number
  ): Pt3 => {
    const inv2Eps = 0.5 / eps;

    if (surfId === 1) {
      const gx = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const gy = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const gz = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;
      const len = Math.hypot(gx, gy, gz) || 1;
      return [gx / len, gy / len, gz / len];
    }

    if (surfId === 2) {
      const sign2 = state.operacion === 'diferencia' ? -1 : 1;
      const gx = sign2 * (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const gy = sign2 * (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const gz = sign2 * (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;
      const len = Math.hypot(gx, gy, gz) || 1;
      return [gx / len, gy / len, gz / len];
    }

    const f1 = evalF1(x, y, z);
    const f2 = evalF2(x, y, z);
    const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
    if (box > combinarCSG(f1, f2) - eps * 0.4) {
      const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
      if (ax >= ay && ax >= az) return [Math.sign(x), 0, 0];
      if (ay >= ax && ay >= az) return [0, Math.sign(y), 0];
      return [0, 0, Math.sign(z)];
    }

    const evalS = (px: number, py: number, pz: number) =>
      Math.max(
        combinarCSG(evalF1(px, py, pz), evalF2(px, py, pz)),
        Math.max(Math.abs(px), Math.abs(py), Math.abs(pz)) - boxLimit
      );
    const gx = (evalS(x + eps, y, z) - evalS(x - eps, y, z)) * inv2Eps;
    const gy = (evalS(x, y + eps, z) - evalS(x, y - eps, z)) * inv2Eps;
    const gz = (evalS(x, y, z + eps) - evalS(x, y, z - eps)) * inv2Eps;
    const len = Math.hypot(gx, gy, gz) || 1;
    return [gx / len, gy / len, gz / len];
  };

  // Proyecta un punto sobre la curva F1=0 ∧ F2=0 con regularización de Tikhonov
  const proyectarSobreInterseccion = (p: Pt3, eps: number, maxStep: number): Pt3 => {
    let x = p[0], y = p[1], z = p[2];
    const inv2Eps = 0.5 / eps;

    for (let it = 0; it < 3; it++) {
      const f1 = evalF1(x, y, z);
      const f2 = evalF2(x, y, z);
      if (Math.abs(f1) + Math.abs(f2) < 1e-6) break;

      const g1x = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const g1y = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const g1z = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;

      const g2x = (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const g2y = (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const g2z = (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;

      const a11 = g1x * g1x + g1y * g1y + g1z * g1z + 0.04;
      const a12 = g1x * g2x + g1y * g2y + g1z * g2z;
      const a22 = g2x * g2x + g2y * g2y + g2z * g2z + 0.04;
      const det = a11 * a22 - a12 * a12;
      if (det < 1e-8) break;

      const l1 = (f1 * a22 - f2 * a12) / det;
      const l2 = (a11 * f2 - a12 * f1) / det;

      let dx = l1 * g1x + l2 * g2x;
      let dy = l1 * g1y + l2 * g2y;
      let dz = l1 * g1z + l2 * g2z;

      const step = Math.hypot(dx, dy, dz);
      if (step > maxStep) {
        const s = maxStep / step;
        dx *= s; dy *= s; dz *= s;
      }

      x -= dx; y -= dy; z -= dz;
    }

    return [x, y, z];
  };

  // Proyecta cada vértice de superficie sobre SU PROPIA rama activa (F1=0 o ±F2=0),
  // nunca sobre max/min para que la esfera nunca sea atraída hacia el cilindro
  const proyectarSobreRamaPropia = (p: Pt3, eps: number, boxLimit: number, maxStep: number): Pt3 => {
    let x = p[0], y = p[1], z = p[2];
    const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
    if (box > -eps * 0.5) return p;

    const f1 = evalF1(x, y, z);
    const f2 = evalF2(x, y, z);
    const inv2Eps = 0.5 / eps;

    if (state.operacion === 'smooth') {
      const f = combinarCSG(f1, f2);
      const gx = (combinarCSG(evalF1(x + eps, y, z), evalF2(x + eps, y, z)) - combinarCSG(evalF1(x - eps, y, z), evalF2(x - eps, y, z))) * inv2Eps;
      const gy = (combinarCSG(evalF1(x, y + eps, z), evalF2(x, y + eps, z)) - combinarCSG(evalF1(x, y - eps, z), evalF2(x, y - eps, z))) * inv2Eps;
      const gz = (combinarCSG(evalF1(x, y, z + eps), evalF2(x, y, z + eps)) - combinarCSG(evalF1(x, y, z - eps), evalF2(x, y, z - eps))) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
      return [x, y, z];
    }

    // Elegir estrictamente la primitiva cuyo cero está más cerca (|F1| vs |F2|)
    if (Math.abs(f1) <= Math.abs(f2)) {
      const gx = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const gy = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const gz = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f1 / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
    } else {
      const gx = (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const gy = (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const gz = (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f2 / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
    }

    return [x, y, z];
  };

  // Encadena segmentos en polilíneas ordenadas y detecta nodos de bifurcación (grado >= 3)
  const construirCadenasPolilineas = (
    segA: Pt3[],
    segB: Pt3[],
    tol: number,
    bridgeDist: number
  ): { pts: Pt3[]; closed: boolean; junctions: Pt3[] }[] => {
    const nSegs = segA.length;
    if (nSegs === 0) return [];

    const cellSize = Math.max(tol * 2, 1e-4);
    const invCell = 1 / cellSize;
    const buckets = new Map<string, number[]>();
    const verts: Pt3[] = [];
    const adj: number[][] = [];

    const getOrAddVertex = (p: Pt3): number => {
      const ix = Math.round(p[0] * invCell);
      const iy = Math.round(p[1] * invCell);
      const iz = Math.round(p[2] * invCell);

      let bestIdx = -1;
      let bestD2 = tol * tol;

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const key = `${ix + dx},${iy + dy},${iz + dz}`;
            const list = buckets.get(key);
            if (!list) continue;
            for (const vi of list) {
              const q = verts[vi];
              const d2 = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
              if (d2 < bestD2) {
                bestD2 = d2;
                bestIdx = vi;
              }
            }
          }
        }
      }

      if (bestIdx !== -1) return bestIdx;

      const idx = verts.length;
      verts.push(p);
      adj.push([]);
      const key = `${ix},${iy},${iz}`;
      const list = buckets.get(key);
      if (list) list.push(idx);
      else buckets.set(key, [idx]);
      return idx;
    };

    const edgeSet = new Set<string>();
    const addEdge = (u: number, v: number) => {
      if (u === v) return;
      const eKey = u < v ? `${u}_${v}` : `${v}_${u}`;
      if (edgeSet.has(eKey)) return;
      edgeSet.add(eKey);
      adj[u].push(v);
      adj[v].push(u);
    };

    for (let i = 0; i < nSegs; i++) {
      const u = getOrAddVertex(segA[i]);
      const v = getOrAddVertex(segB[i]);
      addEdge(u, v);
    }

    const maxBridgeD2 = bridgeDist * bridgeDist;
    for (let u = 0; u < verts.length; u++) {
      if (adj[u].length !== 1) continue;
      let bestV = -1;
      let bestD2 = maxBridgeD2;
      const pu = verts[u];
      const nbU = adj[u][0];
      for (let v = 0; v < verts.length; v++) {
        if (v === u || v === nbU) continue;
        if (adj[v].length !== 1 && adj[v].length < 3) continue;
        const pv = verts[v];
        const d2 = (pu[0] - pv[0]) ** 2 + (pu[1] - pv[1]) ** 2 + (pu[2] - pv[2]) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestV = v;
        }
      }
      if (bestV !== -1) {
        addEdge(u, bestV);
      }
    }

    const junctions: Pt3[] = [];
    for (let v = 0; v < verts.length; v++) {
      if (adj[v].length >= 3) {
        junctions.push(verts[v]);
      }
    }

    const visitedEdges = new Set<string>();
    const markEdge = (u: number, v: number) => {
      visitedEdges.add(u < v ? `${u}_${v}` : `${v}_${u}`);
    };
    const isEdgeVisited = (u: number, v: number) =>
      visitedEdges.has(u < v ? `${u}_${v}` : `${v}_${u}`);

    const chains: { pts: Pt3[]; closed: boolean; junctions: Pt3[] }[] = [];

    const walkFrom = (start: number, next: number) => {
      markEdge(start, next);
      const chainIdx: number[] = [start, next];
      let prev = start;
      let curr = next;

      while (true) {
        if (adj[curr].length >= 3) break;

        const neighbors = adj[curr];
        let bestNext = -1;
        let bestScore = -2;

        const pPrev = verts[prev];
        const pCurr = verts[curr];
        let dirX = pCurr[0] - pPrev[0];
        let dirY = pCurr[1] - pPrev[1];
        let dirZ = pCurr[2] - pPrev[2];
        const dLen = Math.hypot(dirX, dirY, dirZ) || 1;
        dirX /= dLen; dirY /= dLen; dirZ /= dLen;

        for (const cand of neighbors) {
          if (cand === prev || isEdgeVisited(curr, cand)) continue;
          const pCand = verts[cand];
          let cx = pCand[0] - pCurr[0];
          let cy = pCand[1] - pCurr[1];
          let cz = pCand[2] - pCurr[2];
          const cLen = Math.hypot(cx, cy, cz) || 1;
          cx /= cLen; cy /= cLen; cz /= cLen;

          const cosAngle = dirX * cx + dirY * cy + dirZ * cz;
          if (cosAngle > bestScore) {
            bestScore = cosAngle;
            bestNext = cand;
          }
        }

        if (bestNext === -1 || bestScore < -0.94) break;

        markEdge(curr, bestNext);
        chainIdx.push(bestNext);
        if (bestNext === start) break;
        prev = curr;
        curr = bestNext;
      }

      if (chainIdx.length >= 2) {
        const closed = chainIdx.length >= 3 && chainIdx[0] === chainIdx[chainIdx.length - 1];
        const rawPts = (closed ? chainIdx.slice(0, -1) : chainIdx).map((vi) => verts[vi]);

        let pts = rawPts;
        if (pts.length >= 4) {
          for (let pass = 0; pass < 2; pass++) {
            const nextPts: Pt3[] = new Array(pts.length);
            for (let k = 0; k < pts.length; k++) {
              if (!closed && (k === 0 || k === pts.length - 1)) {
                nextPts[k] = pts[k];
                continue;
              }
              const pPrev = pts[(k - 1 + pts.length) % pts.length];
              const pCurr = pts[k];
              const pNext = pts[(k + 1) % pts.length];
              nextPts[k] = [
                0.25 * pPrev[0] + 0.5 * pCurr[0] + 0.25 * pNext[0],
                0.25 * pPrev[1] + 0.5 * pCurr[1] + 0.25 * pNext[1],
                0.25 * pPrev[2] + 0.5 * pCurr[2] + 0.25 * pNext[2]
              ];
            }
            pts = nextPts;
          }
        }
        chains.push({ pts, closed, junctions });
      }
    };

    for (let v = 0; v < verts.length; v++) {
      if (adj[v].length !== 2) {
        for (const nb of adj[v]) {
          if (!isEdgeVisited(v, nb)) {
            walkFrom(v, nb);
          }
        }
      }
    }

    for (let v = 0; v < verts.length; v++) {
      for (const nb of adj[v]) {
        if (!isEdgeVisited(v, nb)) {
          walkFrom(v, nb);
        }
      }
    }

    return chains;
  };

  const gridF = new Float32Array((MAX_N + 1) ** 3);
  const gridF1 = new Float32Array((MAX_N + 1) ** 3);
  const gridF2 = new Float32Array((MAX_N + 1) ** 3);
  const gridS1 = new Float32Array((MAX_N + 1) ** 3);

  const interpArista = (
    ax: number, ay: number, az: number, va: number,
    bx: number, by: number, bz: number, vb: number
  ): Pt3 => {
    if (ax > bx || (ax === bx && (ay > by || (ay === by && az > bz)))) {
      const tx = ax; ax = bx; bx = tx;
      const ty = ay; ay = by; by = ty;
      const tz = az; az = bz; bz = tz;
      const tv = va; va = vb; vb = tv;
    }
    const denom = va - vb;
    let t = Math.abs(denom) < 1e-14 ? 0.5 : va / denom;
    if (t < 0.015) t = 0.015;
    else if (t > 0.985) t = 0.985;
    return [
      ax + t * (bx - ax),
      ay + t * (by - ay),
      az + t * (bz - az)
    ];
  };

  const reconstruirCSG = (N = MAX_N, highQuality = true) => {
    const strideY = N + 1;
    const strideX = (N + 1) * (N + 1);
    const h = (2 * L) / N;
    const boxLimit = L - 1.2 * h;
    const eps = h * 0.35;

    for (let ix = 0; ix <= N; ix++) {
      const x = -L + ix * h;
      for (let iy = 0; iy <= N; iy++) {
        const y = -L + iy * h;
        const base = ix * strideX + iy * strideY;
        for (let iz = 0; iz <= N; iz++) {
          const z = -L + iz * h;
          const idx = base + iz;
          const v1 = evalF1(x, y, z);
          const v2 = evalF2(x, y, z);
          gridF1[idx] = v1;
          gridF2[idx] = v2;
          const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
          const rawF = Math.max(combinarCSG(v1, v2), box);
          gridF[idx] = Math.abs(rawF) < 1e-6 ? (rawF >= 0 ? 1e-6 : -1e-6) : rawF;
          const rawS1 = Math.max(v1, box);
          gridS1[idx] = Math.abs(rawS1) < 1e-7 ? (rawS1 >= 0 ? 1e-7 : -1e-7) : rawS1;
        }
      }
    }

    // 1. Extraer la curva de intersección F1=0 ∧ F2=0 como isolínea F2=0 sobre la malla hermética de S1
    limpiarTubos();
    if (state.operacion !== 'smooth' && state.mostrarAristaCorte) {
      const segA: Pt3[] = [];
      const segB: Pt3[] = [];

      const evalF2Perturbado = (p: Pt3): number => {
        const v = evalF2(p[0], p[1], p[2]);
        return Math.abs(v) < 1e-7 ? (v >= 0 ? 1e-7 : -1e-7) : v;
      };

      const interpCeroF2 = (p: Pt3, vp: number, q: Pt3, vq: number): Pt3 => {
        if (p[0] > q[0] || (p[0] === q[0] && (p[1] > q[1] || (p[1] === q[1] && p[2] > q[2])))) {
          const tp = p; p = q; q = tp;
          const tv = vp; vp = vq; vq = tv;
        }
        const t = vp / (vp - vq);
        const raw: Pt3 = [
          p[0] + t * (q[0] - p[0]),
          p[1] + t * (q[1] - p[1]),
          p[2] + t * (q[2] - p[2])
        ];
        return proyectarSobreInterseccion(raw, eps, h * 0.25);
      };

      const cortarTrianguloS1ConF2 = (a: Pt3, b: Pt3, c: Pt3) => {
        const va = evalF2Perturbado(a);
        const vb = evalF2Perturbado(b);
        const vc = evalF2Perturbado(c);

        const inA = va <= 0;
        const inB = vb <= 0;
        const inC = vc <= 0;

        if (inA === inB && inB === inC) return;

        let v0: Pt3, v1: Pt3, v2: Pt3;
        let f0: number, f1: number, f2: number;
        if (inA !== inB && inA !== inC) {
          v0 = a; f0 = va; v1 = b; f1 = vb; v2 = c; f2 = vc;
        } else if (inB !== inA && inB !== inC) {
          v0 = b; f0 = vb; v1 = c; f1 = vc; v2 = a; f2 = va;
        } else {
          v0 = c; f0 = vc; v1 = a; f1 = va; v2 = b; f2 = vb;
        }

        const p1 = interpCeroF2(v0, f0, v1, f1);
        const p2 = interpCeroF2(v0, f0, v2, f2);

        const mx = (p1[0] + p2[0]) * 0.5;
        const my = (p1[1] + p2[1]) * 0.5;
        const mz = (p1[2] + p2[2]) * 0.5;
        if (Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz)) >= boxLimit - eps * 0.5) return;

        segA.push(toThree(p1));
        segB.push(toThree(p2));
      };

      const scx = new Float32Array(8);
      const scy = new Float32Array(8);
      const scz = new Float32Array(8);
      const scv = new Float32Array(8);
      const sIn = new Int32Array(4);
      const sOut = new Int32Array(4);

      for (let ix = 0; ix < N; ix++) {
        const x0 = -L + ix * h;
        for (let iy = 0; iy < N; iy++) {
          const y0 = -L + iy * h;
          for (let iz = 0; iz < N; iz++) {
            const z0 = -L + iz * h;

            let anyIn = false;
            let anyOut = false;
            for (let c = 0; c < 8; c++) {
              const [dx, dy, dz] = CORNER_OFFSETS[c];
              const val = gridS1[(ix + dx) * strideX + (iy + dy) * strideY + (iz + dz)];
              scv[c] = val;
              if (val <= 0) anyIn = true;
              else anyOut = true;
              scx[c] = x0 + dx * h;
              scy[c] = y0 + dy * h;
              scz[c] = z0 + dz * h;
            }
            if (!anyIn || !anyOut) continue;

            for (let t = 0; t < 6; t++) {
              const tet = KUHN_TETS[t];
              let nIn = 0;
              let nOut = 0;
              for (let k = 0; k < 4; k++) {
                const vi = tet[k];
                if (scv[vi] <= 0) sIn[nIn++] = vi;
                else sOut[nOut++] = vi;
              }
              if (nIn === 0 || nIn === 4) continue;

              if (nIn === 1) {
                const i0 = sIn[0];
                const o0 = sOut[0], o1 = sOut[1], o2 = sOut[2];
                cortarTrianguloS1ConF2(
                  interpArista(scx[i0], scy[i0], scz[i0], scv[i0], scx[o0], scy[o0], scz[o0], scv[o0]),
                  interpArista(scx[i0], scy[i0], scz[i0], scv[i0], scx[o1], scy[o1], scz[o1], scv[o1]),
                  interpArista(scx[i0], scy[i0], scz[i0], scv[i0], scx[o2], scy[o2], scz[o2], scv[o2])
                );
              } else if (nIn === 3) {
                const o0 = sOut[0];
                const i0 = sIn[0], i1 = sIn[1], i2 = sIn[2];
                cortarTrianguloS1ConF2(
                  interpArista(scx[o0], scy[o0], scz[o0], scv[o0], scx[i0], scy[i0], scz[i0], scv[i0]),
                  interpArista(scx[o0], scy[o0], scz[o0], scv[o0], scx[i1], scy[i1], scz[i1], scv[i1]),
                  interpArista(scx[o0], scy[o0], scz[o0], scv[o0], scx[i2], scy[i2], scz[i2], scv[i2])
                );
              } else {
                const i0 = sIn[0], i1 = sIn[1];
                const o0 = sOut[0], o1 = sOut[1];
                const p00 = interpArista(scx[i0], scy[i0], scz[i0], scv[i0], scx[o0], scy[o0], scz[o0], scv[o0]);
                const p01 = interpArista(scx[i0], scy[i0], scz[i0], scv[i0], scx[o1], scy[o1], scz[o1], scv[o1]);
                const p11 = interpArista(scx[i1], scy[i1], scz[i1], scv[i1], scx[o1], scy[o1], scz[o1], scv[o1]);
                const p10 = interpArista(scx[i1], scy[i1], scz[i1], scv[i1], scx[o0], scy[o0], scz[o0], scv[o0]);
                cortarTrianguloS1ConF2(p00, p01, p11);
                cortarTrianguloS1ConF2(p00, p11, p10);
              }
            }
          }
        }
      }

      const chains = construirCadenasPolilineas(segA, segB, h * 0.08, h * 0.6);
      const tubeRadius = 0.014;
      const junctionSphereGeo = new THREE.SphereGeometry(tubeRadius * 1.05, 10, 8);

      if (chains.length > 0) {
        for (const jPt of chains[0].junctions) {
          const jMesh = new THREE.Mesh(junctionSphereGeo, tubeMat);
          jMesh.position.set(jPt[0], jPt[1], jPt[2]);
          tubeGroup.add(jMesh);
        }
      }

      for (const chain of chains) {
        const vecs = chain.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
        const curve =
          vecs.length === 2
            ? new THREE.LineCurve3(vecs[0], vecs[1])
            : new THREE.CatmullRomCurve3(vecs, chain.closed, 'centripetal', 0.25);
        const tubularSegs = Math.min(360, Math.max(8, vecs.length * 3));
        const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, tubeRadius, 8, chain.closed);
        const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
        tubeMesh.frustumCulled = false;
        tubeGroup.add(tubeMesh);
      }
    }
    tubeGroup.visible = state.mostrarAristaCorte && state.operacion !== 'smooth';

    // 2. Extracción hermética + subdivisión 4x4x4 en láminas finas + proyección por rama
    let triCount = 0;

    const pushFinalTri = (a: Pt3, b: Pt3, c: Pt3) => {
      if (triCount >= MAX_TRIS) return;

      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const fnx = uy * vz - uz * vy;
      const fny = uz * vx - ux * vz;
      const fnz = ux * vy - uy * vx;

      const fLen = Math.hypot(fnx, fny, fnz);
      if (fLen < 1e-12) return;

      const mx = (a[0] + b[0] + c[0]) / 3;
      const my = (a[1] + b[1] + c[1]) / 3;
      const mz = (a[2] + b[2] + c[2]) / 3;

      let surfId: 0 | 1 | 2 = 0;
      const box = Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz)) - boxLimit;
      const f1m = evalF1(mx, my, mz);
      const f2m = evalF2(mx, my, mz);
      const csgm = combinarCSG(f1m, f2m);

      if (state.operacion !== 'smooth' && box < csgm - eps * 0.25) {
        if (state.operacion === 'union') surfId = f1m <= f2m ? 1 : 2;
        else if (state.operacion === 'interseccion') surfId = f1m >= f2m ? 1 : 2;
        else surfId = f1m >= -f2m ? 1 : 2;
      }

      const nAm = evalNormalSuperficieMath(a[0], a[1], a[2], surfId, eps, boxLimit);
      const nBm = evalNormalSuperficieMath(b[0], b[1], b[2], surfId, eps, boxLimit);
      const nCm = evalNormalSuperficieMath(c[0], c[1], c[2], surfId, eps, boxLimit);

      const refX = nAm[0] + nBm[0] + nCm[0];
      const refY = nAm[1] + nBm[1] + nCm[1];
      const refZ = nAm[2] + nBm[2] + nCm[2];

      let p1 = b, p2 = c;
      let n1m = nBm, n2m = nCm;
      if (fnx * refX + fny * refY + fnz * refZ < 0) {
        p1 = c; p2 = b;
        n1m = nCm; n2m = nBm;
      }

      const tA = toThree(a);
      const tB = toThree(p1);
      const tC = toThree(p2);

      const nA = toThree(nAm);
      const nB = toThree(n1m);
      const nC = toThree(n2m);

      const base = triCount * 9;
      triPos[base] = tA[0]; triPos[base + 1] = tA[1]; triPos[base + 2] = tA[2];
      triPos[base + 3] = tB[0]; triPos[base + 4] = tB[1]; triPos[base + 5] = tB[2];
      triPos[base + 6] = tC[0]; triPos[base + 7] = tC[1]; triPos[base + 8] = tC[2];

      triNorm[base] = nA[0]; triNorm[base + 1] = nA[1]; triNorm[base + 2] = nA[2];
      triNorm[base + 3] = nB[0]; triNorm[base + 4] = nB[1]; triNorm[base + 5] = nB[2];
      triNorm[base + 6] = nC[0]; triNorm[base + 7] = nC[1]; triNorm[base + 8] = nC[2];

      triCount++;
    };

    const evalCambioSuperficie = (p: Pt3): number => {
      const f1 = evalF1(p[0], p[1], p[2]);
      const f2 = evalF2(p[0], p[1], p[2]);
      return state.operacion === 'diferencia' ? f1 + f2 : f1 - f2;
    };

    const emitTriConCorteExacto = (a: Pt3, b: Pt3, c: Pt3, cellH: number) => {
      if (state.operacion === 'smooth') {
        pushFinalTri(a, b, c);
        return;
      }

      const ga = evalCambioSuperficie(a);
      const gb = evalCambioSuperficie(b);
      const gc = evalCambioSuperficie(c);

      const posA = ga >= 0;
      const posB = gb >= 0;
      const posC = gc >= 0;

      if (posA === posB && posB === posC) {
        pushFinalTri(a, b, c);
        return;
      }

      let v0: Pt3, v1: Pt3, v2: Pt3;
      let g0: number, g1: number, g2: number;
      if (posA !== posB && posA !== posC) {
        v0 = a; g0 = ga; v1 = b; g1 = gb; v2 = c; g2 = gc;
      } else if (posB !== posA && posB !== posC) {
        v0 = b; g0 = gb; v1 = c; g1 = gc; v2 = a; g2 = ga;
      } else {
        v0 = c; g0 = gc; v1 = a; g1 = ga; v2 = b; g2 = gb;
      }

      const t01 = Math.max(0.01, Math.min(0.99, g0 / (g0 - g1)));
      const t02 = Math.max(0.01, Math.min(0.99, g0 / (g0 - g2)));

      const rawM01: Pt3 = [
        v0[0] + t01 * (v1[0] - v0[0]),
        v0[1] + t01 * (v1[1] - v0[1]),
        v0[2] + t01 * (v1[2] - v0[2])
      ];
      const rawM02: Pt3 = [
        v0[0] + t02 * (v2[0] - v0[0]),
        v0[1] + t02 * (v2[1] - v0[1]),
        v0[2] + t02 * (v2[2] - v0[2])
      ];

      const m01 = proyectarSobreInterseccion(rawM01, eps, cellH * 0.45);
      const m02 = proyectarSobreInterseccion(rawM02, eps, cellH * 0.45);

      pushFinalTri(v0, m01, m02);
      pushFinalTri(m01, v1, v2);
      pushFinalTri(m01, v2, m02);
    };

    const interpYProyecta = (
      ax: number, ay: number, az: number, va: number,
      bx: number, by: number, bz: number, vb: number,
      cellH: number,
      projectBranch: boolean
    ): Pt3 => {
      const p = interpArista(ax, ay, az, va, bx, by, bz, vb);
      return projectBranch
        ? proyectarSobreRamaPropia(p, eps * 0.4, boxLimit, cellH * 0.25)
        : p;
    };

    const extraerCelda = (
      x0: number,
      y0: number,
      z0: number,
      cellH: number,
      cornersVal: Float32Array,
      projectBranch: boolean
    ) => {
      const cx = new Float32Array(8);
      const cy = new Float32Array(8);
      const cz = new Float32Array(8);
      for (let c = 0; c < 8; c++) {
        const [dx, dy, dz] = CORNER_OFFSETS[c];
        cx[c] = x0 + dx * cellH;
        cy[c] = y0 + dy * cellH;
        cz[c] = z0 + dz * cellH;
      }

      const insideIdx = new Int32Array(4);
      const outsideIdx = new Int32Array(4);

      for (let t = 0; t < 6; t++) {
        const tet = KUHN_TETS[t];
        let nIn = 0;
        let nOut = 0;
        for (let k = 0; k < 4; k++) {
          const vi = tet[k];
          if (cornersVal[vi] <= 0) insideIdx[nIn++] = vi;
          else outsideIdx[nOut++] = vi;
        }

        if (nIn === 0 || nIn === 4) continue;

        if (nIn === 1) {
          const i0 = insideIdx[0];
          const o0 = outsideIdx[0], o1 = outsideIdx[1], o2 = outsideIdx[2];
          const p0 = interpYProyecta(cx[i0], cy[i0], cz[i0], cornersVal[i0], cx[o0], cy[o0], cz[o0], cornersVal[o0], cellH, projectBranch);
          const p1 = interpYProyecta(cx[i0], cy[i0], cz[i0], cornersVal[i0], cx[o1], cy[o1], cz[o1], cornersVal[o1], cellH, projectBranch);
          const p2 = interpYProyecta(cx[i0], cy[i0], cz[i0], cornersVal[i0], cx[o2], cy[o2], cz[o2], cornersVal[o2], cellH, projectBranch);
          emitTriConCorteExacto(p0, p1, p2, cellH);
        } else if (nIn === 3) {
          const o0 = outsideIdx[0];
          const i0 = insideIdx[0], i1 = insideIdx[1], i2 = insideIdx[2];
          const p0 = interpYProyecta(cx[o0], cy[o0], cz[o0], cornersVal[o0], cx[i0], cy[i0], cz[i0], cornersVal[i0], cellH, projectBranch);
          const p1 = interpYProyecta(cx[o0], cy[o0], cz[o0], cornersVal[o0], cx[i1], cy[i1], cz[i1], cornersVal[i1], cellH, projectBranch);
          const p2 = interpYProyecta(cx[o0], cy[o0], cz[o0], cornersVal[o0], cx[i2], cy[i2], cz[i2], cornersVal[i2], cellH, projectBranch);
          emitTriConCorteExacto(p0, p1, p2, cellH);
        } else {
          const i0 = insideIdx[0], i1 = insideIdx[1];
          const o0 = outsideIdx[0], o1 = outsideIdx[1];
          const p00 = interpYProyecta(cx[i0], cy[i0], cz[i0], cornersVal[i0], cx[o0], cy[o0], cz[o0], cornersVal[o0], cellH, projectBranch);
          const p01 = interpYProyecta(cx[i0], cy[i0], cz[i0], cornersVal[i0], cx[o1], cy[o1], cz[o1], cornersVal[o1], cellH, projectBranch);
          const p11 = interpYProyecta(cx[i1], cy[i1], cz[i1], cornersVal[i1], cx[o1], cy[o1], cz[o1], cornersVal[o1], cellH, projectBranch);
          const p10 = interpYProyecta(cx[i1], cy[i1], cz[i1], cornersVal[i1], cx[o0], cy[o0], cz[o0], cornersVal[o0], cellH, projectBranch);
          emitTriConCorteExacto(p00, p01, p11, cellH);
          emitTriConCorteExacto(p00, p11, p10, cellH);
        }
      }
    };

    const SUB = highQuality ? 4 : 2;
    const SUB_P1 = SUB + 1;
    const subH = h / SUB;
    const subGrid = new Float32Array(SUB_P1 ** 3);
    const subCv = new Float32Array(8);
    const cv = new Float32Array(8);
    const bandRadius = h * 1.35;

    for (let ix = 0; ix < N; ix++) {
      const x0 = -L + ix * h;
      for (let iy = 0; iy < N; iy++) {
        const y0 = -L + iy * h;
        for (let iz = 0; iz < N; iz++) {
          const z0 = -L + iz * h;

          let anyIn = false;
          let anyOut = false;
          let minAbsF1 = Infinity;
          let minAbsF2 = Infinity;

          for (let c = 0; c < 8; c++) {
            const [dx, dy, dz] = CORNER_OFFSETS[c];
            const gIdx = (ix + dx) * strideX + (iy + dy) * strideY + (iz + dz);
            const val = gridF[gIdx];
            cv[c] = val;
            if (val <= 0) anyIn = true;
            else anyOut = true;

            const a1 = Math.abs(gridF1[gIdx]);
            const a2 = Math.abs(gridF2[gIdx]);
            if (a1 < minAbsF1) minAbsF1 = a1;
            if (a2 < minAbsF2) minAbsF2 = a2;
          }

          const nearIntersection = minAbsF1 < bandRadius && minAbsF2 < bandRadius;
          if (!anyIn && !nearIntersection) continue;
          if (!anyOut && !nearIntersection) continue;

          if (nearIntersection) {
            for (let sx = 0; sx <= SUB; sx++) {
              const px = x0 + sx * subH;
              for (let sy = 0; sy <= SUB; sy++) {
                const py = y0 + sy * subH;
                for (let sz = 0; sz <= SUB; sz++) {
                  const pz = z0 + sz * subH;
                  const box = Math.max(Math.abs(px), Math.abs(py), Math.abs(pz)) - boxLimit;
                  const raw = Math.max(combinarCSG(evalF1(px, py, pz), evalF2(px, py, pz)), box);
                  subGrid[(sx * SUB_P1 + sy) * SUB_P1 + sz] =
                    Math.abs(raw) < 1e-6 ? (raw >= 0 ? 1e-6 : -1e-6) : raw;
                }
              }
            }

            for (let sx = 0; sx < SUB; sx++) {
              for (let sy = 0; sy < SUB; sy++) {
                for (let sz = 0; sz < SUB; sz++) {
                  let sIn = false;
                  let sOut = false;
                  for (let c = 0; c < 8; c++) {
                    const [dx, dy, dz] = CORNER_OFFSETS[c];
                    const v = subGrid[((sx + dx) * SUB_P1 + (sy + dy)) * SUB_P1 + (sz + dz)];
                    subCv[c] = v;
                    if (v <= 0) sIn = true;
                    else sOut = true;
                  }
                  if (sIn && sOut) {
                    extraerCelda(
                      x0 + sx * subH,
                      y0 + sy * subH,
                      z0 + sz * subH,
                      subH,
                      subCv,
                      false
                    );
                  }
                }
              }
            }
          } else {
            extraerCelda(x0, y0, z0, h, cv, true);
          }
        }
      }
    }

    csgGeo.setDrawRange(0, triCount * 3);
    csgGeo.attributes.position.needsUpdate = true;
    csgGeo.attributes.normal.needsUpdate = true;
  };

  let lastOp = '';
  let lastF1 = '';
  let lastF2 = '';
  let lastTitulo = '';

  const actualizarEscena = (syncAnchor = true, gridRes = MAX_N, highQuality = true) => {
    const info = obtenerInfoCSG(state);

    if (info.latexOp !== lastOp) {
      renderLatex(info.latexOp, opRender);
      lastOp = info.latexOp;
    }
    if (info.latexF1 !== lastF1) {
      renderLatex(info.latexF1, f1Render);
      lastF1 = info.latexF1;
    }
    if (info.latexF2 !== lastF2) {
      renderLatex(info.latexF2, f2Render);
      lastF2 = info.latexF2;
    }
    if (info.titulo !== lastTitulo) {
      tipoNombre.textContent = info.titulo;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      csgMat.color.set(info.color);
      csgMat.emissive.set(info.color).multiplyScalar(0.18);
      lastTitulo = info.titulo;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>CSG:</strong> ${info.titulo}`;
    }
    tipoDetalle.textContent = info.detalle;

    if (syncAnchor) sincronizarAnchor();
    actualizarGhost(ghostS1, state.s1Tipo, state.r1, 0, 0, 0);
    actualizarGhost(ghostS2, state.s2Tipo, state.r2, state.tx, state.ty, state.tz);
    ghostS1.mesh.visible = state.mostrarGhostS1;
    ghostS2.mesh.visible = state.mostrarGhostS2;

    reconstruirCSG(gridRes, highQuality);
  };

  const construirSlidersForma = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: 'r1' | 'r2' | 'smoothK',
      min: number,
      max: number
    ) => {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="0.02" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const span = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        const num = parseFloat(input.value);
        state[key] = num;
        span.textContent = num.toFixed(2);
        actualizarEscena(false, 46, false);
      };
      input.onchange = () => actualizarEscena(false, MAX_N, true);
      slidersBox.appendChild(row);
    };

    addSlider('Dimensión / Radio de S₁ (r₁)', 'r1', 0.8, 3.0);
    addSlider('Dimensión / Radio de S₂ (r₂)', 'r2', 0.5, 2.8);
    if (state.operacion === 'smooth') {
      addSlider('Factor de suavizado (k)', 'smoothK', 0.05, 1.4);
    }
  };

  const construirSlidersTraslacion = () => {
    transBox.innerHTML = '';
    const map: Partial<Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }>> = {};

    const ejes: { key: 'tx' | 'ty' | 'tz'; label: string; color: string }[] = [
      { key: 'tx', label: 'Desplazamiento Δx', color: '#f43f5e' },
      { key: 'ty', label: 'Desplazamiento Δy', color: '#4ade80' },
      { key: 'tz', label: 'Desplazamiento Δz', color: '#38bdf8' }
    ];

    for (const { key, label, color } of ejes) {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:${color};">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="-2.6" max="2.6" step="0.02" value="${val}" style="width:100%; accent-color:${color}; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const span = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        let num = parseFloat(input.value);
        if (Math.abs(num) < 0.03) {
          num = 0;
          input.value = '0';
        }
        state[key] = num;
        span.textContent = num.toFixed(2);
        actualizarEscena(true, 46, false);
      };
      input.onchange = () => actualizarEscena(true, MAX_N, true);

      transBox.appendChild(row);
      map[key] = { input, span };
    }

    transInputs = map as Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }>;
  };

  opSelect.onchange = () => {
    state.operacion = opSelect.value as OperacionCSG;
    construirSlidersForma();
    actualizarEscena(false, MAX_N, true);
  };

  s1Select.onchange = () => {
    state.s1Tipo = s1Select.value as PrimitivaImplicita;
    actualizarEscena(false, MAX_N, true);
  };

  s2Select.onchange = () => {
    state.s2Tipo = s2Select.value as PrimitivaImplicita;
    actualizarEscena(false, MAX_N, true);
  };

  btnReset.onclick = () => {
    state.tx = 0;
    state.ty = 0;
    state.tz = 0;
    construirSlidersTraslacion();
    actualizarEscena(true, MAX_N, true);
  };

  chkSolido.onchange = () => {
    state.mostrarSolido = chkSolido.checked;
    csgMesh.visible = state.mostrarSolido;
  };
  chkArista.onchange = () => {
    state.mostrarAristaCorte = chkArista.checked;
    if (state.mostrarAristaCorte && state.operacion !== 'smooth') {
      reconstruirCSG(MAX_N, true);
    } else {
      tubeGroup.visible = false;
    }
  };
  chkGhostS2.onchange = () => {
    state.mostrarGhostS2 = chkGhostS2.checked;
    ghostS2.mesh.visible = state.mostrarGhostS2;
  };
  chkGhostS1.onchange = () => {
    state.mostrarGhostS1 = chkGhostS1.checked;
    ghostS1.mesh.visible = state.mostrarGhostS1;
  };
  chkWire.onchange = () => {
    state.mostrarWireframe = chkWire.checked;
    wireMesh.visible = state.mostrarWireframe;
  };
  chkGizmo.onchange = () => {
    state.mostrarGizmo = chkGizmo.checked;
    transformControls.enabled = state.mostrarGizmo;
    gizmoHelper.visible = state.mostrarGizmo;
    s2Anchor.visible = state.mostrarGizmo;
  };

  construirSlidersForma();
  construirSlidersTraslacion();
  actualizarEscena(true, MAX_N, true);

  return () => {
    limpiarTubos();
    tubeMat.dispose();
    transformControls.detach();
    transformControls.dispose();
    lab.controls.enabled = true;
    lab.camera.near = prevNear;
    lab.camera.updateProjectionMatrix();
  };
}