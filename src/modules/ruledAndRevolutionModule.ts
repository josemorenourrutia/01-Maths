import * as THREE from 'three/webgpu';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

type ModoGeneracion = 'revolucion' | 'reglada';
type PerfilRevolucion = 'parabola' | 'hiperbola1' | 'hiperbola2' | 'elipse' | 'recta_cono';
type TipoReglada = 'hiperboloide1' | 'paraboloide_hip' | 'conoide' | 'helicoide';

interface Module7State {
  modo: ModoGeneracion;
  perfil: PerfilRevolucion;
  anguloBarrido: number;
  paramA: number;
  paramB: number;
  mostrarGeneratriz: boolean;
  tipoReglada: TipoReglada;
  uResaltado: number;
  densidadReglas: number;
  mostrarAmbasFamilias: boolean;
  mostrarSuperficie: boolean;
}

const DOMAIN_MAX = 4.5;
const U_SEG = 72;
const V_SEG = 48;
const VERTS_PER_SHEET = (U_SEG + 1) * (V_SEG + 1);
const TOTAL_VERTS = VERTS_PER_SHEET * 2;
const MAX_OUT_VERTS = TOTAL_VERTS * 6;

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

function obtenerInfoDidactica(st: Module7State): {
  titulo: string;
  detalle: string;
  latex: string;
  color: string;
} {
  const fmt = (n: number) => n.toFixed(2);

  if (st.modo === 'revolucion') {
    const deg = `${Math.round(st.anguloBarrido)}^\\circ`;
    if (st.perfil === 'parabola') {
      return {
        titulo: 'Paraboloide de Revolución',
        detalle: 'Rotación de una parábola del plano XZ alrededor del eje Z.',
        latex: `\\begin{cases} x(t,\\theta) = t\\cos\\theta \\\\ y(t,\\theta) = t\\sin\\theta \\\\ z(t,\\theta) = ${fmt(st.paramA)}\\,t^2 \\end{cases} \\quad \\theta \\in [0, ${deg}]`,
        color: '#10b981'
      };
    }
    if (st.perfil === 'hiperbola1') {
      return {
        titulo: 'Hiperboloide de Revolución (1 Hoja)',
        detalle: 'Rotación de una hipérbola alrededor de su eje no transverso (eje Z).',
        latex: `\\frac{x^2 + y^2}{${fmt(st.paramA)}^2} - \\frac{z^2}{${fmt(st.paramB)}^2} = 1 \\quad \\theta \\in [0, ${deg}]`,
        color: '#38bdf8'
      };
    }
    if (st.perfil === 'hiperbola2') {
      return {
        titulo: 'Hiperboloide de Revolución (2 Hojas)',
        detalle: 'Rotación de una hipérbola alrededor de su eje focal (eje Z).',
        latex: `-\\frac{x^2 + y^2}{${fmt(st.paramA)}^2} + \\frac{z^2}{${fmt(st.paramB)}^2} = 1 \\quad \\theta \\in [0, ${deg}]`,
        color: '#a855f7'
      };
    }
    if (st.perfil === 'elipse') {
      return {
        titulo: 'Elipsoide de Revolución (Esferoide)',
        detalle: 'Rotación de una semielipse alrededor del eje Z (achatado si a > b, prolato si b > a).',
        latex: `\\frac{x^2 + y^2}{${fmt(st.paramA)}^2} + \\frac{z^2}{${fmt(st.paramB)}^2} = 1 \\quad \\theta \\in [0, ${deg}]`,
        color: '#f59e0b'
      };
    }
    return {
      titulo: 'Cono Circular Recto',
      detalle: 'Rotación de una recta oblicua que corta al eje Z en el origen.',
      latex: `x^2 + y^2 = ${fmt(st.paramA)}^2 z^2 \\quad \\theta \\in [0, ${deg}]`,
      color: '#eab308'
    };
  }

  if (st.tipoReglada === 'hiperboloide1') {
    return {
      titulo: 'Hiperboloide de Una Hoja (Doblemente Reglado)',
      detalle: 'Por cada punto pasan dos rectas distintas contenidas íntegramente en la superficie.',
      latex: `\\vec{r}(u, v) = \\begin{pmatrix} a\\cos u \\\\ b\\sin u \\\\ 0 \\end{pmatrix} + v \\begin{pmatrix} \\mp a\\sin u \\\\ \\pm b\\cos u \\\\ c \\end{pmatrix}`,
      color: '#38bdf8'
    };
  }
  if (st.tipoReglada === 'paraboloide_hip') {
    return {
      titulo: 'Paraboloide Hiperbólico (Doblemente Reglado)',
      detalle: 'Silla de montar generada por dos familias de rectas rectilíneas (cubiertas de Félix Candela).',
      latex: `\\frac{x^2}{a^2} - \\frac{y^2}{b^2} = z \\iff \\left(\\frac{x}{a} - \\frac{y}{b}\\right)\\left(\\frac{x}{a} + \\frac{y}{b}\\right) = z`,
      color: '#a855f7'
    };
  }
  if (st.tipoReglada === 'conoide') {
    return {
      titulo: 'Conoide de Plücker (Superficie Reglada)',
      detalle: 'Rectas horizontales que se apoyan en el eje Z y en una onda sinusoidal cilíndrica.',
      latex: `\\vec{r}(u, v) = \\begin{pmatrix} v\\cos u \\\\ v\\sin u \\\\ c\\sin(2u) \\end{pmatrix}`,
      color: '#10b981'
    };
  }
  return {
    titulo: 'Helicoide Recto (Superficie Reglada Mínima)',
    detalle: 'Una recta perpendicular al eje Z gira y asciende con paso constante.',
    latex: `\\vec{r}(u, v) = \\begin{pmatrix} v\\cos u \\\\ v\\sin u \\\\ c\\,u \\end{pmatrix}`,
    color: '#f59e0b'
  };
}

export async function mountRuledAndRevolutionModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>7. Superficies Regladas y de Revolución:</strong> Barrido angular o rectas generatrices<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>7. Superficies Regladas y de Revolución</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Generación cinemática mediante curvas meridianas o rectas generatrices
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Método de Generación</div>
      <select id="m7ModoSelect">
        <option value="revolucion">Superficie de Revolución (Rotación alrededor de Z)</option>
        <option value="reglada">Superficie Reglada (Barrido por Rectas Generatrices)</option>
      </select>

      <div id="m7SubTipoBox"></div>
    </div>

    <div class="card">
      <div class="card-title">2. Parametrización y Clasificación</div>
      <div class="math-out" id="m7EqRender" style="margin-bottom:8px;"></div>
      <div class="clasif-banner" id="m7Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m7TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m7TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Controles Cinemáticos y Visualización</div>
      <div id="m7SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
      <div id="m7ChecksBox" style="margin-top:8px;"></div>
    </div>
  `;

  const modoSelect = panel.querySelector('#m7ModoSelect') as HTMLSelectElement;
  const subTipoBox = panel.querySelector('#m7SubTipoBox') as HTMLElement;
  const eqRender = panel.querySelector('#m7EqRender') as HTMLElement;
  const banner = panel.querySelector('#m7Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m7TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m7TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m7SlidersBox') as HTMLElement;
  const checksBox = panel.querySelector('#m7ChecksBox') as HTMLElement;

  const state: Module7State = {
    modo: 'revolucion',
    perfil: 'hiperbola1',
    anguloBarrido: 270,
    paramA: 1.2,
    paramB: 1.4,
    mostrarGeneratriz: true,
    tipoReglada: 'hiperboloide1',
    uResaltado: 0.25,
    densidadReglas: 24,
    mostrarAmbasFamilias: true,
    mostrarSuperficie: true
  };

  const L = DOMAIN_MAX;
  lab.limpiarEscena(L);

  const gridPos = new Float32Array(TOTAL_VERTS * 3);
  const outPos = new Float32Array(MAX_OUT_VERTS * 3);
  const outNorm = new Float32Array(MAX_OUT_VERTS * 3);

  const surfGeo = new THREE.BufferGeometry();
  surfGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  surfGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));

  const surfVis = crearMallaTransparenteEstable(surfGeo, 0x38bdf8, 0.56, 1);
  lab.grupoEscena.add(surfVis.group);

  const MAX_LINES_VERTS = 1200;
  const fam1Pos = new Float32Array(MAX_LINES_VERTS * 3);
  const fam1Geo = new THREE.BufferGeometry();
  fam1Geo.setAttribute('position', new THREE.BufferAttribute(fam1Pos, 3));
  const fam1Lines = new THREE.LineSegments(
    fam1Geo,
    new THREE.LineBasicMaterial({ color: 0xfacc15 })
  );
  fam1Lines.renderOrder = 3;

  const fam2Pos = new Float32Array(MAX_LINES_VERTS * 3);
  const fam2Geo = new THREE.BufferGeometry();
  fam2Geo.setAttribute('position', new THREE.BufferAttribute(fam2Pos, 3));
  const fam2Lines = new THREE.LineSegments(
    fam2Geo,
    new THREE.LineBasicMaterial({ color: 0xf43f5e })
  );
  fam2Lines.renderOrder = 3;

  const hiPos = new Float32Array(400 * 3);
  const hiGeo = new THREE.BufferGeometry();
  hiGeo.setAttribute('position', new THREE.BufferAttribute(hiPos, 3));
  const hiLines = new THREE.LineSegments(
    hiGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff })
  );
  hiLines.renderOrder = 4;

  lab.grupoEscena.add(fam1Lines, fam2Lines, hiLines);

  const evalSuperficie = (sheet: number, u: number, v: number): Pt3 => {
    const a = state.paramA;
    const b = state.paramB;

    if (state.modo === 'revolucion') {
      const thetaMax = (state.anguloBarrido * Math.PI) / 180;
      const theta = u * thetaMax;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      if (state.perfil === 'parabola') {
        const rMax = Math.sqrt(L / Math.max(0.15, a));
        const r = v * Math.min(L * 1.2, rMax * 1.1);
        const z = a * r * r;
        return [r * ct, r * st, z];
      }
      if (state.perfil === 'hiperbola1') {
        const tMax = Math.asinh((L * 1.4) / b);
        const t = (2 * v - 1) * tMax;
        const r = a * Math.cosh(t);
        const z = b * Math.sinh(t);
        return [r * ct, r * st, z];
      }
      if (state.perfil === 'hiperbola2') {
        const sgn = sheet === 0 ? 1 : -1;
        const maxRatio = Math.max(1.02, (L * 1.4) / b);
        const tMax = Math.acosh(maxRatio);
        const t = v * tMax;
        const r = a * Math.sinh(t);
        const z = sgn * b * Math.cosh(t);
        return [r * ct, r * st, z];
      }
      if (state.perfil === 'elipse') {
        const phi = v * Math.PI;
        const r = a * Math.sin(phi);
        const z = b * Math.cos(phi);
        return [r * ct, r * st, z];
      }
      const z = (2 * v - 1) * L;
      const r = a * Math.abs(z);
      return [r * ct, r * st, z];
    }

    const ang = u * Math.PI * 2;
    if (state.tipoReglada === 'hiperboloide1') {
      const t = (2 * v - 1) * (L / b) * 1.3;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const x = a * (ca - t * sa);
      const y = b * (sa + t * ca);
      const z = b * t;
      return [x, y, z];
    }
    if (state.tipoReglada === 'paraboloide_hip') {
      const su = (2 * u - 1) * L * 1.3;
      const sv = (2 * v - 1) * L * 1.3;
      const x = su;
      const y = sv;
      const z = ((x * x) / (a * a) - (y * y) / (b * b)) * 0.45;
      return [x, y, z];
    }
    if (state.tipoReglada === 'conoide') {
      const r = (2 * v - 1) * L * 1.1;
      const x = r * Math.cos(ang);
      const y = r * Math.sin(ang);
      const z = b * Math.sin(2 * ang);
      return [x, y, z];
    }
    const twist = (2 * u - 1) * Math.PI * 1.5;
    const r = (2 * v - 1) * L * 0.95;
    const x = r * Math.cos(twist);
    const y = r * Math.sin(twist);
    const z = b * twist * 0.75;
    return [x, y, z];
  };

  const toThree = (p: Pt3): Pt3 => [p[0], p[2], -p[1]];

  const reconstruirGeometria = () => {
    const stride = V_SEG + 1;
    const hojas =
      state.modo === 'revolucion' && state.perfil === 'hiperbola2' ? 2 : 1;

    for (let sheet = 0; sheet < hojas; sheet++) {
      const base = sheet * VERTS_PER_SHEET;
      for (let i = 0; i <= U_SEG; i++) {
        const u = i / U_SEG;
        for (let j = 0; j <= V_SEG; j++) {
          const v = j / V_SEG;
          const p3 = toThree(evalSuperficie(sheet, u, v));
          const idx = (base + i * stride + j) * 3;
          gridPos[idx] = p3[0];
          gridPos[idx + 1] = p3[1];
          gridPos[idx + 2] = p3[2];
        }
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
        outPos[idx] = p[0];
        outPos[idx + 1] = p[1];
        outPos[idx + 2] = p[2];
        outNorm[idx] = nx;
        outNorm[idx + 1] = ny;
        outNorm[idx + 2] = nz;
        vPtr++;
      }
    };

    const getPt = (idx: number): Pt3 => {
      const k = idx * 3;
      return [gridPos[k], gridPos[k + 1], gridPos[k + 2]];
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

    for (let sheet = 0; sheet < hojas; sheet++) {
      const base = sheet * VERTS_PER_SHEET;
      for (let i = 0; i < U_SEG; i++) {
        for (let j = 0; j < V_SEG; j++) {
          const a = getPt(base + i * stride + j);
          const b = getPt(base + (i + 1) * stride + j);
          const c = getPt(base + (i + 1) * stride + (j + 1));
          const d = getPt(base + i * stride + (j + 1));
          procesarTri(a, b, d);
          procesarTri(b, c, d);
        }
      }
    }

    surfGeo.setDrawRange(0, vPtr);
    surfGeo.attributes.position.needsUpdate = true;
    surfGeo.attributes.normal.needsUpdate = true;
    surfVis.group.visible = state.mostrarSuperficie;

    let f1Ptr = 0;
    let f2Ptr = 0;
    let hiPtr = 0;

    const pushSeg = (buf: Float32Array, ptr: number, maxV: number, a: Pt3, b: Pt3): number => {
      if (ptr + 2 > maxV) return ptr;
      const inA = Math.abs(a[0]) <= L && Math.abs(a[1]) <= L && Math.abs(a[2]) <= L;
      const inB = Math.abs(b[0]) <= L && Math.abs(b[1]) <= L && Math.abs(b[2]) <= L;
      if (!inA || !inB) return ptr;
      const i0 = ptr * 3;
      buf[i0] = a[0]; buf[i0 + 1] = a[1]; buf[i0 + 2] = a[2];
      buf[i0 + 3] = b[0]; buf[i0 + 4] = b[1]; buf[i0 + 5] = b[2];
      return ptr + 2;
    };

    if (state.modo === 'revolucion') {
      fam1Lines.visible = false;
      fam2Lines.visible = false;
      hiLines.visible = state.mostrarGeneratriz;

      if (state.mostrarGeneratriz) {
        const sub = 64;
        for (let sheet = 0; sheet < hojas; sheet++) {
          for (const uEdge of [0, 1]) {
            for (let j = 0; j < sub; j++) {
              const p0 = toThree(evalSuperficie(sheet, uEdge, j / sub));
              const p1 = toThree(evalSuperficie(sheet, uEdge, (j + 1) / sub));
              hiPtr = pushSeg(hiPos, hiPtr, 400, p0, p1);
            }
          }
        }
      }
    } else {
      fam1Lines.visible = true;
      fam2Lines.visible = state.mostrarAmbasFamilias;
      hiLines.visible = true;

      const N = Math.round(state.densidadReglas);
      const steps = 28;
      const a = state.paramA;
      const b = state.paramB;

      for (let j = 0; j < steps; j++) {
        const p0 = toThree(evalSuperficie(0, state.uResaltado, j / steps));
        const p1 = toThree(evalSuperficie(0, state.uResaltado, (j + 1) / steps));
        hiPtr = pushSeg(hiPos, hiPtr, 400, p0, p1);
      }

      for (let k = 0; k < N; k++) {
        const u = k / N;
        for (let j = 0; j < steps; j++) {
          const v0 = j / steps;
          const v1 = (j + 1) / steps;
          const p0 = toThree(evalSuperficie(0, u, v0));
          const p1 = toThree(evalSuperficie(0, u, v1));
          f1Ptr = pushSeg(fam1Pos, f1Ptr, MAX_LINES_VERTS, p0, p1);
        }

        if (state.mostrarAmbasFamilias) {
          if (state.tipoReglada === 'hiperboloide1') {
            const ang = u * Math.PI * 2;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            for (let j = 0; j < steps; j++) {
              const t0 = (2 * (j / steps) - 1) * (L / b) * 1.3;
              const t1 = (2 * ((j + 1) / steps) - 1) * (L / b) * 1.3;
              const q0 = toThree([a * (ca + t0 * sa), b * (sa - t0 * ca), b * t0]);
              const q1 = toThree([a * (ca + t1 * sa), b * (sa - t1 * ca), b * t1]);
              f2Ptr = pushSeg(fam2Pos, f2Ptr, MAX_LINES_VERTS, q0, q1);
            }
          } else if (state.tipoReglada === 'paraboloide_hip') {
            const cVal = (2 * u - 1) * 2.2;
            for (let j = 0; j < steps; j++) {
              const s0 = (2 * (j / steps) - 1) * L * 1.2;
              const s1 = (2 * ((j + 1) / steps) - 1) * L * 1.2;
              const x0 = a * (cVal + s0) * 0.5;
              const y0 = b * (cVal - s0) * 0.5;
              const z0 = ((x0 * x0) / (a * a) - (y0 * y0) / (b * b)) * 0.45;

              const x1 = a * (cVal + s1) * 0.5;
              const y1 = b * (cVal - s1) * 0.5;
              const z1 = ((x1 * x1) / (a * a) - (y1 * y1) / (b * b)) * 0.45;
              f2Ptr = pushSeg(fam2Pos, f2Ptr, MAX_LINES_VERTS, toThree([x0, y0, z0]), toThree([x1, y1, z1]));
            }
          }
        }
      }
    }

    fam1Geo.setDrawRange(0, f1Ptr);
    fam1Geo.attributes.position.needsUpdate = true;
    fam2Geo.setDrawRange(0, f2Ptr);
    fam2Geo.attributes.position.needsUpdate = true;
    hiGeo.setDrawRange(0, hiPtr);
    hiGeo.attributes.position.needsUpdate = true;
  };

  let lastLatex = '';
  let lastTitulo = '';

  const actualizarEscena = () => {
    const info = obtenerInfoDidactica(state);

    if (info.latex !== lastLatex) {
      renderLatex(info.latex, eqRender);
      lastLatex = info.latex;
    }
    if (info.titulo !== lastTitulo) {
      tipoNombre.textContent = info.titulo;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      surfVis.setColor(info.color);
      lastTitulo = info.titulo;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Superficie:</strong> ${info.titulo}`;
    }
    tipoDetalle.textContent = info.detalle;

    reconstruirGeometria();
  };

  const construirControles = () => {
    subTipoBox.innerHTML = '';
    slidersBox.innerHTML = '';
    checksBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: keyof Module7State,
      min: number,
      max: number,
      step: number
    ) => {
      const val = state[key] as number;
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${step >= 1 ? Math.round(val) : val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const valSpan = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        const num = parseFloat(input.value);
        (state[key] as number) = num;
        valSpan.textContent = step >= 1 ? String(Math.round(num)) : num.toFixed(2);
        actualizarEscena();
      };
      slidersBox.appendChild(row);
    };

    if (state.modo === 'revolucion') {
      subTipoBox.innerHTML = `
        <div style="font-size:11px; color:#a1a1aa; margin-bottom:4px;">Curva generatriz (en el plano XZ):</div>
        <select id="m7PerfilSelect">
          <option value="hiperbola1">Hipérbola (eje no transverso → 1 Hoja)</option>
          <option value="hiperbola2">Hipérbola (eje focal → 2 Hojas)</option>
          <option value="parabola">Parábola (z = a·r² → Paraboloide)</option>
          <option value="elipse">Semielipse (→ Elipsoide)</option>
          <option value="recta_cono">Recta oblicua (→ Cono)</option>
        </select>
      `;
      const perfilSelect = subTipoBox.querySelector('#m7PerfilSelect') as HTMLSelectElement;
      perfilSelect.value = state.perfil;
      perfilSelect.onchange = () => {
        state.perfil = perfilSelect.value as PerfilRevolucion;
        actualizarEscena();
      };

      addSlider('Ángulo de barrido θ (°)', 'anguloBarrido', 15, 360, 1);
      addSlider('Parámetro radial a', 'paramA', 0.4, 2.5, 0.05);
      addSlider('Parámetro axial b', 'paramB', 0.5, 2.5, 0.05);

      checksBox.innerHTML = `
        <label class="check-row">
          <input type="checkbox" id="m7ChkGen" ${state.mostrarGeneratriz ? 'checked' : ''} />
          Resaltar curva generatriz inicial y final (blanco)
        </label>
        <label class="check-row" style="margin-top:4px;">
          <input type="checkbox" id="m7ChkSurf" ${state.mostrarSuperficie ? 'checked' : ''} />
          Mostrar superficie barrida
        </label>
      `;
      (checksBox.querySelector('#m7ChkGen') as HTMLInputElement).onchange = (e) => {
        state.mostrarGeneratriz = (e.target as HTMLInputElement).checked;
        actualizarEscena();
      };
      (checksBox.querySelector('#m7ChkSurf') as HTMLInputElement).onchange = (e) => {
        state.mostrarSuperficie = (e.target as HTMLInputElement).checked;
        actualizarEscena();
      };
    } else {
      subTipoBox.innerHTML = `
        <div style="font-size:11px; color:#a1a1aa; margin-bottom:4px;">Superficie reglada:</div>
        <select id="m7RegladaSelect">
          <option value="hiperboloide1">Hiperboloide de 1 Hoja (Doblemente Reglado)</option>
          <option value="paraboloide_hip">Paraboloide Hiperbólico (Doblemente Reglado)</option>
          <option value="conoide">Conoide de Plücker</option>
          <option value="helicoide">Helicoide Recto</option>
        </select>
      `;
      const regladaSelect = subTipoBox.querySelector('#m7RegladaSelect') as HTMLSelectElement;
      regladaSelect.value = state.tipoReglada;
      regladaSelect.onchange = () => {
        state.tipoReglada = regladaSelect.value as TipoReglada;
        actualizarEscena();
      };

      addSlider('Deslizar generatriz activa u', 'uResaltado', 0, 1, 0.01);
      addSlider('Número de rectas visibles', 'densidadReglas', 6, 48, 2);
      addSlider('Parámetro geométrico a', 'paramA', 0.6, 2.2, 0.05);
      addSlider('Parámetro geométrico b', 'paramB', 0.6, 2.2, 0.05);

      checksBox.innerHTML = `
        <label class="check-row">
          <input type="checkbox" id="m7ChkFam2" ${state.mostrarAmbasFamilias ? 'checked' : ''} />
          Mostrar 2ª familia de rectas (amarillo + rojo)
        </label>
        <label class="check-row" style="margin-top:4px;">
          <input type="checkbox" id="m7ChkSurf" ${state.mostrarSuperficie ? 'checked' : ''} />
          Mostrar malla de la superficie
        </label>
      `;
      (checksBox.querySelector('#m7ChkFam2') as HTMLInputElement).onchange = (e) => {
        state.mostrarAmbasFamilias = (e.target as HTMLInputElement).checked;
        actualizarEscena();
      };
      (checksBox.querySelector('#m7ChkSurf') as HTMLInputElement).onchange = (e) => {
        state.mostrarSuperficie = (e.target as HTMLInputElement).checked;
        actualizarEscena();
      };
    }
  };

  modoSelect.onchange = () => {
    state.modo = modoSelect.value as ModoGeneracion;
    construirControles();
    actualizarEscena();
  };

  construirControles();
  actualizarEscena();
}