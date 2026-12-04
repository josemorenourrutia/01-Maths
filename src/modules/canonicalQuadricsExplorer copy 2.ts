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

const DOMAIN_MAX = 3.2;
const U_SEG = 56;
const V_SEG = 36;
const VERTS_PER_SHEET = (U_SEG + 1) * (V_SEG + 1);
const TOTAL_VERTS = VERTS_PER_SHEET * 2;
const EPS_ZERO = 0.015;

function clasificarEstado(st: ExplorerState): {
  nombre: string;
  detalle: string;
  latex: string;
  color: string;
} {
  const fmt = (n: number) => (Math.abs(n) < 1e-4 ? '0' : n.toFixed(2));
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

    const activos = [st.alpha, st.beta, st.gamma].filter((v) => Math.abs(v) >= EPS_ZERO);
    const pos = activos.filter((v) => v > 0).length;
    const neg = activos.filter((v) => v < 0).length;
    const dZero = Math.abs(st.d) < EPS_ZERO;

    if (activos.length === 3) {
      if (dZero) {
        return pos === 3 || neg === 3
          ? { nombre: 'Cono Imaginario (Punto)', detalle: 'Única solución real: el origen (0,0,0).', latex, color: '#eab308' }
          : { nombre: 'Cono Cuádrico Real', detalle: 'Transición crítica d = 0 entre 1 y 2 hojas.', latex, color: '#38bdf8' };
      }
      if (pos === 3) {
        return st.d > 0
          ? { nombre: 'Elipsoide Real', detalle: `Superficie cerrada con semiejes (${fmt(st.a * Math.sqrt(st.d))}, ${fmt(st.b * Math.sqrt(st.d))}, ${fmt(st.c * Math.sqrt(st.d))}).`, latex, color: '#10b981' }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Suma de cuadrados igual a número negativo (vacío).', latex, color: '#f43f5e' };
      }
      if (neg === 3) {
        return st.d < 0
          ? { nombre: 'Elipsoide Real', detalle: 'Todos los términos negativos con d < 0.', latex, color: '#10b981' }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Conjunto vacío en R³.', latex, color: '#f43f5e' };
      }
      const signosEfectivos = [st.alpha / st.d, st.beta / st.d, st.gamma / st.d];
      const posEf = signosEfectivos.filter((v) => v > 0).length;
      return posEf === 2
        ? { nombre: 'Hiperboloide de Una Hoja', detalle: 'Superficie conexa reglada (2 signos +, 1 signo -).', latex, color: '#38bdf8' }
        : { nombre: 'Hiperboloide de Dos Hojas', detalle: 'Dos componentes desconectadas (1 signo +, 2 signos -).', latex, color: '#a855f7' };
    }

    if (activos.length === 2) {
      if (dZero) {
        return pos === 2 || neg === 2
          ? { nombre: 'Recta (Eje degenerado)', detalle: 'Dos planos imaginarios que se cortan en un eje.', latex, color: '#eab308' }
          : { nombre: 'Dos Planos Secantes', detalle: 'Superficie degenerada en dos planos que se cruzan.', latex, color: '#eab308' };
      }
      if (pos === 2) {
        return st.d > 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981' }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
      }
      if (neg === 2) {
        return st.d < 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981' }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
      }
      return { nombre: 'Cilindro Hiperbólico', detalle: 'Dos hojas cilíndricas abiertas.', latex, color: '#a855f7' };
    }

    if (activos.length === 1) {
      if (dZero) {
        return { nombre: 'Plano Doble (Coincidente)', detalle: 'Un plano coordenado con multiplicidad 2.', latex, color: '#eab308' };
      }
      const prod = activos[0] * st.d;
      return prod > 0
        ? { nombre: 'Dos Planos Paralelos', detalle: 'Par de planos simétricos respecto al origen.', latex, color: '#38bdf8' }
        : { nombre: 'Planos Paralelos Imaginarios', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
    }

    return { nombre: 'Todo R³ o Vacío', detalle: 'Todos los coeficientes cuadráticos son cero.', latex, color: '#a1a1aa' };
  }

  const t1 = term(st.alpha, 'x', st.a, true);
  const t2 = term(st.beta, 'y', st.b, t1 === '');
  const lhs = `${t1}${t2}` || '0';
  const rhs = Math.abs(st.p) < EPS_ZERO ? '0' : `${fmt(2 * st.p)}\\,z`;
  const latex = `${lhs} = ${rhs}`;

  const activos = [st.alpha, st.beta].filter((v) => Math.abs(v) >= EPS_ZERO);
  const pos = activos.filter((v) => v > 0).length;
  const neg = activos.filter((v) => v < 0).length;

  if (Math.abs(st.p) < EPS_ZERO) {
    if (activos.length === 2 && pos === 1 && neg === 1) {
      return { nombre: 'Dos Planos Verticales Secantes', detalle: 'Con p = 0 el paraboloide hiperbólico degenera en 2 planos.', latex, color: '#eab308' };
    }
    return { nombre: 'Eje / Plano Degenerado', detalle: 'Término lineal z nulo (p = 0).', latex, color: '#eab308' };
  }

  if (activos.length === 2) {
    return pos === 2 || neg === 2
      ? { nombre: 'Paraboloide Elíptico', detalle: 'Taza o cúpula según el signo de α·p.', latex, color: '#10b981' }
      : { nombre: 'Paraboloide Hiperbólico', detalle: 'Silla de montar con curvaturas opuestas en X e Y.', latex, color: '#a855f7' };
  }

  if (activos.length === 1) {
    return { nombre: 'Cilindro Parabólico', detalle: 'Transición α o β = 0 entre paraboloide elíptico e hiperbólico.', latex, color: '#38bdf8' };
  }

  return { nombre: 'Plano Horizontal z = 0', detalle: 'Ambos coeficientes cuadráticos son cero.', latex, color: '#eab308' };
}

/**
 * Rellena el Float32Array de vértices (en coordenadas Three.js: X=x, Y=z, Z=-y)
 * evaluando analíticamente la superficie paramétrica sin allocations.
 */

function actualizarGeometriaParametrica(
  st: ExplorerState,
  posArr: Float32Array,
  geo: THREE.BufferGeometry
): void {
  const L = DOMAIN_MAX;
  const stride = V_SEG + 1;

  const escribirHoja = (
    sheetIdx: number,
    evalUV: (u: number, v: number) => [number, number, number]
  ) => {
    const base = sheetIdx * VERTS_PER_SHEET;
    for (let i = 0; i <= U_SEG; i++) {
      const u = i / U_SEG;
      for (let j = 0; j <= V_SEG; j++) {
        const v = j / V_SEG;
        const [x, y, z] = evalUV(u, v);
        const idx = (base + i * stride + j) * 3;
        posArr[idx] = x;
        posArr[idx + 1] = z;
        posArr[idx + 2] = -y;
      }
    }
  };

  const ocultarHoja = (sheetIdx: number) => {
    const base = sheetIdx * VERTS_PER_SHEET * 3;
    posArr.fill(0, base, base + VERTS_PER_SHEET * 3);
  };

  if (st.familia === 'paraboloide') {
    ocultarHoja(1);
    const pEff = Math.abs(st.p) < EPS_ZERO ? 0 : st.p;

    if (pEff === 0) {
      if (st.alpha * st.beta < -1e-4) {
        const k = Math.sqrt(Math.abs(st.alpha / st.beta)) * (st.b / st.a);
        const xMax = Math.min(L, L / Math.max(k, 1e-4));
        escribirHoja(0, (u, v) => {
          const x = (2 * u - 1) * xMax;
          const z = (2 * v - 1) * L;
          return [x, k * x, z];
        });
        escribirHoja(1, (u, v) => {
          const x = (2 * u - 1) * xMax;
          const z = (2 * v - 1) * L;
          return [x, -k * x, z];
        });
      } else {
        ocultarHoja(0);
      }
    } else if (
      Math.abs(st.alpha) >= EPS_ZERO &&
      Math.abs(st.beta) >= EPS_ZERO &&
      st.alpha * st.beta > 0
    ) {
      // Paraboloide elíptico en polares: borde exactamente plano a altura |z| = L
      const rx = st.a * Math.sqrt((2 * Math.abs(pEff) * L) / Math.abs(st.alpha));
      const ry = st.b * Math.sqrt((2 * Math.abs(pEff) * L) / Math.abs(st.beta));
      escribirHoja(0, (u, v) => {
        const theta = u * Math.PI * 2;
        const r = v;
        const x = Math.min(L, rx) * r * Math.cos(theta);
        const y = Math.min(L, ry) * r * Math.sin(theta);
        const z =
          ((st.alpha * x * x) / (st.a * st.a) + (st.beta * y * y) / (st.b * st.b)) /
          (2 * pEff);
        return [x, y, z];
      });
    } else if (Math.abs(st.alpha) < EPS_ZERO && Math.abs(st.beta) >= EPS_ZERO) {
      // Cilindro parabólico a lo largo de X
      const yMax = Math.min(L, st.b * Math.sqrt((2 * Math.abs(pEff) * L) / Math.abs(st.beta)));
      escribirHoja(0, (u, v) => {
        const x = (2 * u - 1) * L;
        const y = (2 * v - 1) * yMax;
        const z = (st.beta * y * y) / (2 * pEff * st.b * st.b);
        return [x, y, z];
      });
    } else if (Math.abs(st.beta) < EPS_ZERO && Math.abs(st.alpha) >= EPS_ZERO) {
      // Cilindro parabólico a lo largo de Y
      const xMax = Math.min(L, st.a * Math.sqrt((2 * Math.abs(pEff) * L) / Math.abs(st.alpha)));
      escribirHoja(0, (u, v) => {
        const x = (2 * u - 1) * xMax;
        const y = (2 * v - 1) * L;
        const z = (st.alpha * x * x) / (2 * pEff * st.a * st.a);
        return [x, y, z];
      });
    } else {
      // Paraboloide hiperbólico: acotar x e y para que |z| no exceda L en las esquinas
      const scale = Math.min(
        1,
        Math.sqrt(
          (2 * Math.abs(pEff) * L) /
          (Math.abs(st.alpha) * (L * L) / (st.a * st.a) +
            Math.abs(st.beta) * (L * L) / (st.b * st.b) +
            1e-6)
        ) * 1.15
      );
      const lim = L * scale;
      escribirHoja(0, (u, v) => {
        const x = (2 * u - 1) * lim;
        const y = (2 * v - 1) * lim;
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

    const perm = (eje: number, v0: number, v1: number, v2: number): [number, number, number] => {
      if (eje === 0) return [v2, v0, v1];
      if (eje === 1) return [v0, v2, v1];
      return [v0, v1, v2];
    };

    if (activos.length === 3) {
      const pos = activos.filter((i) => coefs[i] > 0);
      const neg = activos.filter((i) => coefs[i] < 0);

      if ((pos.length === 3 && st.d >= EPS_ZERO) || (neg.length === 3 && st.d <= -EPS_ZERO)) {
        ocultarHoja(1);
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
          ocultarHoja(1);
          const hMax = L / rU;
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * hMax;
            const rad = Math.abs(t);
            return perm(
              ejeUnico,
              r0 * rad * Math.cos(theta),
              r1 * rad * Math.sin(theta),
              rU * t
            );
          });
        } else if (k > 0) {
          ocultarHoja(1);
          const sk = Math.sqrt(k);
          const tMax = Math.asinh(L / (rU * sk));
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * tMax;
            const ch = sk * Math.cosh(t);
            const sh = sk * Math.sinh(t);
            return perm(
              ejeUnico,
              r0 * ch * Math.cos(theta),
              r1 * ch * Math.sin(theta),
              rU * sh
            );
          });
        } else {
          const sk = Math.sqrt(Math.abs(k));
          const maxRatio = L / (rU * sk);
          if (maxRatio <= 1) {
            ocultarHoja(0);
            ocultarHoja(1);
          } else {
            const tMax = Math.acosh(maxRatio);
            for (const sgn of [-1, 1]) {
              const sheet = sgn === 1 ? 0 : 1;
              escribirHoja(sheet, (u, v) => {
                const theta = u * Math.PI * 2;
                const t = v * tMax;
                const sh = sk * Math.sinh(t);
                const ch = sgn * sk * Math.cosh(t);
                return perm(
                  ejeUnico,
                  r0 * sh * Math.cos(theta),
                  r1 * sh * Math.sin(theta),
                  rU * ch
                );
              });
            }
          }
        }
      } else {
        ocultarHoja(0);
        ocultarHoja(1);
      }
    } else if (activos.length === 2) {
      const ejeLibre = [0, 1, 2].find((i) => !activos.includes(i))!;
      const [e0, e1] = activos;
      const c0 = coefs[e0];
      const c1 = coefs[e1];

      if (c0 * c1 > 0 && st.d * c0 >= EPS_ZERO) {
        ocultarHoja(1);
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
        const xNMax = rN * Math.sqrt(Math.max(0, (L / rP) * (L / rP) - absD));

        for (const sgn of [-1, 1]) {
          const sheet = sgn === 1 ? 0 : 1;
          escribirHoja(sheet, (u, v) => {
            const xN = (2 * u - 1) * Math.min(L, xNMax);
            const h = (2 * v - 1) * L;
            const xP = sgn * rP * Math.sqrt(absD + (xN / rN) * (xN / rN));
            const out: [number, number, number] = [0, 0, 0];
            out[ejePos] = xP;
            out[ejeNeg] = xN;
            out[ejeLibre] = h;
            return out;
          });
        }
      } else {
        ocultarHoja(0);
        ocultarHoja(1);
      }
    } else if (activos.length === 1) {
      const e0 = activos[0];
      const [o0, o1] = [0, 1, 2].filter((i) => i !== e0);
      const ratio = dZero ? 0 : st.d / coefs[e0];
      if (ratio >= 0) {
        const val = semis[e0] * Math.sqrt(ratio);
        escribirHoja(0, (u, v) => {
          const out: [number, number, number] = [0, 0, 0];
          out[e0] = val;
          out[o0] = (2 * u - 1) * L;
          out[o1] = (2 * v - 1) * L;
          return out;
        });
        if (val > 1e-3) {
          escribirHoja(1, (u, v) => {
            const out: [number, number, number] = [0, 0, 0];
            out[e0] = -val;
            out[o0] = (2 * u - 1) * L;
            out[o1] = (2 * v - 1) * L;
            return out;
          });
        } else {
          ocultarHoja(1);
        }
      } else {
        ocultarHoja(0);
        ocultarHoja(1);
      }
    } else {
      ocultarHoja(0);
      ocultarHoja(1);
    }
  }

  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
}

// function actualizarGeometriaParametrica1(
//   st: ExplorerState,
//   posArr: Float32Array,
//   geo: THREE.BufferGeometry
// ): void {
//   const L = DOMAIN_MAX;
//   const stride = V_SEG + 1;

//   const escribirHoja = (
//     sheetIdx: number,
//     evalUV: (u: number, v: number) => [number, number, number]
//   ) => {
//     const base = sheetIdx * VERTS_PER_SHEET;
//     for (let i = 0; i <= U_SEG; i++) {
//       const u = i / U_SEG;
//       for (let j = 0; j <= V_SEG; j++) {
//         const v = j / V_SEG;
//         const [x, y, z] = evalUV(u, v);
//         const idx = (base + i * stride + j) * 3;
//         posArr[idx] = x;
//         posArr[idx + 1] = z;
//         posArr[idx + 2] = -y;
//       }
//     }
//   };

//   const ocultarHoja = (sheetIdx: number) => {
//     const base = sheetIdx * VERTS_PER_SHEET * 3;
//     posArr.fill(0, base, base + VERTS_PER_SHEET * 3);
//   };

//   if (st.familia === 'paraboloide') {
//     ocultarHoja(1);
//     const pEff = Math.abs(st.p) < EPS_ZERO ? 0 : st.p;

//     if (pEff === 0) {
//       if (st.alpha * st.beta < -1e-4) {
//         const k = Math.sqrt(Math.abs(st.alpha / st.beta)) * (st.b / st.a);
//         escribirHoja(0, (u, v) => {
//           const x = (2 * u - 1) * L;
//           const z = (2 * v - 1) * L;
//           return [x, Math.max(-L, Math.min(L, k * x)), z];
//         });
//         escribirHoja(1, (u, v) => {
//           const x = (2 * u - 1) * L;
//           const z = (2 * v - 1) * L;
//           return [x, Math.max(-L, Math.min(L, -k * x)), z];
//         });
//       } else {
//         ocultarHoja(0);
//       }
//     } else {
//       escribirHoja(0, (u, v) => {
//         const x = (2 * u - 1) * L;
//         const y = (2 * v - 1) * L;
//         const zRaw =
//           ((st.alpha * x * x) / (st.a * st.a) + (st.beta * y * y) / (st.b * st.b)) /
//           (2 * pEff);
//         const z = Math.max(-L, Math.min(L, zRaw));
//         return [x, y, z];
//       });
//     }
//   } else {
//     const coefs = [st.alpha, st.beta, st.gamma];
//     const semis = [st.a, st.b, st.c];
//     const activos = [0, 1, 2].filter((i) => Math.abs(coefs[i]) >= EPS_ZERO);
//     const dZero = Math.abs(st.d) < EPS_ZERO;

//     const perm = (eje: number, v0: number, v1: number, v2: number): [number, number, number] => {
//       if (eje === 0) return [v2, v0, v1];
//       if (eje === 1) return [v0, v2, v1];
//       return [v0, v1, v2];
//     };

//     if (activos.length === 3) {
//       const pos = activos.filter((i) => coefs[i] > 0);
//       const neg = activos.filter((i) => coefs[i] < 0);

//       if ((pos.length === 3 && st.d >= EPS_ZERO) || (neg.length === 3 && st.d <= -EPS_ZERO)) {
//         ocultarHoja(1);
//         const rx = st.a * Math.sqrt(Math.abs(st.d / st.alpha));
//         const ry = st.b * Math.sqrt(Math.abs(st.d / st.beta));
//         const rz = st.c * Math.sqrt(Math.abs(st.d / st.gamma));
//         escribirHoja(0, (u, v) => {
//           const theta = u * Math.PI * 2;
//           const phi = v * Math.PI;
//           const sp = Math.sin(phi);
//           return [
//             Math.max(-L, Math.min(L, rx * sp * Math.cos(theta))),
//             Math.max(-L, Math.min(L, ry * sp * Math.sin(theta))),
//             Math.max(-L, Math.min(L, rz * Math.cos(phi)))
//           ];
//         });
//       } else if (pos.length > 0 && neg.length > 0) {
//         const ejeUnico = pos.length === 1 ? pos[0] : neg[0];
//         const otros = [0, 1, 2].filter((i) => i !== ejeUnico);
//         const e0 = otros[0];
//         const e1 = otros[1];

//         const cU = coefs[ejeUnico];
//         const c0 = coefs[e0];
//         const c1 = coefs[e1];
//         const rU = semis[ejeUnico] / Math.sqrt(Math.abs(cU));
//         const r0 = semis[e0] / Math.sqrt(Math.abs(c0));
//         const r1 = semis[e1] / Math.sqrt(Math.abs(c1));

//         const k = st.d / c0;

//         if (dZero) {
//           ocultarHoja(1);
//           const hMax = L / rU;
//           escribirHoja(0, (u, v) => {
//             const theta = u * Math.PI * 2;
//             const t = (2 * v - 1) * hMax;
//             const rad = Math.abs(t);
//             return perm(
//               ejeUnico,
//               Math.max(-L, Math.min(L, r0 * rad * Math.cos(theta))),
//               Math.max(-L, Math.min(L, r1 * rad * Math.sin(theta))),
//               Math.max(-L, Math.min(L, rU * t))
//             );
//           });
//         } else if (k > 0) {
//           ocultarHoja(1);
//           const sk = Math.sqrt(k);
//           const tMax = Math.asinh(L / (rU * sk));
//           escribirHoja(0, (u, v) => {
//             const theta = u * Math.PI * 2;
//             const t = (2 * v - 1) * tMax;
//             const ch = sk * Math.cosh(t);
//             const sh = sk * Math.sinh(t);
//             return perm(
//               ejeUnico,
//               Math.max(-L, Math.min(L, r0 * ch * Math.cos(theta))),
//               Math.max(-L, Math.min(L, r1 * ch * Math.sin(theta))),
//               Math.max(-L, Math.min(L, rU * sh))
//             );
//           });
//         } else {
//           const sk = Math.sqrt(Math.abs(k));
//           const maxRatio = L / (rU * sk);
//           if (maxRatio <= 1) {
//             ocultarHoja(0);
//             ocultarHoja(1);
//           } else {
//             const tMax = Math.acosh(maxRatio);
//             for (const sgn of [-1, 1]) {
//               const sheet = sgn === 1 ? 0 : 1;
//               escribirHoja(sheet, (u, v) => {
//                 const theta = u * Math.PI * 2;
//                 const t = v * tMax;
//                 const sh = sk * Math.sinh(t);
//                 const ch = sgn * sk * Math.cosh(t);
//                 return perm(
//                   ejeUnico,
//                   Math.max(-L, Math.min(L, r0 * sh * Math.cos(theta))),
//                   Math.max(-L, Math.min(L, r1 * sh * Math.sin(theta))),
//                   Math.max(-L, Math.min(L, rU * ch))
//                 );
//               });
//             }
//           }
//         }
//       } else {
//         ocultarHoja(0);
//         ocultarHoja(1);
//       }
//     } else if (activos.length === 2) {
//       const ejeLibre = [0, 1, 2].find((i) => !activos.includes(i))!;
//       const [e0, e1] = activos;
//       const c0 = coefs[e0];
//       const c1 = coefs[e1];

//       if (c0 * c1 > 0 && st.d * c0 >= EPS_ZERO) {
//         ocultarHoja(1);
//         const r0 = semis[e0] * Math.sqrt(st.d / c0);
//         const r1 = semis[e1] * Math.sqrt(st.d / c1);
//         escribirHoja(0, (u, v) => {
//           const theta = u * Math.PI * 2;
//           const h = (2 * v - 1) * L;
//           return perm(
//             ejeLibre,
//             Math.max(-L, Math.min(L, r0 * Math.cos(theta))),
//             Math.max(-L, Math.min(L, r1 * Math.sin(theta))),
//             h
//           );
//         });
//       } else if (c0 * c1 < 0) {
//         const ejePos = st.d >= 0 ? (c0 > 0 ? e0 : e1) : c0 < 0 ? e0 : e1;
//         const ejeNeg = ejePos === e0 ? e1 : e0;
//         const rP = semis[ejePos] / Math.sqrt(Math.abs(coefs[ejePos]));
//         const rN = semis[ejeNeg] / Math.sqrt(Math.abs(coefs[ejeNeg]));
//         const absD = dZero ? 0 : Math.abs(st.d);

//         for (const sgn of [-1, 1]) {
//           const sheet = sgn === 1 ? 0 : 1;
//           escribirHoja(sheet, (u, v) => {
//             const xN = (2 * u - 1) * L;
//             const h = (2 * v - 1) * L;
//             const xP = sgn * rP * Math.sqrt(absD + (xN / rN) * (xN / rN));
//             const out: [number, number, number] = [0, 0, 0];
//             out[ejePos] = Math.max(-L, Math.min(L, xP));
//             out[ejeNeg] = xN;
//             out[ejeLibre] = h;
//             return out;
//           });
//         }
//       } else {
//         ocultarHoja(0);
//         ocultarHoja(1);
//       }
//     } else if (activos.length === 1) {
//       const e0 = activos[0];
//       const [o0, o1] = [0, 1, 2].filter((i) => i !== e0);
//       const ratio = dZero ? 0 : st.d / coefs[e0];
//       if (ratio >= 0) {
//         const val = semis[e0] * Math.sqrt(ratio);
//         escribirHoja(0, (u, v) => {
//           const out: [number, number, number] = [0, 0, 0];
//           out[e0] = Math.max(-L, Math.min(L, val));
//           out[o0] = (2 * u - 1) * L;
//           out[o1] = (2 * v - 1) * L;
//           return out;
//         });
//         if (val > 1e-3) {
//           escribirHoja(1, (u, v) => {
//             const out: [number, number, number] = [0, 0, 0];
//             out[e0] = Math.max(-L, Math.min(L, -val));
//             out[o0] = (2 * u - 1) * L;
//             out[o1] = (2 * v - 1) * L;
//             return out;
//           });
//         } else {
//           ocultarHoja(1);
//         }
//       } else {
//         ocultarHoja(0);
//         ocultarHoja(1);
//       }
//     } else {
//       ocultarHoja(0);
//       ocultarHoja(1);
//     }
//   }

//   geo.attributes.position.needsUpdate = true;
//   geo.computeVertexNormals();
// }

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

  const posArr = new Float32Array(TOTAL_VERTS * 3);
  const indices: number[] = [];
  const stride = V_SEG + 1;

  for (let sheet = 0; sheet < 2; sheet++) {
    const base = sheet * VERTS_PER_SHEET;
    for (let i = 0; i < U_SEG; i++) {
      for (let j = 0; j < V_SEG; j++) {
        const a = base + i * stride + j;
        const b = base + (i + 1) * stride + j;
        const c = base + (i + 1) * stride + (j + 1);
        const d = base + i * stride + (j + 1);
        indices.push(a, b, d, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: true,
    roughness: 0.28,
    metalness: 0.08,
    clippingPlanes: [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), DOMAIN_MAX),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), DOMAIN_MAX),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), DOMAIN_MAX),
      new THREE.Plane(new THREE.Vector3(0, -1, 0), DOMAIN_MAX),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), DOMAIN_MAX),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), DOMAIN_MAX)
    ]
  });

  const mesh = new THREE.Mesh(geo, mat);
  lab.grupoEscena.add(mesh);

  const trazasGroup = new THREE.Group();
  const planeSize = DOMAIN_MAX * 1.9;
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
      mat.color.set(info.color);
      lastNombre = info.nombre;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Cuádrica:</strong> ${info.nombre}`;
    }
    tipoDetalle.textContent = info.detalle;

    actualizarGeometriaParametrica(state, posArr, geo);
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
        const num = parseFloat(input.value);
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