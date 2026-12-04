import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

type CasoInterseccion = 'viviani' | 'steinmetz' | 'parab_plano' | 'esfera_parab';

interface Module8State {
  caso: CasoInterseccion;
  p1: number;
  p2: number;
  p3: number;
  tx: number;
  ty: number;
  tz: number;
  mostrarS1: boolean;
  mostrarS2: boolean;
  mostrarGizmo: boolean;
  proyXY: boolean;
  proyXZ: boolean;
  proyYZ: boolean;
}

const DOMAIN_MAX = 4.2;
const U_SEG = 72;
const V_SEG = 48;
const VERTS_PER_SHEET = (U_SEG + 1) * (V_SEG + 1);
const TOTAL_VERTS = VERTS_PER_SHEET * 2;
const MAX_OUT_VERTS = TOTAL_VERTS * 6;
const CURVE_STEPS = 320;
const MAX_CURVE_VERTS = CURVE_STEPS * 16;

type Pt3 = [number, number, number];

function clipPolygonToBox(poly: Pt3[], L: number): Pt3[] {
  let current = poly;
  for (let axis = 0; axis < 3; axis++) {
    for (const sgn of [1, -1] as const) {
      if (current.length === 0) return current;
      const next: Pt3[] = [];
      for (let i = 0; i < current.length; i++) {
        const A = current[i];
        const B = current[(i + 1) % current.length];
        const dA = L - sgn * A[axis];
        const dB = L - sgn * B[axis];

        if (dA >= 0) {
          next.push(A);
          if (dB < 0) {
            const t = dA / (dA - dB);
            next.push([
              A[0] + t * (B[0] - A[0]),
              A[1] + t * (B[1] - A[1]),
              A[2] + t * (B[2] - A[2])
            ]);
          }
        } else if (dB >= 0) {
          const t = dA / (dA - dB);
          next.push([
            A[0] + t * (B[0] - A[0]),
            A[1] + t * (B[1] - A[1]),
            A[2] + t * (B[2] - A[2])
          ]);
        }
      }
      current = next;
    }
  }
  return current;
}

function crearMallaTransparenteEstable(
  geo: THREE.BufferGeometry,
  colorHex: number,
  opacity: number,
  baseOrder = 1
) {
  const matBack = new THREE.MeshStandardMaterial({
    color: colorHex,
    transparent: true,
    opacity: opacity * 0.65,
    side: THREE.BackSide,
    depthWrite: false,
    roughness: 0.45,
    metalness: 0.02
  });

  const matFront = new THREE.MeshStandardMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    side: THREE.FrontSide,
    depthWrite: false,
    roughness: 0.45,
    metalness: 0.02
  });

  const meshBack = new THREE.Mesh(geo, matBack);
  meshBack.renderOrder = baseOrder;

  const meshFront = new THREE.Mesh(geo, matFront);
  meshFront.renderOrder = baseOrder + 1;

  const group = new THREE.Group();
  group.add(meshBack, meshFront);

  return {
    group,
    setColor: (hex: string | number) => {
      matBack.color.set(hex);
      matFront.color.set(hex);
    }
  };
}

function obtenerInfoInterseccion(st: Module8State): {
  titulo: string;
  detalle: string;
  latexSistema: string;
  latexProyXY: string;
  colorCurva: string;
} {
  const fmt = (n: number) => (Math.abs(n) < 1e-2 ? '0' : n.toFixed(2));
  const shift = (varName: string, delta: number) => {
    if (Math.abs(delta) < 1e-2) return `${varName}^2`;
    const sgn = delta > 0 ? '-' : '+';
    return `(${varName} ${sgn} ${fmt(Math.abs(delta))})^2`;
  };

  if (st.caso === 'viviani') {
    const R = st.p1;
    const r = st.p3;
    const dx = st.p2 + st.tx;
    const dy = st.ty;
    const d = Math.hypot(dx, dy);

    const sinCorte = d >= R + r - 1e-3;
    const cilindroEnvuelve = r > R + d + 1e-3;
    const esTangenciaInt = Math.abs(d - Math.abs(R - r)) < 0.04;
    const dosLazos = d + r < R;

    return {
      titulo: sinCorte
        ? 'Intersección Vacía (Cilindro fuera de la Esfera)'
        : cilindroEnvuelve
          ? 'Intersección Vacía (Esfera dentro del Cilindro)'
          : esTangenciaInt
            ? 'Curva de Viviani Generalizada (Tangencia Interior)'
            : dosLazos
              ? 'Intersección Esfera ∩ Cilindro (2 Lazos Separados)'
              : 'Intersección Esfera ∩ Cilindro (1 Lazo Cerrado)',
      detalle: sinCorte || cilindroEnvuelve
        ? 'Las superficies no comparten puntos reales.'
        : esTangenciaInt
          ? 'Condición d = |R - r|: el cilindro toca interiormente la esfera formando un punto doble.'
          : dosLazos
            ? 'El cilindro perfora la esfera de lado a lado sin salir por el ecuador (d + r < R).'
            : 'El cilindro corta parcialmente la esfera cruzando el plano ecuatorial z = 0.',
      latexSistema: `\\begin{cases} x^2 + y^2 + z^2 = ${fmt(R)}^2 \\\\ ${shift('x', dx)} + ${shift('y', dy)} = ${fmt(r)}^2 \\end{cases}`,
      latexProyXY: `${shift('x', dx)} + ${shift('y', dy)} = ${fmt(r)}^2 \\quad (\\text{Circunferencia en } XY)`,
      colorCurva: '#facc15'
    };
  }

  if (st.caso === 'steinmetz') {
    const R = st.p1;
    const r = st.p2;
    const dy = st.ty;
    const dz = st.tz;
    const iguales = Math.abs(R - r) < 0.04 && Math.abs(dz) < 0.04;
    const sinCorte = Math.abs(dz) >= R + r - 1e-3;

    return {
      titulo: sinCorte
        ? 'Intersección Vacía (Cilindros Separados)'
        : iguales
          ? 'Bóveda de Steinmetz (2 Elipses Cruzadas)'
          : 'Intersección de Dos Cilindros Ortogonales',
      detalle: sinCorte
        ? 'El desplazamiento vertical |Δz| supera la suma de radios R + r.'
        : iguales
          ? 'Radios iguales y ejes secantes: dos elipses planas que se cortan.'
          : 'Curva cuártica alabeada fruto de dos cilindros ortogonales.',
      latexSistema: `\\begin{cases} x^2 + z^2 = ${fmt(R)}^2 \\\\ ${shift('y', dy)} + ${shift('z', dz)} = ${fmt(r)}^2 \\end{cases}`,
      latexProyXY: `x^2 - (z - ${fmt(dz)})^2 \\;\\text{y}\\; ${shift('y', dy)} + (z - ${fmt(dz)})^2 = ${fmt(r)}^2`,
      colorCurva: '#38bdf8'
    };
  }

  if (st.caso === 'parab_plano') {
    const m = st.p1;
    const hEff = st.p2 + st.tz - m * st.tx;
    const r2 = hEff + (m * m) / 4;
    return {
      titulo:
        r2 > 0.02
          ? 'Elipse Alabeada (Paraboloide ∩ Plano)'
          : Math.abs(r2) <= 0.02
            ? 'Punto de Tangencia (Plano Tangente)'
            : 'Intersección Vacía (Plano bajo el vértice)',
      detalle:
        'Al trasladar el plano, su altura efectiva cambia y desplaza el corte sobre el paraboloide.',
      latexSistema: `\\begin{cases} z = x^2 + y^2 \\\\ z = ${fmt(m)}x + ${fmt(hEff)} \\end{cases}`,
      latexProyXY: `\\left(x - ${fmt(m / 2)}\\right)^2 + y^2 = ${fmt(Math.max(0, r2))}`,
      colorCurva: '#10b981'
    };
  }

  const R = st.p1;
  const hEff = st.p2 + st.tz;
  const a = 0.6;
  const descentrado = Math.hypot(st.tx, st.ty) > 0.03;

  return {
    titulo: descentrado
      ? 'Cuártica Espacial (Esfera ∩ Paraboloide Descentrado)'
      : 'Circunferencias Coaxiales (Esfera ∩ Paraboloide)',
    detalle: descentrado
      ? 'Al desplazar el eje del paraboloide en X o Y, la intersección deja de ser plana.'
      : 'Ejes coincidentes: la intersección son circunferencias horizontales.',
    latexSistema: `\\begin{cases} x^2 + y^2 + z^2 = ${fmt(R)}^2 \\\\ z = ${fmt(a)}\\left[${shift('x', st.tx)} + ${shift('y', st.ty)}\\right] + ${fmt(hEff)} \\end{cases}`,
    latexProyXY: `x^2 + y^2 + z(x,y)^2 = ${fmt(R)}^2 \\quad (\\text{Curva en } XY)`,
    colorCurva: '#a855f7'
  };
}

export async function mountSurfaceIntersectionModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>8. Intersección (S₁ ∩ S₂):</strong> Arrastra el gizmo 3D o usa los deslizadores para mover S₂<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>8. Intersección de Dos Superficies</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Sistemas en ℝ³, traslación interactiva de S₂ y proyecciones
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Sistema de Superficies (S₁ ∩ S₂)</div>
      <select id="m8CasoSelect">
        <option value="viviani">Ventana de Viviani (Esfera ∩ Cilindro)</option>
        <option value="steinmetz">Bóveda de Steinmetz (Cilindro X ∩ Cilindro Y)</option>
        <option value="parab_plano">Paraboloide ∩ Plano Oblicuo</option>
        <option value="esfera_parab">Esfera ∩ Paraboloide de Revolución</option>
      </select>
    </div>

    <div class="card">
      <div class="card-title">2. Ecuaciones y Proyección en XY</div>
      <div class="math-out" id="m8SysRender" style="margin-bottom:6px;"></div>
      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Proyección ortogonal sobre XY:</div>
      <div class="math-out" id="m8ProjRender" style="margin-bottom:8px;"></div>
      <div class="clasif-banner" id="m8Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m8TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m8TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Parámetros de Forma</div>
      <div id="m8SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div class="card-title" style="margin-bottom:0;">4. Traslación de S₂ (Gizmo 3D + Sliders)</div>
        <button type="button" id="m8BtnResetTrans" style="padding:3px 8px; font-size:11px; background:#272730;">Centrar</button>
      </div>
      <div id="m8TransBox" style="display:flex; flex-direction:column; gap:7px; font-size:12px;"></div>
      <label class="check-row" style="margin-top:8px;">
        <input type="checkbox" id="m8ChkGizmo" checked />
        Mostrar flechas de arrastre 3D en S₂
      </label>
    </div>

    <div class="card">
      <div class="card-title">5. Visibilidad y Proyecciones</div>
      <div style="display:flex; flex-direction:column; gap:4px;">
        <label class="check-row">
          <input type="checkbox" id="m8ChkS1" checked />
          Mostrar Superficie S₁ (cian)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m8ChkS2" checked />
          Mostrar Superficie S₂ (violeta)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m8ChkXY" checked />
          Proyección sobre plano XY (z = -L)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m8ChkXZ" />
          Proyección sobre plano XZ (y = L)
        </label>
        <label class="check-row">
          <input type="checkbox" id="m8ChkYZ" />
          Proyección sobre plano YZ (x = -L)
        </label>
      </div>
    </div>
  `;

  const casoSelect = panel.querySelector('#m8CasoSelect') as HTMLSelectElement;
  const sysRender = panel.querySelector('#m8SysRender') as HTMLElement;
  const projRender = panel.querySelector('#m8ProjRender') as HTMLElement;
  const banner = panel.querySelector('#m8Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m8TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m8TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m8SlidersBox') as HTMLElement;
  const transBox = panel.querySelector('#m8TransBox') as HTMLElement;
  const btnResetTrans = panel.querySelector('#m8BtnResetTrans') as HTMLButtonElement;

  const chkGizmo = panel.querySelector('#m8ChkGizmo') as HTMLInputElement;
  const chkS1 = panel.querySelector('#m8ChkS1') as HTMLInputElement;
  const chkS2 = panel.querySelector('#m8ChkS2') as HTMLInputElement;
  const chkXY = panel.querySelector('#m8ChkXY') as HTMLInputElement;
  const chkXZ = panel.querySelector('#m8ChkXZ') as HTMLInputElement;
  const chkYZ = panel.querySelector('#m8ChkYZ') as HTMLInputElement;

  const state: Module8State = {
    caso: 'viviani',
    p1: 2.8,
    p2: 1.4,
    p3: 1.4,
    tx: 0,
    ty: 0,
    tz: 0,
    mostrarS1: true,
    mostrarS2: true,
    mostrarGizmo: true,
    proyXY: true,
    proyXZ: false,
    proyYZ: false
  };

  const L = DOMAIN_MAX;
  lab.limpiarEscena(L);

  const crearMallaRecortada = (colorHex: number, opacity: number, baseOrder: number) => {
    const grid = new Float32Array(TOTAL_VERTS * 3);
    const outP = new Float32Array(MAX_OUT_VERTS * 3);
    const outN = new Float32Array(MAX_OUT_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(outP, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(outN, 3));

    const surfVis = crearMallaTransparenteEstable(geo, colorHex, opacity, baseOrder);
    lab.grupoEscena.add(surfVis.group);
    return { grid, outP, outN, geo, surfVis };
  };

  const s1Obj = crearMallaRecortada(0x38bdf8, 0.34, 1);
  const s2Obj = crearMallaRecortada(0xc084fc, 0.32, 3);

  const crearLineaBuffer = (colorHex: number, order = 5) => {
    const pos = new Float32Array(MAX_CURVE_VERTS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: colorHex });
    const line = new THREE.LineSegments(geo, mat);
    line.renderOrder = order;
    lab.grupoEscena.add(line);
    return { pos, geo, mat, line };
  };

  const curva3D = crearLineaBuffer(0xfacc15, 6);
  const proyXYLine = crearLineaBuffer(0x38bdf8, 5);
  const proyXZLine = crearLineaBuffer(0x4ade80, 5);
  const proyYZLine = crearLineaBuffer(0xf43f5e, 5);

  const toThree = (p: Pt3): Pt3 => [p[0], p[2], -p[1]];
  const fromThree = (v: THREE.Vector3): Pt3 => [v.x, -v.z, v.y];

  const s2Anchor = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xc084fc })
  );
  s2Anchor.renderOrder = 7;
  lab.grupoEscena.add(s2Anchor);

  const transformControls = new TransformControls(lab.camera, lab.renderer.domElement);
  transformControls.setMode('translate');
  transformControls.setSize(0.75);
  transformControls.attach(s2Anchor);
  const gizmoHelper = transformControls.getHelper();
  lab.grupoEscena.add(gizmoHelper);

  let transInputs: Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }> | null = null;

  const sincronizarAnchorDesdeEstado = () => {
    const baseZ = state.caso === 'parab_plano' ? state.p2 - 2.0 : state.caso === 'esfera_parab' ? state.p2 : 0;
    const baseX = state.caso === 'viviani' ? state.p2 : 0;
    const [gx, gy, gz] = toThree([baseX + state.tx, state.ty, baseZ + state.tz]);
    s2Anchor.position.set(gx, gy, gz);
  };

  transformControls.addEventListener('dragging-changed', (event) => {
    lab.controls.enabled = !event.value;
  });

  transformControls.addEventListener('objectChange', () => {
    const [mx, my, mz] = fromThree(s2Anchor.position);
    const baseZ = state.caso === 'parab_plano' ? state.p2 - 2.0 : state.caso === 'esfera_parab' ? state.p2 : 0;
    const baseX = state.caso === 'viviani' ? state.p2 : 0;

    const clamp = (v: number) => Math.max(-3.0, Math.min(3.0, v));
    state.tx = clamp(mx - baseX);
    state.ty = clamp(my);
    state.tz = clamp(mz - baseZ);

    if (transInputs) {
      for (const k of ['tx', 'ty', 'tz'] as const) {
        transInputs[k].input.value = state[k].toFixed(2);
        transInputs[k].span.textContent = state[k].toFixed(2);
      }
    }
    actualizarEscena(false);
  });

  const rellenarSuperficie = (
    target: ReturnType<typeof crearMallaRecortada>,
    evalUV: (u: number, v: number) => Pt3
  ) => {
    const stride = V_SEG + 1;
    for (let i = 0; i <= U_SEG; i++) {
      const u = i / U_SEG;
      for (let j = 0; j <= V_SEG; j++) {
        const v = j / V_SEG;
        const p3 = toThree(evalUV(u, v));
        const idx = (i * stride + j) * 3;
        target.grid[idx] = p3[0];
        target.grid[idx + 1] = p3[1];
        target.grid[idx + 2] = p3[2];
      }
    }

    let vPtr = 0;
    const pushTri = (p0: Pt3, p1: Pt3, p2: Pt3) => {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      for (const p of [p0, p1, p2]) {
        if (vPtr >= MAX_OUT_VERTS) return;
        const idx = vPtr * 3;
        target.outP[idx] = p[0];
        target.outP[idx + 1] = p[1];
        target.outP[idx + 2] = p[2];
        target.outN[idx] = nx;
        target.outN[idx + 1] = ny;
        target.outN[idx + 2] = nz;
        vPtr++;
      }
    };

    const getPt = (idx: number): Pt3 => {
      const k = idx * 3;
      return [target.grid[k], target.grid[k + 1], target.grid[k + 2]];
    };

    const procesarTri = (pA: Pt3, pB: Pt3, pC: Pt3) => {
      if (
        Math.abs(pA[0]) <= L && Math.abs(pA[1]) <= L && Math.abs(pA[2]) <= L &&
        Math.abs(pB[0]) <= L && Math.abs(pB[1]) <= L && Math.abs(pB[2]) <= L &&
        Math.abs(pC[0]) <= L && Math.abs(pC[1]) <= L && Math.abs(pC[2]) <= L
      ) {
        pushTri(pA, pB, pC);
        return;
      }
      for (let ax = 0; ax < 3; ax++) {
        if (pA[ax] > L && pB[ax] > L && pC[ax] > L) return;
        if (pA[ax] < -L && pB[ax] < -L && pC[ax] < -L) return;
      }
      const clipped = clipPolygonToBox([pA, pB, pC], L);
      for (let k = 1; k + 1 < clipped.length; k++) {
        pushTri(clipped[0], clipped[k], clipped[k + 1]);
      }
    };

    for (let i = 0; i < U_SEG; i++) {
      for (let j = 0; j < V_SEG; j++) {
        const a = getPt(i * stride + j);
        const b = getPt((i + 1) * stride + j);
        const c = getPt((i + 1) * stride + (j + 1));
        const d = getPt(i * stride + (j + 1));
        procesarTri(a, b, d);
        procesarTri(b, c, d);
      }
    }

    target.geo.setDrawRange(0, vPtr);
    target.geo.attributes.position.needsUpdate = true;
    target.geo.attributes.normal.needsUpdate = true;
  };

  const actualizarSuperficiesYCurvas = (colorCurva: string) => {
    curva3D.mat.color.set(colorCurva);

    if (state.caso === 'viviani') {
      const R = state.p1;
      const r = state.p3;
      const dx = state.p2 + state.tx;
      const dy = state.ty;
      const dz = state.tz;

      rellenarSuperficie(s1Obj, (u, v) => {
        const th = u * Math.PI * 2;
        const ph = v * Math.PI;
        return [R * Math.sin(ph) * Math.cos(th), R * Math.sin(ph) * Math.sin(th), R * Math.cos(ph)];
      });
      rellenarSuperficie(s2Obj, (u, v) => {
        const th = u * Math.PI * 2;
        const z = (2 * v - 1) * L + dz;
        return [dx + r * Math.cos(th), dy + r * Math.sin(th), z];
      });
    } else if (state.caso === 'steinmetz') {
      const R = state.p1;
      const r = state.p2;
      rellenarSuperficie(s1Obj, (u, v) => {
        const th = u * Math.PI * 2;
        const y = (2 * v - 1) * L;
        return [R * Math.cos(th), y, R * Math.sin(th)];
      });
      rellenarSuperficie(s2Obj, (u, v) => {
        const th = u * Math.PI * 2;
        const x = (2 * v - 1) * L + state.tx;
        return [x, state.ty + r * Math.cos(th), state.tz + r * Math.sin(th)];
      });
    } else if (state.caso === 'parab_plano') {
      const m = state.p1;
      const h = state.p2;
      rellenarSuperficie(s1Obj, (u, v) => {
        const x = (2 * u - 1) * L;
        const y = (2 * v - 1) * L;
        return [x, y, x * x + y * y - 2.0];
      });
      rellenarSuperficie(s2Obj, (u, v) => {
        const x = (2 * u - 1) * L * 1.4;
        const y = (2 * v - 1) * L * 1.4;
        return [x, y, m * (x - state.tx) + h + state.tz - 2.0];
      });
    } else {
      const R = state.p1;
      const h = state.p2;
      const a = 0.6;
      rellenarSuperficie(s1Obj, (u, v) => {
        const th = u * Math.PI * 2;
        const ph = v * Math.PI;
        return [R * Math.sin(ph) * Math.cos(th), R * Math.sin(ph) * Math.sin(th), R * Math.cos(ph)];
      });
      rellenarSuperficie(s2Obj, (u, v) => {
        const x = (2 * u - 1) * L;
        const y = (2 * v - 1) * L;
        const dx = x - state.tx;
        const dy = y - state.ty;
        return [x, y, a * (dx * dx + dy * dy) + h + state.tz];
      });
    }

    s1Obj.surfVis.group.visible = state.mostrarS1;
    s2Obj.surfVis.group.visible = state.mostrarS2;

    let ptr3D = 0;
    let ptrXY = 0;
    let ptrXZ = 0;
    let ptrYZ = 0;

    const inBox = (p: Pt3) =>
      Math.abs(p[0]) <= L && Math.abs(p[1]) <= L && Math.abs(p[2]) <= L;

    const pushSegAll = (aMat: Pt3, bMat: Pt3) => {
      if (!inBox(aMat) || !inBox(bMat)) return;
      if (ptr3D + 2 > MAX_CURVE_VERTS) return;

      const writePair = (buf: Float32Array, ptr: number, pA: Pt3, pB: Pt3): number => {
        const p3A = toThree(pA);
        const p3B = toThree(pB);
        const i0 = ptr * 3;
        buf[i0] = p3A[0]; buf[i0 + 1] = p3A[1]; buf[i0 + 2] = p3A[2];
        buf[i0 + 3] = p3B[0]; buf[i0 + 4] = p3B[1]; buf[i0 + 5] = p3B[2];
        return ptr + 2;
      };

      ptr3D = writePair(curva3D.pos, ptr3D, aMat, bMat);
      ptrXY = writePair(proyXYLine.pos, ptrXY, [aMat[0], aMat[1], -L], [bMat[0], bMat[1], -L]);
      ptrXZ = writePair(proyXZLine.pos, ptrXZ, [aMat[0], L, aMat[2]], [bMat[0], L, bMat[2]]);
      ptrYZ = writePair(proyYZLine.pos, ptrYZ, [-L, aMat[1], aMat[2]], [-L, bMat[1], bMat[2]]);
    };

    if (state.caso === 'viviani') {
      const R = state.p1;
      const r = state.p3;
      const dx = state.p2 + state.tx;
      const dy = state.ty;
      const d = Math.hypot(dx, dy);
      const phi0 = Math.atan2(dy, dx);
      const cosLim = d > 1e-6 ? (R * R - d * d - r * r) / (2 * d * r) : (R >= r ? 1 : -1);

      if (cosLim > -1) {
        const theta0 = cosLim >= 1 ? 0 : Math.acos(Math.max(-1, Math.min(1, cosLim)));
        const thetaStart = phi0 + theta0;
        const thetaEnd = phi0 + Math.PI * 2 - theta0;

        for (const sgnZ of [-1, 1]) {
          let prev: Pt3 | null = null;
          for (let i = 0; i <= CURVE_STEPS; i++) {
            const t = i / CURVE_STEPS;
            const th = thetaStart + t * (thetaEnd - thetaStart);
            const x = dx + r * Math.cos(th);
            const y = dy + r * Math.sin(th);
            const isEndpoint = cosLim < 1 && (i === 0 || i === CURVE_STEPS);
            const z2 = isEndpoint ? 0 : Math.max(0, R * R - x * x - y * y);
            const cur: Pt3 = [x, y, sgnZ * Math.sqrt(z2)];
            if (prev) pushSegAll(prev, cur);
            prev = cur;
          }
        }
      }
    } else if (state.caso === 'steinmetz') {
      const R = state.p1;
      const r = state.p2;
      const dy = state.ty;
      const dz = state.tz;

      for (const sgnX of [-1, 1]) {
        let prev: Pt3 | null = null;
        for (let i = 0; i <= CURVE_STEPS; i++) {
          const th = (i / CURVE_STEPS) * Math.PI * 2;
          const y = dy + r * Math.cos(th);
          const z = dz + r * Math.sin(th);
          const x2 = R * R - z * z;
          if (x2 >= 0) {
            const cur: Pt3 = [sgnX * Math.sqrt(x2), y, z];
            if (prev) pushSegAll(prev, cur);
            prev = cur;
          } else {
            prev = null;
          }
        }
      }
    } else if (state.caso === 'parab_plano') {
      const m = state.p1;
      const hEff = state.p2 + state.tz - m * state.tx;
      const r2 = hEff + (m * m) / 4;
      if (r2 > 0) {
        const rad = Math.sqrt(r2);
        let prev: Pt3 | null = null;
        for (let i = 0; i <= CURVE_STEPS; i++) {
          const th = (i / CURVE_STEPS) * Math.PI * 2;
          const x = m * 0.5 + rad * Math.cos(th);
          const y = rad * Math.sin(th);
          const z = x * x + y * y - 2.0;
          const cur: Pt3 = [x, y, z];
          if (prev) pushSegAll(prev, cur);
          prev = cur;
        }
      }
    } else {
      const R = state.p1;
      const hEff = state.p2 + state.tz;
      const a = 0.6;
      const evalF = (x: number, y: number): number => {
        const dx = x - state.tx;
        const dy = y - state.ty;
        const z = a * (dx * dx + dy * dy) + hEff;
        return x * x + y * y + z * z - R * R;
      };
      const evalZ = (x: number, y: number): number => {
        const dx = x - state.tx;
        const dy = y - state.ty;
        return a * (dx * dx + dy * dy) + hEff;
      };

      const G = 96;
      const bound = Math.min(L, R + 0.1);
      const step = (2 * bound) / G;
      const vals = new Float32Array((G + 1) * (G + 1));

      for (let i = 0; i <= G; i++) {
        const x = -bound + i * step;
        for (let j = 0; j <= G; j++) {
          const y = -bound + j * step;
          vals[i * (G + 1) + j] = evalF(x, y);
        }
      }

      const interp = (x0: number, y0: number, v0: number, x1: number, y1: number, v1: number): Pt3 => {
        const t = Math.abs(v0 - v1) < 1e-8 ? 0.5 : v0 / (v0 - v1);
        const x = x0 + t * (x1 - x0);
        const y = y0 + t * (y1 - y0);
        return [x, y, evalZ(x, y)];
      };

      for (let i = 0; i < G; i++) {
        const x0 = -bound + i * step;
        const x1 = x0 + step;
        for (let j = 0; j < G; j++) {
          const y0 = -bound + j * step;
          const y1 = y0 + step;

          const v00 = vals[i * (G + 1) + j];
          const v10 = vals[(i + 1) * (G + 1) + j];
          const v11 = vals[(i + 1) * (G + 1) + (j + 1)];
          const v01 = vals[i * (G + 1) + (j + 1)];

          const mask =
            (v00 > 0 ? 1 : 0) |
            (v10 > 0 ? 2 : 0) |
            (v11 > 0 ? 4 : 0) |
            (v01 > 0 ? 8 : 0);

          if (mask === 0 || mask === 15) continue;

          const pts: Pt3[] = [];
          if ((v00 > 0) !== (v10 > 0)) pts.push(interp(x0, y0, v00, x1, y0, v10));
          if ((v10 > 0) !== (v11 > 0)) pts.push(interp(x1, y0, v10, x1, y1, v11));
          if ((v11 > 0) !== (v01 > 0)) pts.push(interp(x1, y1, v11, x0, y1, v01));
          if ((v01 > 0) !== (v00 > 0)) pts.push(interp(x0, y1, v01, x0, y0, v00));

          if (pts.length >= 2) {
            pushSegAll(pts[0], pts[1]);
          }
          if (pts.length === 4) {
            pushSegAll(pts[2], pts[3]);
          }
        }
      }
    }

    for (const [obj, ptr, vis] of [
      [curva3D, ptr3D, true],
      [proyXYLine, ptrXY, state.proyXY],
      [proyXZLine, ptrXZ, state.proyXZ],
      [proyYZLine, ptrYZ, state.proyYZ]
    ] as const) {
      obj.geo.setDrawRange(0, ptr);
      obj.geo.attributes.position.needsUpdate = true;
      obj.line.visible = vis;
    }
  };

  let lastSys = '';
  let lastProj = '';
  let lastTitulo = '';

  const actualizarEscena = (syncAnchor = true) => {
    const info = obtenerInfoInterseccion(state);

    if (info.latexSistema !== lastSys) {
      renderLatex(info.latexSistema, sysRender);
      lastSys = info.latexSistema;
    }
    if (info.latexProyXY !== lastProj) {
      renderLatex(info.latexProyXY, projRender);
      lastProj = info.latexProyXY;
    }
    if (info.titulo !== lastTitulo) {
      tipoNombre.textContent = info.titulo;
      tipoNombre.style.color = info.colorCurva;
      banner.style.borderLeftColor = info.colorCurva;
      lastTitulo = info.titulo;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Intersección:</strong> ${info.titulo}`;
    }
    tipoDetalle.textContent = info.detalle;

    if (syncAnchor) sincronizarAnchorDesdeEstado();
    actualizarSuperficiesYCurvas(info.colorCurva);
  };

  const construirSliders = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: 'p1' | 'p2' | 'p3',
      min: number,
      max: number,
      snap?: () => number
    ) => {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="0.01" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const valSpan = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        let num = parseFloat(input.value);
        if (snap) {
          const target = snap();
          if (Math.abs(num - target) < 0.03) {
            num = target;
            input.value = String(target);
          }
        }
        state[key] = num;
        valSpan.textContent = num.toFixed(2);
        actualizarEscena(true);
      };
      slidersBox.appendChild(row);
    };

    if (state.caso === 'viviani') {
      addSlider('Radio de la esfera R', 'p1', 1.4, 3.6, () => state.p2 + state.p3);
      addSlider('Radio del cilindro r', 'p3', 0.4, 3.0, () => Math.max(0.4, state.p1 - state.p2));
      addSlider('Desplazamiento base d (Tangencia: |R - r|)', 'p2', 0, 2.6, () => Math.abs(state.p1 - state.p3));
    } else if (state.caso === 'steinmetz') {
      addSlider('Radio del cilindro X (R)', 'p1', 1.0, 3.2);
      addSlider('Radio del cilindro Y (r)', 'p2', 1.0, 3.2, () => state.p1);
    } else if (state.caso === 'parab_plano') {
      addSlider('Pendiente del plano m', 'p1', -2.0, 2.0, () => 0);
      addSlider('Altura base del plano h', 'p2', -0.5, 3.5);
    } else {
      addSlider('Radio de la esfera R', 'p1', 1.5, 3.6);
      addSlider('Vértice base del paraboloide h', 'p2', -3.2, 2.5);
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
        <input type="range" min="-2.8" max="2.8" step="0.01" value="${val}" style="width:100%; accent-color:${color}; cursor:pointer;" />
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
        actualizarEscena(true);
      };

      transBox.appendChild(row);
      map[key] = { input, span };
    }

    transInputs = map as Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }>;
  };

  btnResetTrans.onclick = () => {
    state.tx = 0;
    state.ty = 0;
    state.tz = 0;
    construirSlidersTraslacion();
    actualizarEscena(true);
  };

  casoSelect.onchange = () => {
    state.caso = casoSelect.value as CasoInterseccion;
    state.tx = 0;
    state.ty = 0;
    state.tz = 0;

    if (state.caso === 'viviani') {
      state.p1 = 2.8;
      state.p2 = 1.4;
      state.p3 = 1.4;
    } else if (state.caso === 'steinmetz') {
      state.p1 = 2.2;
      state.p2 = 2.2;
    } else if (state.caso === 'parab_plano') {
      state.p1 = 0.8;
      state.p2 = 1.6;
    } else {
      state.p1 = 2.8;
      state.p2 = -1.2;
    }
    construirSliders();
    construirSlidersTraslacion();
    actualizarEscena(true);
  };

  chkGizmo.onchange = () => {
    state.mostrarGizmo = chkGizmo.checked;
    transformControls.enabled = state.mostrarGizmo;
    gizmoHelper.visible = state.mostrarGizmo;
    s2Anchor.visible = state.mostrarGizmo;
  };
  chkS1.onchange = () => {
    state.mostrarS1 = chkS1.checked;
    s1Obj.surfVis.group.visible = state.mostrarS1;
  };
  chkS2.onchange = () => {
    state.mostrarS2 = chkS2.checked;
    s2Obj.surfVis.group.visible = state.mostrarS2;
  };
  chkXY.onchange = () => {
    state.proyXY = chkXY.checked;
    proyXYLine.line.visible = state.proyXY;
  };
  chkXZ.onchange = () => {
    state.proyXZ = chkXZ.checked;
    proyXZLine.line.visible = state.proyXZ;
  };
  chkYZ.onchange = () => {
    state.proyYZ = chkYZ.checked;
    proyYZLine.line.visible = state.proyYZ;
  };

  construirSliders();
  construirSlidersTraslacion();
  actualizarEscena(true);
}