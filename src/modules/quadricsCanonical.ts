import * as THREE from 'three/webgpu';
import { latexANerdamer, renderLatex, nerdamer } from '../core/symbolic';
import { mathToThree } from '../core/marchingTetrahedra';
import type { LabSceneContext } from '../core/webgpuScene';
import type { MathPoint3D, ScalarField3D, VectorField3D } from '../core/types';

interface MathfieldElement extends HTMLElement {
  getValue(format?: string): string;
  setValue(value: string): void;
}

export interface QuadricAnalysisResult {
  fnF: ScalarField3D;
  P: number[][];
  centro: [number, number, number];
  lambdas: [number, number, number];
  rgQ: number;
  rgM: number;
  delta: number;
  nombre: string;
  canonLatex: string;
}

export const QUADRIC_PRESETS: Record<
  string,
  { label: string; f: string; domain: number }
> = {
  paraboloide_rotado: {
    label: 'Preset 1: Paraboloide Hiperbólico Rotado (2xy + 2z - 4 = 0)',
    f: '2x y + 2z - 4',
    domain: 3.5
  },
  elipsoide_rotado: {
    label: 'Preset 2: Elipsoide Rotado y Desplazado',
    f: '5x^2 + 5y^2 + 8z^2 - 2x y - 4x z - 4y z - 12x + 12y - 12',
    domain: 4.2
  },
  hiperboloide_1: {
    label: 'Preset 3: Hiperboloide de 1 Hoja Oblicuo',
    f: 'x^2 + y^2 - z^2 + 2x y - 4x - 4y + 2z - 2',
    domain: 4.0
  },
  hiperboloide_2: {
    label: 'Preset 4: Hiperboloide de 2 Hojas',
    f: '2x^2 - y^2 - z^2 + 2y z - 4x + 4',
    domain: 4.0
  },
  cono_rotado: {
    label: 'Preset 5: Cono Cuádrico Inclinado',
    f: 'x^2 + y^2 - z^2 + 2x z - 2y z',
    domain: 3.2
  },
  cilindro_eliptico: {
    label: 'Preset 6: Cilindro Elíptico Girado 45°',
    f: '5x^2 + 5y^2 - 6x y - 8x + 8y - 4',
    domain: 3.8
  }
};

const TETRAHEDRA: readonly [number, number, number, number][] = [
  [0, 5, 1, 6],
  [0, 1, 2, 6],
  [0, 2, 3, 6],
  [0, 3, 7, 6],
  [0, 7, 4, 6],
  [0, 4, 5, 6]
];

const gradNum = (fn: ScalarField3D): VectorField3D => (x, y, z) => {
  const h = 1e-3;
  return [
    (fn(x + h, y, z) - fn(x - h, y, z)) / (2 * h),
    (fn(x, y + h, z) - fn(x, y - h, z)) / (2 * h),
    (fn(x, y, z + h) - fn(x, y, z - h)) / (2 * h)
  ];
};

/**
 * Diagonalización ortogonal de matriz simétrica 3x3 mediante rotaciones de Jacobi
 * garantizando base propia dextrógira det(P) = +1.
 */
function diagonalizarSimetrica3x3(Q: number[][]): {
  lambdas: [number, number, number];
  P: number[][];
} {
  const A = Q.map((r) => [...r]);
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];

  for (let iter = 0; iter < 50; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(A[0][1]);
    if (Math.abs(A[0][2]) > maxVal) {
      p = 0;
      q = 2;
      maxVal = Math.abs(A[0][2]);
    }
    if (Math.abs(A[1][2]) > maxVal) {
      p = 1;
      q = 2;
      maxVal = Math.abs(A[1][2]);
    }
    if (maxVal < 1e-12) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = A[q][p] = 0;

    for (let r = 0; r < 3; r++) {
      if (r !== p && r !== q) {
        const arp = A[r][p];
        const arq = A[r][q];
        A[r][p] = A[p][r] = c * arp - s * arq;
        A[r][q] = A[q][r] = s * arp + c * arq;
      }
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const pares = [0, 1, 2].map((i) => ({
    val: Math.abs(A[i][i]) < 1e-9 ? 0 : A[i][i],
    vec: [V[0][i], V[1][i], V[2][i]]
  }));
  pares.sort((a, b) => Math.abs(b.val) - Math.abs(a.val));

  const lambdas: [number, number, number] = [pares[0].val, pares[1].val, pares[2].val];
  const P = [
    [pares[0].vec[0], pares[1].vec[0], pares[2].vec[0]],
    [pares[0].vec[1], pares[1].vec[1], pares[2].vec[1]],
    [pares[0].vec[2], pares[1].vec[2], pares[2].vec[2]]
  ];

  const detP =
    P[0][0] * (P[1][1] * P[2][2] - P[1][2] * P[2][1]) -
    P[0][1] * (P[1][0] * P[2][2] - P[1][2] * P[2][0]) +
    P[0][2] * (P[1][0] * P[2][1] - P[1][1] * P[2][0]);

  if (detP < 0) {
    P[0][2] = -P[0][2];
    P[1][2] = -P[1][2];
    P[2][2] = -P[2][2];
  }

  return { lambdas, P };
}

function rangoMatriz(M: number[][], tol = 1e-7): number {
  const m = M.length;
  const n = M[0].length;
  const A = M.map((r) => [...r]);
  let r = 0;

  for (let col = 0; col < n && r < m; col++) {
    let piv = r;
    for (let i = r + 1; i < m; i++) {
      if (Math.abs(A[i][col]) > Math.abs(A[piv][col])) piv = i;
    }
    if (Math.abs(A[piv][col]) < tol) continue;
    [A[r], A[piv]] = [A[piv], A[r]];
    const div = A[r][col];
    for (let j = col; j < n; j++) A[r][j] /= div;
    for (let i = 0; i < m; i++) {
      if (i !== r && Math.abs(A[i][col]) > tol) {
        const fac = A[i][col];
        for (let j = col; j < n; j++) A[i][j] -= fac * A[r][j];
      }
    }
    r++;
  }
  return r;
}

function det4x4(M: number[][]): number {
  const A = M.map((r) => [...r]);
  let det = 1;
  for (let k = 0; k < 4; k++) {
    let piv = k;
    for (let i = k + 1; i < 4; i++) {
      if (Math.abs(A[i][k]) > Math.abs(A[piv][k])) piv = i;
    }
    if (piv !== k) {
      [A[k], A[piv]] = [A[piv], A[k]];
      det = -det;
    }
    if (Math.abs(A[k][k]) < 1e-10) return 0;
    det *= A[k][k];
    for (let i = k + 1; i < 4; i++) {
      const fac = A[i][k] / A[k][k];
      for (let j = k + 1; j < 4; j++) A[i][j] -= fac * A[k][j];
    }
  }
  return det;
}

/**
 * Extrae la isosuperficie proyectando los vértices interpolados sobre F=0
 * con salvaguarda cerca de vértices singulares (conos).
 */
function extraerCuadricaSuave(
  evalFn: ScalarField3D,
  gradFn: VectorField3D,
  domainMax: number,
  res = 42
): THREE.BufferGeometry {
  const n = res + 1;
  const step = (2 * domainMax) / res;
  const vals = new Float32Array(n * n * n);

  let ptr = 0;
  for (let i = 0; i < n; i++) {
    const x = -domainMax + i * step;
    for (let j = 0; j < n; j++) {
      const y = -domainMax + j * step;
      for (let k = 0; k < n; k++) {
        const z = -domainMax + k * step;
        const v = evalFn(x, y, z);
        vals[ptr++] = Number.isFinite(v) ? v : 1e3;
      }
    }
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const idx3 = (i: number, j: number, k: number) => (i * n + j) * n + k;

  const interpVert = (p1: MathPoint3D, p2: MathPoint3D, v1: number, v2: number): MathPoint3D => {
    const denom = v1 - v2;
    const t = Math.abs(denom) > 1e-12 ? v1 / denom : 0.5;
    return [
      p1[0] + t * (p2[0] - p1[0]),
      p1[1] + t * (p2[1] - p1[1]),
      p1[2] + t * (p2[2] - p1[2])
    ];
  };

  const proyectarVertice = (p: MathPoint3D): MathPoint3D => {
    let [x, y, z] = p;
    for (let it = 0; it < 2; it++) {
      const val = evalFn(x, y, z);
      if (Math.abs(val) < 1e-7) break;
      const g = gradFn(x, y, z);
      const g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (g2 < 1e-5) break;
      const s = Math.max(-0.15, Math.min(0.15, val / g2));
      x -= s * g[0];
      y -= s * g[1];
      z -= s * g[2];
    }
    return [x, y, z];
  };

  const pushTri = (rawA: MathPoint3D, rawB: MathPoint3D, rawC: MathPoint3D) => {
    const a = proyectarVertice(rawA);
    const b = proyectarVertice(rawB);
    const c = proyectarVertice(rawC);

    const vA = [a[0], a[2], -a[1]];
    const vB = [b[0], b[2], -b[1]];
    const vC = [c[0], c[2], -c[1]];

    const cx = (a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3;
    const cz = (a[2] + b[2] + c[2]) / 3;
    const g = gradFn(cx, cy, cz);
    const gx = g[0];
    const gy = g[2];
    const gz = -g[1];

    const e1x = vB[0] - vA[0];
    const e1y = vB[1] - vA[1];
    const e1z = vB[2] - vA[2];
    const e2x = vC[0] - vA[0];
    const e2y = vC[1] - vA[1];
    const e2z = vC[2] - vA[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    const orden: [MathPoint3D, number[]][] =
      nx * gx + ny * gy + nz * gz >= 0
        ? [
          [a, vA],
          [b, vB],
          [c, vC]
        ]
        : [
          [a, vA],
          [c, vC],
          [b, vB]
        ];

    for (const [pMath, vThree] of orden) {
      positions.push(vThree[0], vThree[1], vThree[2]);
      const gp = gradFn(pMath[0], pMath[1], pMath[2]);
      const len = Math.hypot(gp[0], gp[1], gp[2]);
      if (len > 1e-3) {
        normals.push(gp[0] / len, gp[2] / len, -gp[1] / len);
      } else {
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const sgn = nx * gx + ny * gy + nz * gz >= 0 ? 1 : -1;
        normals.push((sgn * nx) / nLen, (sgn * ny) / nLen, (sgn * nz) / nLen);
      }
    }
  };

  for (let i = 0; i < res; i++) {
    const x0 = -domainMax + i * step;
    const x1 = x0 + step;
    for (let j = 0; j < res; j++) {
      const y0 = -domainMax + j * step;
      const y1 = y0 + step;
      for (let k = 0; k < res; k++) {
        const z0 = -domainMax + k * step;
        const z1 = z0 + step;

        const cubeP: MathPoint3D[] = [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y1, z0],
          [x0, y1, z0],
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z1]
        ];
        const cubeV = [
          vals[idx3(i, j, k)],
          vals[idx3(i + 1, j, k)],
          vals[idx3(i + 1, j + 1, k)],
          vals[idx3(i, j + 1, k)],
          vals[idx3(i, j, k + 1)],
          vals[idx3(i + 1, j, k + 1)],
          vals[idx3(i + 1, j + 1, k + 1)],
          vals[idx3(i, j + 1, k + 1)]
        ];

        for (const tet of TETRAHEDRA) {
          const inside: number[] = [];
          const outside: number[] = [];
          for (let m = 0; m < 4; m++) {
            if (cubeV[tet[m]] < 0) inside.push(tet[m]);
            else outside.push(tet[m]);
          }

          if (inside.length === 1) {
            const i0 = inside[0];
            pushTri(
              interpVert(cubeP[i0], cubeP[outside[0]], cubeV[i0], cubeV[outside[0]]),
              interpVert(cubeP[i0], cubeP[outside[1]], cubeV[i0], cubeV[outside[1]]),
              interpVert(cubeP[i0], cubeP[outside[2]], cubeV[i0], cubeV[outside[2]])
            );
          } else if (inside.length === 3) {
            const o0 = outside[0];
            pushTri(
              interpVert(cubeP[o0], cubeP[inside[0]], cubeV[o0], cubeV[inside[0]]),
              interpVert(cubeP[o0], cubeP[inside[2]], cubeV[o0], cubeV[inside[2]]),
              interpVert(cubeP[o0], cubeP[inside[1]], cubeV[o0], cubeV[inside[1]])
            );
          } else if (inside.length === 2) {
            const i0 = inside[0];
            const i1 = inside[1];
            const o0 = outside[0];
            const o1 = outside[1];
            const p0 = interpVert(cubeP[i0], cubeP[o0], cubeV[i0], cubeV[o0]);
            const p1 = interpVert(cubeP[i0], cubeP[o1], cubeV[i0], cubeV[o1]);
            const p2 = interpVert(cubeP[i1], cubeP[o0], cubeV[i1], cubeV[o0]);
            const p3 = interpVert(cubeP[i1], cubeP[o1], cubeV[i1], cubeV[o1]);
            pushTri(p0, p1, p2);
            pushTri(p1, p3, p2);
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

export function analizarCuadrica(fLatex: string): QuadricAnalysisResult {
  const fStr = latexANerdamer(fLatex);
  const vars = ['x', 'y', 'z'];
  const fnF = nerdamer(fStr).buildFunction(vars) as ScalarField3D;

  const Fx = nerdamer.diff(fStr, 'x');
  const Fy = nerdamer.diff(fStr, 'y');
  const Fz = nerdamer.diff(fStr, 'z');

  const eval0 = (expr: ReturnType<typeof nerdamer>) =>
    (expr.buildFunction(vars) as ScalarField3D)(0, 0, 0);

  const A = 0.5 * eval0(nerdamer.diff(Fx, 'x'));
  const B = 0.5 * eval0(nerdamer.diff(Fy, 'y'));
  const C = 0.5 * eval0(nerdamer.diff(Fz, 'z'));
  const D = 0.5 * eval0(nerdamer.diff(Fx, 'y'));
  const E = 0.5 * eval0(nerdamer.diff(Fx, 'z'));
  const F = 0.5 * eval0(nerdamer.diff(Fy, 'z'));

  const G = eval0(Fx);
  const H = eval0(Fy);
  const I = eval0(Fz);
  const J = fnF(0, 0, 0);

  const Q = [
    [A, D, E],
    [D, B, F],
    [E, F, C]
  ];
  const M = [
    [A, D, E, G / 2],
    [D, B, F, H / 2],
    [E, F, C, I / 2],
    [G / 2, H / 2, I / 2, J]
  ];

  const rgQ = rangoMatriz(Q);
  const rgM = rangoMatriz(M);
  const delta = det4x4(M);

  const { lambdas, P } = diagonalizarSimetrica3x3(Q);

  const bVec = [G, H, I];
  const bPrime = [0, 1, 2].map(
    (col) => P[0][col] * bVec[0] + P[1][col] * bVec[1] + P[2][col] * bVec[2]
  );

  const shiftPrime = [0, 0, 0];
  let K = J;
  const ejesLineales: number[] = [];

  for (let i = 0; i < 3; i++) {
    if (Math.abs(lambdas[i]) > 1e-7) {
      shiftPrime[i] = -bPrime[i] / (2 * lambdas[i]);
      K -= (bPrime[i] * bPrime[i]) / (4 * lambdas[i]);
    } else if (Math.abs(bPrime[i]) > 1e-7) {
      ejesLineales.push(i);
    }
  }

  if (ejesLineales.length > 0) {
    const idxLin = ejesLineales[0];
    shiftPrime[idxLin] = -K / bPrime[idxLin];
    K = 0;
  }

  const centro: [number, number, number] = [
    P[0][0] * shiftPrime[0] + P[0][1] * shiftPrime[1] + P[0][2] * shiftPrime[2],
    P[1][0] * shiftPrime[0] + P[1][1] * shiftPrime[1] + P[1][2] * shiftPrime[2],
    P[2][0] * shiftPrime[0] + P[2][1] * shiftPrime[1] + P[2][2] * shiftPrime[2]
  ];

  const pos = lambdas.filter((l) => l > 1e-7).length;
  const neg = lambdas.filter((l) => l < -1e-7).length;
  let nombre = 'Cuádrica Degenerada / Especial';
  let canonLatex = '';

  const nombresVars = ["x''", "y''", "z''"];
  const fmtNum = (v: number) => Number(v.toFixed(3));

  if (rgQ === 3 && rgM === 4) {
    const rhs = -K;
    const terms = [0, 1, 2].map((i) => {
      const denom = rhs / lambdas[i];
      const signo = denom >= 0 ? '+' : '-';
      return `${i === 0 && denom >= 0 ? '' : signo} \\frac{${nombresVars[i]}^2}{${fmtNum(Math.abs(denom))}}`;
    });
    canonLatex = `${terms.join(' ')} = 1`;

    if (pos === 3 || neg === 3) {
      nombre =
        (pos === 3 && rhs > 0) || (neg === 3 && rhs < 0)
          ? 'Elipsoide Real'
          : 'Elipsoide Imaginario (Conjunto Vacío)';
    } else {
      const signosPos = [0, 1, 2].filter((i) => rhs / lambdas[i] > 0).length;
      nombre =
        signosPos === 2 ? 'Hiperboloide de Una Hoja' : 'Hiperboloide de Dos Hojas';
    }
  } else if (rgQ === 3 && rgM === 3) {
    const terms = [0, 1, 2].map((i) => {
      const signo = lambdas[i] >= 0 ? '+' : '-';
      return `${i === 0 && lambdas[i] >= 0 ? '' : signo} ${fmtNum(Math.abs(lambdas[i]))}${nombresVars[i]}^2`;
    });
    canonLatex = `${terms.join(' ')} = 0`;
    nombre =
      pos === 3 || neg === 3
        ? 'Cono Imaginario (Punto Único)'
        : 'Cono Cuádrico Real';
  } else if (rgQ === 2 && rgM === 4) {
    const idxLin = ejesLineales[0];
    const p2 = -bPrime[idxLin];
    const quadTerms = [0, 1, 2]
      .filter((i) => i !== idxLin)
      .map((i, k) => {
        const coef = lambdas[i] / p2;
        const signo = coef >= 0 ? '+' : '-';
        return `${k === 0 && coef >= 0 ? '' : signo} \\frac{${nombresVars[i]}^2}{${fmtNum(Math.abs(1 / coef))}}`;
      });
    canonLatex = `${quadTerms.join(' ')} = ${nombresVars[idxLin]}`;
    nombre = pos === 2 || neg === 2 ? 'Paraboloide Elíptico' : 'Paraboloide Hiperbólico';
  } else if (rgQ === 2 && rgM === 3) {
    const terms = [0, 1].map((i) => {
      const denom = -K / lambdas[i];
      const signo = denom >= 0 ? '+' : '-';
      return `${i === 0 && denom >= 0 ? '' : signo} \\frac{${nombresVars[i]}^2}{${fmtNum(Math.abs(denom))}}`;
    });
    canonLatex = `${terms.join(' ')} = 1`;
    nombre = pos === 2 || neg === 2 ? 'Cilindro Elíptico' : 'Cilindro Hiperbólico';
  } else if (rgQ === 2 && rgM === 2) {
    canonLatex = `${fmtNum(lambdas[0])}x''^2 ${lambdas[1] >= 0 ? '+' : '-'} ${fmtNum(Math.abs(lambdas[1]))}y''^2 = 0`;
    nombre =
      pos === 2 || neg === 2
        ? 'Dos Planos Imaginarios Secantes'
        : 'Dos Planos Reales Secantes';
  } else if (rgQ === 1 && rgM === 3) {
    const idxLin = ejesLineales[0];
    canonLatex = `x''^2 = ${fmtNum(-bPrime[idxLin] / lambdas[0])} ${nombresVars[idxLin]}`;
    nombre = 'Cilindro Parabólico';
  } else {
    canonLatex = `${fmtNum(lambdas[0])}x''^2 + (${fmtNum(K)}) = 0`;
    nombre = rgM === 2 ? 'Dos Planos Paralelos' : 'Un Plano Doble (Coincidentes)';
  }

  return { fnF, P, centro, lambdas, rgQ, rgM, delta, nombre, canonLatex };
}

/**
 * Monta la interfaz y la lógica completa del Módulo 4 (Clasificación y Forma Canónica
 * de Cuádricas 3D) en el panel lateral y renderiza sobre la escena WebGPU compartida.
 */
export async function mountQuadricsCanonicalModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Superficie Cian:</strong> Cuádrica F(x,y,z) = 0 |
    <strong>Ejes Canónicos en Centro/Vértice:</strong>
    <span style="color: #f43f5e">v₁ (Rojo)</span>,
    <span style="color: #4ade80">v₂ (Verde)</span>,
    <span style="color: #38bdf8">v₃ (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>4. Diagonalización y Forma Canónica 3D</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Invariantes Algebraicos, Rotación Propia P y Ejes Principales
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Ecuación General F(x,y,z) = 0</div>
      <select id="m4PresetSelect"></select>

      <div class="math-row">
        <span class="math-lbl" id="m4LblF"></span>
        <math-field id="m4MfF">2x y + 2z - 4</math-field>
      </div>

      <button id="m4BtnAnalizar">Reducir a Forma Canónica y Renderizar</button>
      <div class="err-log" id="m4ErrLog"></div>
    </div>

    <div class="card">
      <div class="card-title">2. Clasificación por Invariantes</div>
      <div class="clasif-banner">
        <div class="clasif-title" id="m4ClasifNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m4ClasifCentro">—</div>
      </div>
      <div class="inv-grid" id="m4InvGrid"></div>
    </div>

    <div class="card">
      <div class="card-title">3. Ecuación Canónica (Ejes X'', Y'', Z'')</div>
      <div class="math-out" id="m4CanonicaRender"></div>
    </div>

    <div class="card">
      <div class="card-title">4. Cambio de Base x = P x' + c₀</div>
      <div class="math-out" id="m4MatrizPRender"></div>
    </div>
  `;

  renderLatex('F(x,y,z) =', panel.querySelector('#m4LblF')!);

  const presetSelect = panel.querySelector('#m4PresetSelect') as HTMLSelectElement;
  const mfF = panel.querySelector('#m4MfF') as MathfieldElement;
  const btnAnalizar = panel.querySelector('#m4BtnAnalizar') as HTMLButtonElement;
  const errLog = panel.querySelector('#m4ErrLog') as HTMLElement;

  const clasifNombre = panel.querySelector('#m4ClasifNombre') as HTMLElement;
  const clasifCentro = panel.querySelector('#m4ClasifCentro') as HTMLElement;
  const invGrid = panel.querySelector('#m4InvGrid') as HTMLElement;
  const canonicaRender = panel.querySelector('#m4CanonicaRender') as HTMLElement;
  const matrizPRender = panel.querySelector('#m4MatrizPRender') as HTMLElement;

  Object.entries(QUADRIC_PRESETS).forEach(([key, preset]) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  });

  const renderizar = (res: QuadricAnalysisResult, domainMax: number) => {
    lab.limpiarEscena(domainMax);

    // Superficie cuádrica F(x, y, z) = 0
    const geo = extraerCuadricaSuave(res.fnF, gradNum(res.fnF), domainMax, 42);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: true,
        roughness: 0.32
      })
    );
    lab.grupoEscena.add(mesh);

    // Centro / Vértice c0 en espacio Three.js
    const cThree = mathToThree(res.centro);
    const esferaCentro = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 20, 20),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.5
      })
    );
    esferaCentro.position.copy(cThree);
    lab.grupoEscena.add(esferaCentro);

    // Los 3 ejes principales (columnas de P) anclados en c0
    const coloresEjes = [0xf43f5e, 0x4ade80, 0x38bdf8];
    for (let col = 0; col < 3; col++) {
      const dirThree = mathToThree([res.P[0][col], res.P[1][col], res.P[2][col]]).normalize();
      const len = domainMax * 0.65;

      lab.grupoEscena.add(
        new THREE.ArrowHelper(dirThree, cThree, len, coloresEjes[col], 0.24, 0.14)
      );

      const endNeg = cThree.clone().addScaledVector(dirThree, -len * 0.75);
      lab.grupoEscena.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([cThree, endNeg]),
          new THREE.LineBasicMaterial({
            color: coloresEjes[col],
            transparent: true,
            opacity: 0.45
          })
        )
      );
    }

    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Tipo:</strong> ${res.nombre}`;
  };

  const ejecutar = () => {
    errLog.textContent = '';
    try {
      const preset = QUADRIC_PRESETS[presetSelect.value] ?? { domain: 4.0 };
      const res = analizarCuadrica(mfF.getValue('latex'));

      clasifNombre.textContent = res.nombre;
      clasifCentro.textContent = `Centro / Vértice c₀ = (${res.centro[0].toFixed(3)}, ${res.centro[1].toFixed(3)}, ${res.centro[2].toFixed(3)})`;

      invGrid.innerHTML = `
        <div class="inv-cell"><strong>rg(Q)</strong><br>${res.rgQ}</div>
        <div class="inv-cell"><strong>rg(M)</strong><br>${res.rgM}</div>
        <div class="inv-cell"><strong>det(M)</strong><br>${res.delta.toFixed(2)}</div>
        <div class="inv-cell"><strong>λ₁</strong><br>${res.lambdas[0].toFixed(3)}</div>
        <div class="inv-cell"><strong>λ₂</strong><br>${res.lambdas[1].toFixed(3)}</div>
        <div class="inv-cell"><strong>λ₃</strong><br>${res.lambdas[2].toFixed(3)}</div>
      `;

      renderLatex(res.canonLatex, canonicaRender);

      const matTex = `P = \\begin{bmatrix}
        ${res.P[0][0].toFixed(3)} & ${res.P[0][1].toFixed(3)} & ${res.P[0][2].toFixed(3)} \\\\
        ${res.P[1][0].toFixed(3)} & ${res.P[1][1].toFixed(3)} & ${res.P[1][2].toFixed(3)} \\\\
        ${res.P[2][0].toFixed(3)} & ${res.P[2][1].toFixed(3)} & ${res.P[2][2].toFixed(3)}
      \\end{bmatrix}, \\quad \\mathbf{c}_0 = \\begin{bmatrix} ${res.centro[0].toFixed(2)} \\\\ ${res.centro[1].toFixed(2)} \\\\ ${res.centro[2].toFixed(2)} \\end{bmatrix}`;

      renderLatex(matTex, matrizPRender);

      renderizar(res, preset.domain);
    } catch (e) {
      errLog.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  presetSelect.onchange = () => {
    const p = QUADRIC_PRESETS[presetSelect.value];
    if (!p) return;
    mfF.setValue(p.f);
    ejecutar();
  };

  btnAnalizar.onclick = ejecutar;

  await customElements.whenDefined('math-field');
  ejecutar();
}