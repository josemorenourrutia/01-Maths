import * as THREE from 'three/webgpu';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

type FamiliaCanonica = 'central' | 'paraboloide';

interface ExplorerState {
  familia: FamiliaCanonica;
  alpha: number;
  beta: number;
  gamma: number;
  a: number;
  b: number;
  c: number;
  d: number;
  p: number;
  mostrarTrazas: boolean;
}

const DOMAIN_MAX = 6.0;
const U_SEG = 72;
const V_SEG = 48;
const VERTS_PER_SHEET = (U_SEG + 1) * (V_SEG + 1);
const TOTAL_VERTS = VERTS_PER_SHEET * 2;
const MAX_OUT_VERTS = TOTAL_VERTS * 6;
const EPS_ZERO = 0.025;

type Pt3 = [number, number, number];

function clasificarEstado(st: ExplorerState): {
  nombre: string;
  detalle: string;
  latex: string;
  color: string;
  ejeDegenerado: [Pt3, Pt3] | null;
  puntoDegenerado: boolean;
} {
  const L = DOMAIN_MAX;
  const fmt = (n: number) => (Math.abs(n) < EPS_ZERO ? '0' : n.toFixed(2));
  const term = (coef: number, varName: string, denom: number, primero = false) => {
    if (Math.abs(coef) < EPS_ZERO) return '';
    const sgn = coef >= 0 ? (primero ? '' : ' + ') : ' - ';
    const absC = Math.abs(coef);
    const pref = Math.abs(absC - 1) < 1e-3 ? '' : `${fmt(absC)}\\,`;
    return `${sgn}${pref}\\frac{${varName}^2}{${fmt(denom)}^2}`;
  };

  if (st.familia === 'central') {
    const t1 = term(st.alpha, 'x', st.a, true);
    const t2 = term(st.beta, 'y', st.b, t1 === '');
    const t3 = term(st.gamma, 'z', st.c, t1 === '' && t2 === '');
    const lhs = `${t1}${t2}${t3}` || '0';
    const latex = `${lhs} = ${fmt(st.d)}`;

    const coefs = [st.alpha, st.beta, st.gamma];
    const activosIdx = [0, 1, 2].filter((i) => Math.abs(coefs[i]) >= EPS_ZERO);
    const activos = activosIdx.map((i) => coefs[i]);
    const pos = activos.filter((v) => v > 0).length;
    const neg = activos.filter((v) => v < 0).length;
    const dZero = Math.abs(st.d) < EPS_ZERO;

    if (activos.length === 3) {
      if (dZero) {
        return pos === 3 || neg === 3
          ? {
            nombre: 'Punto (0, 0, 0)',
            detalle: 'Cono imaginario: única solución real en el origen (0, 0, 0).',
            latex,
            color: '#eab308',
            ejeDegenerado: null,
            puntoDegenerado: true
          }
          : {
            nombre: 'Cono Cuádrico Real',
            detalle: 'Transición crítica d = 0 entre 1 y 2 hojas.',
            latex,
            color: '#38bdf8',
            ejeDegenerado: null,
            puntoDegenerado: false
          };
      }
      if (pos === 3) {
        return st.d > 0
          ? { nombre: 'Elipsoide Real', detalle: `Superficie cerrada con semiejes (${fmt(st.a * Math.sqrt(st.d))}, ${fmt(st.b * Math.sqrt(st.d))}, ${fmt(st.c * Math.sqrt(st.d))}).`, latex, color: '#10b981', ejeDegenerado: null, puntoDegenerado: false }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Suma de cuadrados igual a número negativo (vacío).', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
      }
      if (neg === 3) {
        return st.d < 0
          ? { nombre: 'Elipsoide Real', detalle: 'Todos los términos negativos con d < 0.', latex, color: '#10b981', ejeDegenerado: null, puntoDegenerado: false }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Conjunto vacío en R³.', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
      }
      const signosEfectivos = [st.alpha / st.d, st.beta / st.d, st.gamma / st.d];
      const posEf = signosEfectivos.filter((v) => v > 0).length;
      return posEf === 2
        ? { nombre: 'Hiperboloide de Una Hoja', detalle: 'Superficie conexa reglada (2 signos +, 1 signo -).', latex, color: '#38bdf8', ejeDegenerado: null, puntoDegenerado: false }
        : { nombre: 'Hiperboloide de Dos Hojas', detalle: 'Dos componentes desconectadas (1 signo +, 2 signos -).', latex, color: '#a855f7', ejeDegenerado: null, puntoDegenerado: false };
    }

    if (activos.length === 2) {
      if (dZero) {
        if (pos === 2 || neg === 2) {
          const ejeLibre = [0, 1, 2].find((i) => !activosIdx.includes(i))!;
          const seg: [Pt3, Pt3] =
            ejeLibre === 0
              ? [[-L, 0, 0], [L, 0, 0]]
              : ejeLibre === 1
                ? [[0, 0, -L], [0, 0, L]]
                : [[0, -L, 0], [0, L, 0]];
          return {
            nombre: 'Recta (Eje degenerado)',
            detalle: 'Dos planos imaginarios que se cortan en un eje real.',
            latex,
            color: '#eab308',
            ejeDegenerado: seg,
            puntoDegenerado: false
          };
        }
        return { nombre: 'Dos Planos Secantes', detalle: 'Superficie degenerada en dos planos que se cruzan.', latex, color: '#eab308', ejeDegenerado: null, puntoDegenerado: false };
      }
      if (pos === 2) {
        return st.d > 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981', ejeDegenerado: null, puntoDegenerado: false }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
      }
      if (neg === 2) {
        return st.d < 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981', ejeDegenerado: null, puntoDegenerado: false }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
      }
      return { nombre: 'Cilindro Hiperbólico', detalle: 'Dos hojas cilíndricas abiertas.', latex, color: '#a855f7', ejeDegenerado: null, puntoDegenerado: false };
    }

    if (activos.length === 1) {
      if (dZero) {
        return { nombre: 'Plano Doble (Coincidente)', detalle: 'Un plano coordenado con multiplicidad 2.', latex, color: '#eab308', ejeDegenerado: null, puntoDegenerado: false };
      }
      const prod = activos[0] * st.d;
      return prod > 0
        ? { nombre: 'Dos Planos Paralelos', detalle: 'Par de planos simétricos respecto al origen.', latex, color: '#38bdf8', ejeDegenerado: null, puntoDegenerado: false }
        : { nombre: 'Planos Paralelos Imaginarios', detalle: 'Sin puntos reales.', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
    }

    if (dZero) {
      return {
        nombre: 'Plano Degenerado z = 0 (Identidad 0 = 0)',
        detalle: 'Todos los coeficientes son cero; se muestra el plano base z = 0.',
        latex,
        color: '#eab308',
        ejeDegenerado: null,
        puntoDegenerado: false
      };
    }

    return { nombre: 'Conjunto Vacío (0 = d)', detalle: 'Sin soluciones reales en R³.', latex, color: '#f43f5e', ejeDegenerado: null, puntoDegenerado: false };
  }

  // Familia paraboloide: alpha * x^2/a^2 + beta * y^2/b^2 = 2 * p * z
  const t1 = term(st.alpha, 'x', st.a, true);
  const t2 = term(st.beta, 'y', st.b, t1 === '');
  const lhs = `${t1}${t2}` || '0';
  const rhs = Math.abs(st.p) < EPS_ZERO ? '0' : `${fmt(2 * st.p)}\\,z`;
  const latex = `${lhs} = ${rhs}`;

  const activos = [st.alpha, st.beta].filter((v) => Math.abs(v) >= EPS_ZERO);
  const pos = activos.filter((v) => v > 0).length;
  const neg = activos.filter((v) => v < 0).length;

  if (Math.abs(st.p) < EPS_ZERO) {
    if (activos.length === 2) {
      if (pos === 1 && neg === 1) {
        return {
          nombre: 'Dos Planos Verticales Secantes',
          detalle: 'Con p = 0 el paraboloide hiperbólico degenera en 2 planos.',
          latex,
          color: '#eab308',
          ejeDegenerado: null,
          puntoDegenerado: false
        };
      }
      return {
        nombre: 'Eje Z Degenerado (x = 0, y = 0)',
        detalle: 'Con p = 0 y signos iguales, la única solución real es la recta eje Z.',
        latex,
        color: '#eab308',
        ejeDegenerado: [[0, -L, 0], [0, L, 0]],
        puntoDegenerado: false
      };
    }
    if (activos.length === 1) {
      const esX = Math.abs(st.alpha) >= EPS_ZERO;
      return {
        nombre: esX ? 'Plano Doble Vertical x = 0' : 'Plano Doble Vertical y = 0',
        detalle: 'Plano coordenado vertical con multiplicidad 2.',
        latex,
        color: '#eab308',
        ejeDegenerado: null,
        puntoDegenerado: false
      };
    }
    return {
      nombre: 'Plano Degenerado z = 0',
      detalle: 'Todos los coeficientes son cero (0 = 0); se representa el plano z = 0.',
      latex,
      color: '#eab308',
      ejeDegenerado: null,
      puntoDegenerado: false
    };
  }

  if (activos.length === 2) {
    return pos === 2 || neg === 2
      ? { nombre: 'Paraboloide Elíptico', detalle: 'Taza o cúpula según el signo de α·p.', latex, color: '#10b981', ejeDegenerado: null, puntoDegenerado: false }
      : { nombre: 'Paraboloide Hiperbólico', detalle: 'Silla de montar con curvaturas opuestas en X e Y.', latex, color: '#a855f7', ejeDegenerado: null, puntoDegenerado: false };
  }

  if (activos.length === 1) {
    return { nombre: 'Cilindro Parabólico', detalle: 'Transición α o β = 0 entre paraboloide elíptico e hiperbólico.', latex, color: '#38bdf8', ejeDegenerado: null, puntoDegenerado: false };
  }

  return {
    nombre: 'Plano Horizontal z = 0',
    detalle: 'Ambos coeficientes cuadráticos son cero (2pz = 0 ⇒ z = 0).',
    latex,
    color: '#eab308',
    ejeDegenerado: null,
    puntoDegenerado: false
  };
}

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
    opacity: opacity * 0.65, // Interior ligeramente más suave para dar profundidad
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

function actualizarGeometriaParametrica(
  st: ExplorerState,
  gridPos: Float32Array,
  outPos: Float32Array,
  outNorm: Float32Array,
  geo: THREE.BufferGeometry
): void {
  const L = DOMAIN_MAX;
  const stride = V_SEG + 1;
  let hojasActivas = 0;
  let normalFija: Pt3 | null = null;

  const escribirHoja = (
    sheetIdx: number,
    evalUV: (u: number, v: number) => Pt3
  ) => {
    hojasActivas = Math.max(hojasActivas, sheetIdx + 1);
    const base = sheetIdx * VERTS_PER_SHEET;
    for (let i = 0; i <= U_SEG; i++) {
      const u = i / U_SEG;
      for (let j = 0; j <= V_SEG; j++) {
        const v = j / V_SEG;
        const [x, y, z] = evalUV(u, v);
        const idx = (base + i * stride + j) * 3;
        gridPos[idx] = x;
        gridPos[idx + 1] = z;
        gridPos[idx + 2] = -y;
      }
    }
  };

  const evalNormalThree = (tx: number, ty: number, tz: number): Pt3 => {
    if (normalFija) return normalFija;

    const x = tx;
    const y = -tz;
    const z = ty;
    let gx = 0;
    let gy = 0;
    let gz = 0;

    if (st.familia === 'central') {
      gx = (2 * st.alpha * x) / (st.a * st.a);
      gy = (2 * st.beta * y) / (st.b * st.b);
      gz = (2 * st.gamma * z) / (st.c * st.c);
    } else {
      gx = (2 * st.alpha * x) / (st.a * st.a);
      gy = (2 * st.beta * y) / (st.b * st.b);
      gz = -2 * st.p;
    }

    const nx = gx;
    const ny = gz;
    const nz = -gy;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return [0, 1, 0];
    return [nx / len, ny / len, nz / len];
  };

  if (st.familia === 'paraboloide') {
    const pEff = Math.abs(st.p) < EPS_ZERO ? 0 : st.p;
    const aAct = Math.abs(st.alpha) >= EPS_ZERO;
    const bAct = Math.abs(st.beta) >= EPS_ZERO;

    if (pEff === 0) {
      if (aAct && bAct && st.alpha * st.beta < 0) {
        const k = Math.sqrt(Math.abs(st.alpha / st.beta)) * (st.b / st.a);
        escribirHoja(0, (u, v) => {
          const x = (2 * u - 1) * L;
          const z = (2 * v - 1) * L;
          return [x, k * x, z];
        });
        escribirHoja(1, (u, v) => {
          const x = (2 * u - 1) * L;
          const z = (2 * v - 1) * L;
          return [x, -k * x, z];
        });
      } else if (!aAct && !bAct) {
        normalFija = [0, 1, 0];
        escribirHoja(0, (u, v) => [
          (2 * u - 1) * L,
          (2 * v - 1) * L,
          0
        ]);
      } else if (aAct && !bAct) {
        normalFija = [1, 0, 0];
        escribirHoja(0, (u, v) => [
          0,
          (2 * u - 1) * L,
          (2 * v - 1) * L
        ]);
      } else if (!aAct && bAct) {
        normalFija = [0, 0, -1];
        escribirHoja(0, (u, v) => [
          (2 * u - 1) * L,
          0,
          (2 * v - 1) * L
        ]);
      }
    } else {
      if (!aAct && !bAct) {
        normalFija = [0, 1, 0];
      }
      escribirHoja(0, (u, v) => {
        const x = (2 * u - 1) * L;
        const y = (2 * v - 1) * L;
        const z =
          ((st.alpha * x * x) / (st.a * st.a) + (st.beta * y * y) / (st.b * st.b)) /
          (2 * pEff);
        return [x, y, z];
      });
    }
  } else {
    const coefs = [st.alpha, st.beta, st.gamma];
    const semis = [st.a, st.b, st.c];
    const activos = [0, 1, 2].filter((i) => Math.abs(coefs[i]) >= EPS_ZERO);
    const dZero = Math.abs(st.d) < EPS_ZERO;

    const perm = (eje: number, v0: number, v1: number, v2: number): Pt3 => {
      if (eje === 0) return [v2, v0, v1];
      if (eje === 1) return [v0, v2, v1];
      return [v0, v1, v2];
    };

    if (activos.length === 3) {
      const pos = activos.filter((i) => coefs[i] > 0);
      const neg = activos.filter((i) => coefs[i] < 0);

      if ((pos.length === 3 && st.d >= EPS_ZERO) || (neg.length === 3 && st.d <= -EPS_ZERO)) {
        const rx = st.a * Math.sqrt(Math.abs(st.d / st.alpha));
        const ry = st.b * Math.sqrt(Math.abs(st.d / st.beta));
        const rz = st.c * Math.sqrt(Math.abs(st.d / st.gamma));
        escribirHoja(0, (u, v) => {
          const theta = u * Math.PI * 2;
          const phi = v * Math.PI;
          const sp = Math.sin(phi);
          return [rx * sp * Math.cos(theta), ry * sp * Math.sin(theta), rz * Math.cos(phi)];
        });
      } else if (pos.length > 0 && neg.length > 0) {
        const ejeUnico = pos.length === 1 ? pos[0] : neg[0];
        const otros = [0, 1, 2].filter((i) => i !== ejeUnico);
        const e0 = otros[0];
        const e1 = otros[1];

        const cU = coefs[ejeUnico];
        const c0 = coefs[e0];
        const rU = semis[ejeUnico] / Math.sqrt(Math.abs(cU));
        const r0 = semis[e0] / Math.sqrt(Math.abs(c0));
        const r1 = semis[e1] / Math.sqrt(Math.abs(coefs[e1]));
        const k = st.d / c0;

        if (dZero) {
          const hMax = (L * 1.6) / rU;
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * hMax;
            const rad = Math.abs(t);
            return perm(ejeUnico, r0 * rad * Math.cos(theta), r1 * rad * Math.sin(theta), rU * t);
          });
        } else if (k > 0) {
          const sk = Math.sqrt(k);
          const tMax = Math.asinh((L * 1.6) / (rU * sk));
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * tMax;
            const ch = sk * Math.cosh(t);
            const sh = sk * Math.sinh(t);
            return perm(ejeUnico, r0 * ch * Math.cos(theta), r1 * ch * Math.sin(theta), rU * sh);
          });
        } else {
          const sk = Math.sqrt(Math.abs(k));
          const maxRatio = (L * 1.6) / (rU * sk);
          if (maxRatio > 1) {
            const tMax = Math.acosh(maxRatio);
            for (const sgn of [-1, 1]) {
              const sheet = sgn === 1 ? 0 : 1;
              escribirHoja(sheet, (u, v) => {
                const theta = u * Math.PI * 2;
                const t = v * tMax;
                const sh = sk * Math.sinh(t);
                const ch = sgn * sk * Math.cosh(t);
                return perm(ejeUnico, r0 * sh * Math.cos(theta), r1 * sh * Math.sin(theta), rU * ch);
              });
            }
          }
        }
      }
    } else if (activos.length === 2) {
      const ejeLibre = [0, 1, 2].find((i) => !activos.includes(i))!;
      const [e0, e1] = activos;
      const c0 = coefs[e0];
      const c1 = coefs[e1];

      if (c0 * c1 > 0 && st.d * c0 >= EPS_ZERO) {
        const r0 = semis[e0] * Math.sqrt(st.d / c0);
        const r1 = semis[e1] * Math.sqrt(st.d / c1);
        escribirHoja(0, (u, v) => {
          const theta = u * Math.PI * 2;
          const h = (2 * v - 1) * L;
          return perm(ejeLibre, r0 * Math.cos(theta), r1 * Math.sin(theta), h);
        });
      } else if (c0 * c1 < 0) {
        const ejePos = st.d >= 0 ? (c0 > 0 ? e0 : e1) : c0 < 0 ? e0 : e1;
        const ejeNeg = ejePos === e0 ? e1 : e0;
        const rP = semis[ejePos] / Math.sqrt(Math.abs(coefs[ejePos]));
        const rN = semis[ejeNeg] / Math.sqrt(Math.abs(coefs[ejeNeg]));
        const absD = dZero ? 0 : Math.abs(st.d);

        for (const sgn of [-1, 1]) {
          const sheet = sgn === 1 ? 0 : 1;
          escribirHoja(sheet, (u, v) => {
            const xN = (2 * u - 1) * L * 1.4;
            const h = (2 * v - 1) * L;
            const xP = sgn * rP * Math.sqrt(absD + (xN / rN) * (xN / rN));
            const out: Pt3 = [0, 0, 0];
            out[ejePos] = xP;
            out[ejeNeg] = xN;
            out[ejeLibre] = h;
            return out;
          });
        }
      }
    } else if (activos.length === 1) {
      const e0 = activos[0];
      const [o0, o1] = [0, 1, 2].filter((i) => i !== e0);
      const ratio = dZero ? 0 : st.d / coefs[e0];
      normalFija = e0 === 0 ? [1, 0, 0] : e0 === 1 ? [0, 0, -1] : [0, 1, 0];
      if (ratio >= 0) {
        const val = semis[e0] * Math.sqrt(ratio);
        escribirHoja(0, (u, v) => {
          const out: Pt3 = [0, 0, 0];
          out[e0] = val;
          out[o0] = (2 * u - 1) * L;
          out[o1] = (2 * v - 1) * L;
          return out;
        });
        if (val > 1e-3) {
          escribirHoja(1, (u, v) => {
            const out: Pt3 = [0, 0, 0];
            out[e0] = -val;
            out[o0] = (2 * u - 1) * L;
            out[o1] = (2 * v - 1) * L;
            return out;
          });
        }
      }
    } else if (dZero) {
      normalFija = [0, 1, 0];
      escribirHoja(0, (u, v) => [
        (2 * u - 1) * L,
        (2 * v - 1) * L,
        0
      ]);
    }
  }

  let vPtr = 0;

  const pushTri = (p0: Pt3, p1: Pt3, p2: Pt3) => {
    for (const p of [p0, p1, p2]) {
      if (vPtr >= MAX_OUT_VERTS) return;
      const idx = vPtr * 3;
      outPos[idx] = p[0];
      outPos[idx + 1] = p[1];
      outPos[idx + 2] = p[2];

      const n = evalNormalThree(p[0], p[1], p[2]);
      outNorm[idx] = n[0];
      outNorm[idx + 1] = n[1];
      outNorm[idx + 2] = n[2];
      vPtr++;
    }
  };

  const getPt = (vIdx: number): Pt3 => {
    const p = vIdx * 3;
    return [gridPos[p], gridPos[p + 1], gridPos[p + 2]];
  };

  const procesarTriangulo = (pA: Pt3, pB: Pt3, pC: Pt3) => {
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

  for (let sheet = 0; sheet < hojasActivas; sheet++) {
    const base = sheet * VERTS_PER_SHEET;
    for (let i = 0; i < U_SEG; i++) {
      for (let j = 0; j < V_SEG; j++) {
        const a = getPt(base + i * stride + j);
        const b = getPt(base + (i + 1) * stride + j);
        const c = getPt(base + (i + 1) * stride + (j + 1));
        const d = getPt(base + i * stride + (j + 1));

        procesarTriangulo(a, b, d);
        procesarTriangulo(b, c, d);
      }
    }
  }

  geo.setDrawRange(0, vPtr);
  geo.attributes.position.needsUpdate = true;
  geo.attributes.normal.needsUpdate = true;
}

export async function mountCanonicalQuadricsExplorer(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Explorador Canónico (Paramétrico 60fps):</strong> Ajusta los deslizadores para ver transiciones<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>5. Explorador de Cuádricas Canónicas</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Manipulación instantánea de semiejes, signos y degeneraciones
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Familia Canónica y Atajos Didácticos</div>
      <select id="m5FamiliaSelect">
        <option value="central">Con Centro: α(x²/a²) + β(y²/b²) + γ(z²/c²) = d</option>
        <option value="paraboloide">Sin Centro: α(x²/a²) + β(y²/b²) = 2pz</option>
      </select>

      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:6px;">
        <button type="button" class="m5-preset-btn" data-p="elipsoide" style="padding:6px; font-size:11.5px; background:#272730;">Elipsoide</button>
        <button type="button" class="m5-preset-btn" data-p="hiper1" style="padding:6px; font-size:11.5px; background:#272730;">Hiperboloide 1 Hoja</button>
        <button type="button" class="m5-preset-btn" data-p="cono" style="padding:6px; font-size:11.5px; background:#272730;">Cono (d = 0)</button>
        <button type="button" class="m5-preset-btn" data-p="hiper2" style="padding:6px; font-size:11.5px; background:#272730;">Hiperboloide 2 Hojas</button>
        <button type="button" class="m5-preset-btn" data-p="parab_elip" style="padding:6px; font-size:11.5px; background:#272730;">Parab. Elíptico</button>
        <button type="button" class="m5-preset-btn" data-p="parab_hip" style="padding:6px; font-size:11.5px; background:#272730;">Parab. Hiperbólico</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Ecuación y Clasificación en Vivo</div>
      <div class="math-out" id="m5EqRender" style="margin-bottom:8px;"></div>
      <div class="clasif-banner" id="m5Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m5TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m5TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Deslizadores de Coeficientes y Semiejes</div>
      <div id="m5SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
      <label class="check-row" style="margin-top:10px;">
        <input type="checkbox" id="m5ChkTrazas" checked />
        Mostrar planos coordenados de corte (trazas x=0, y=0, z=0)
      </label>
    </div>
  `;

  const familiaSelect = panel.querySelector('#m5FamiliaSelect') as HTMLSelectElement;
  const eqRender = panel.querySelector('#m5EqRender') as HTMLElement;
  const banner = panel.querySelector('#m5Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m5TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m5TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m5SlidersBox') as HTMLElement;
  const chkTrazas = panel.querySelector('#m5ChkTrazas') as HTMLInputElement;

  const state: ExplorerState = {
    familia: 'central',
    alpha: 1,
    beta: 1,
    gamma: -1,
    a: 1.3,
    b: 1.3,
    c: 1.3,
    d: 1,
    p: 0.8,
    mostrarTrazas: true
  };

  lab.limpiarEscena(DOMAIN_MAX);

  const gridPos = new Float32Array(TOTAL_VERTS * 3);
  const outPos = new Float32Array(MAX_OUT_VERTS * 3);
  const outNorm = new Float32Array(MAX_OUT_VERTS * 3);

  // const geo = new THREE.BufferGeometry();
  // geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  // geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));

  const surfVis = crearMallaTransparenteEstable(geo, 0x38bdf8, 0.62, 1);
  lab.grupoEscena.add(surfVis.group);

  const mat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.28,
    metalness: 0.08
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  lab.grupoEscena.add(mesh);

  // Línea amarilla para casos degenerados 1D (eje coordenado)
  const ejePos = new Float32Array(6);
  const ejeGeo = new THREE.BufferGeometry();
  ejeGeo.setAttribute('position', new THREE.BufferAttribute(ejePos, 3));
  const ejeLine = new THREE.Line(
    ejeGeo,
    new THREE.LineBasicMaterial({ color: 0xeab308 })
  );
  ejeLine.renderOrder = 2;
  ejeLine.visible = false;
  lab.grupoEscena.add(ejeLine);

  // Esfera amarilla para el caso degenerado 0D (punto único en el origen)
  const puntoMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xeab308 })
  );
  puntoMesh.renderOrder = 3;
  puntoMesh.visible = false;
  lab.grupoEscena.add(puntoMesh);

  const trazasGroup = new THREE.Group();
  const planeSize = DOMAIN_MAX * 2;
  const planeGeo = new THREE.PlaneGeometry(planeSize, planeSize);

  const planoXY = new THREE.Mesh(
    planeGeo,
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false })
  );
  planoXY.rotation.x = -Math.PI / 2;

  const planoXZ = new THREE.Mesh(
    planeGeo,
    new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.04, side: THREE.DoubleSide, depthWrite: false })
  );

  const planoYZ = new THREE.Mesh(
    planeGeo,
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.04, side: THREE.DoubleSide, depthWrite: false })
  );
  planoYZ.rotation.y = Math.PI / 2;

  trazasGroup.add(planoXY, planoXZ, planoYZ);
  trazasGroup.visible = state.mostrarTrazas;
  lab.grupoEscena.add(trazasGroup);

  let lastLatex = '';
  let lastNombre = '';

  const actualizarEscena = () => {
    const info = clasificarEstado(state);

    if (info.latex !== lastLatex) {
      renderLatex(info.latex, eqRender);
      lastLatex = info.latex;
    }

    if (info.nombre !== lastNombre) {
      tipoNombre.textContent = info.nombre;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      // mat.color.set(info.color);
      surfVis.setColor(info.color);
      lastNombre = info.nombre;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Cuádrica:</strong> ${info.nombre}`;
    }
    tipoDetalle.textContent = info.detalle;

    if (info.ejeDegenerado) {
      const [p0, p1] = info.ejeDegenerado;
      ejePos[0] = p0[0];
      ejePos[1] = p0[1];
      ejePos[2] = p0[2];
      ejePos[3] = p1[0];
      ejePos[4] = p1[1];
      ejePos[5] = p1[2];
      ejeGeo.attributes.position.needsUpdate = true;
      ejeLine.visible = true;
    } else {
      ejeLine.visible = false;
    }

    puntoMesh.visible = info.puntoDegenerado;

    actualizarGeometriaParametrica(state, gridPos, outPos, outNorm, geo);
  };

  const construirSliders = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: keyof ExplorerState,
      min: number,
      max: number,
      step = 0.01
    ) => {
      const val = state[key] as number;
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const valSpan = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        let num = parseFloat(input.value);
        if (Math.abs(num) < 0.02) {
          num = 0;
          input.value = '0';
        }
        (state[key] as number) = num;
        valSpan.textContent = num.toFixed(2);
        actualizarEscena();
      };
      slidersBox.appendChild(row);
    };

    if (state.familia === 'central') {
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.01);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.01);
      addSlider('Coeficiente γ (eje Z²)', 'gamma', -1, 1, 0.01);
      addSlider('Término independiente d', 'd', -1, 1, 0.01);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.01);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.01);
      addSlider('Semieje c (Z)', 'c', 0.5, 2.6, 0.01);
    } else {
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.01);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.01);
      addSlider('Parámetro focal p (2pz)', 'p', -1.5, 1.5, 0.01);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.01);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.01);
    }
  };

  familiaSelect.onchange = () => {
    state.familia = familiaSelect.value as FamiliaCanonica;
    construirSliders();
    actualizarEscena();
  };

  chkTrazas.onchange = () => {
    state.mostrarTrazas = chkTrazas.checked;
    trazasGroup.visible = state.mostrarTrazas;
  };

  panel.querySelectorAll<HTMLButtonElement>('.m5-preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const p = btn.dataset.p;
      if (p === 'elipsoide') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: 1, a: 1.8, b: 1.3, c: 1.0, d: 1 });
      } else if (p === 'hiper1') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: 1 });
      } else if (p === 'cono') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: 0 });
      } else if (p === 'hiper2') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: -1 });
      } else if (p === 'parab_elip') {
        Object.assign(state, { familia: 'paraboloide', alpha: 1, beta: 1, a: 1.2, b: 1.2, p: 0.75 });
      } else if (p === 'parab_hip') {
        Object.assign(state, { familia: 'paraboloide', alpha: 1, beta: -1, a: 1.2, b: 1.2, p: 0.75 });
      }
      familiaSelect.value = state.familia;
      construirSliders();
      actualizarEscena();
    };
  });

  construirSliders();
  actualizarEscena();
}