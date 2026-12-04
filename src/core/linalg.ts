import type { Matrix3x3, MatrixNxN, Vector3D } from './types';

export function resolverSistemaLineal(A: MatrixNxN, b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((fila, i) => [...fila, b[i]]);

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    for (let i = k + 1; i < n; i++) {
      if (Math.abs(M[i][k]) > Math.abs(M[maxRow][k])) maxRow = i;
    }
    [M[k], M[maxRow]] = [M[maxRow], M[k]];
    if (Math.abs(M[k][k]) < 1e-13) return null;

    for (let i = k + 1; i < n; i++) {
      const factor = M[i][k] / M[k][k];
      for (let j = k; j <= n; j++) M[i][j] -= factor * M[k][j];
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

export function determinanteNxN(M: MatrixNxN): number {
  const n = M.length;
  const A = M.map((r) => [...r]);
  let det = 1;

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    for (let i = k + 1; i < n; i++) {
      if (Math.abs(A[i][k]) > Math.abs(A[maxRow][k])) maxRow = i;
    }
    if (maxRow !== k) {
      [A[k], A[maxRow]] = [A[maxRow], A[k]];
      det = -det;
    }
    if (Math.abs(A[k][k]) < 1e-13) return 0;
    det *= A[k][k];

    for (let i = k + 1; i < n; i++) {
      const factor = A[i][k] / A[k][k];
      for (let j = k + 1; j < n; j++) A[i][j] -= factor * A[k][j];
    }
  }
  return det;
}

export function rangoMatriz(M: MatrixNxN, tol = 1e-7): number {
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

export function diagonalizarSimetrica3x3(Q: Matrix3x3): {
  lambdas: Vector3D;
  P: Matrix3x3;
} {
  const A: Matrix3x3 = [
    [...Q[0]],
    [...Q[1]],
    [...Q[2]]
  ];
  const V: Matrix3x3 = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];

  for (let iter = 0; iter < 50; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(A[0][1]);
    if (Math.abs(A[0][2]) > maxVal) { p = 0; q = 2; maxVal = Math.abs(A[0][2]); }
    if (Math.abs(A[1][2]) > maxVal) { p = 1; q = 2; maxVal = Math.abs(A[1][2]); }
    if (maxVal < 1e-12) break;

    const app = A[p][p], aqq = A[q][q], apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0
      ? 1 / (tau + Math.sqrt(1 + tau * tau))
      : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = A[q][p] = 0;

    for (let r = 0; r < 3; r++) {
      if (r !== p && r !== q) {
        const arp = A[r][p], arq = A[r][q];
        A[r][p] = A[p][r] = c * arp - s * arq;
        A[r][q] = A[q][r] = s * arp + c * arq;
      }
      const vrp = V[r][p], vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const pares = [0, 1, 2].map((i) => ({
    val: Math.abs(A[i][i]) < 1e-9 ? 0 : A[i][i],
    vec: [V[0][i], V[1][i], V[2][i]] as Vector3D
  }));
  pares.sort((a, b) => Math.abs(b.val) - Math.abs(a.val));

  const lambdas: Vector3D = [pares[0].val, pares[1].val, pares[2].val];
  const P: Matrix3x3 = [
    [pares[0].vec[0], pares[1].vec[0], pares[2].vec[0]],
    [pares[0].vec[1], pares[1].vec[1], pares[2].vec[1]],
    [pares[0].vec[2], pares[1].vec[2], pares[2].vec[2]]
  ];

  // Garantizar rotación propia det(P) = +1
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