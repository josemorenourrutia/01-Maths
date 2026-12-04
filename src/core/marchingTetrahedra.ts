import * as THREE from 'three/webgpu';
import type { MathPoint3D, ScalarField3D, VectorField3D } from './types';

const TETRAHEDRA: readonly [number, number, number, number][] = [
  [0, 5, 1, 6],
  [0, 1, 2, 6],
  [0, 2, 3, 6],
  [0, 3, 7, 6],
  [0, 7, 4, 6],
  [0, 4, 5, 6]
];

export const mathToThree = ([x, y, z]: MathPoint3D): THREE.Vector3 =>
  new THREE.Vector3(x, z, -y);

export const gradNum = (fn: ScalarField3D, h = 1e-3): VectorField3D =>
  (x, y, z) => [
    (fn(x + h, y, z) - fn(x - h, y, z)) / (2 * h),
    (fn(x, y + h, z) - fn(x, y - h, z)) / (2 * h),
    (fn(x, y, z + h) - fn(x, y, z - h)) / (2 * h)
  ];

export function extraerIsosuperficie(
  evalFn: ScalarField3D,
  gradFn: VectorField3D,
  domainMax: number,
  res = 45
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

  // Relajación de Newton sobre F(x, y, z) = 0 para eliminar escalones en superficies curvas/conos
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

    const vA: MathPoint3D = [a[0], a[2], -a[1]];
    const vB: MathPoint3D = [b[0], b[2], -b[1]];
    const vC: MathPoint3D = [c[0], c[2], -c[1]];

    const cx = (a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3;
    const cz = (a[2] + b[2] + c[2]) / 3;
    const g = gradFn(cx, cy, cz);
    const gx = g[0], gy = g[2], gz = -g[1];

    const e1x = vB[0] - vA[0], e1y = vB[1] - vA[1], e1z = vB[2] - vA[2];
    const e2x = vC[0] - vA[0], e2y = vC[1] - vA[1], e2z = vC[2] - vA[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    const orden: [MathPoint3D, MathPoint3D][] = (nx * gx + ny * gy + nz * gz >= 0)
      ? [[a, vA], [b, vB], [c, vC]]
      : [[a, vA], [c, vC], [b, vB]];

    for (const [pMath, vThree] of orden) {
      positions.push(vThree[0], vThree[1], vThree[2]);
      const gp = gradFn(pMath[0], pMath[1], pMath[2]);
      const len = Math.hypot(gp[0], gp[1], gp[2]);
      if (len > 1e-3) {
        normals.push(gp[0] / len, gp[2] / len, -gp[1] / len);
      } else {
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const sgn = (nx * gx + ny * gy + nz * gz >= 0) ? 1 : -1;
        normals.push((sgn * nx) / nLen, (sgn * ny) / nLen, (sgn * nz) / nLen);
      }
    }
  };

  for (let i = 0; i < res; i++) {
    const x0 = -domainMax + i * step, x1 = x0 + step;
    for (let j = 0; j < res; j++) {
      const y0 = -domainMax + j * step, y1 = y0 + step;
      for (let k = 0; k < res; k++) {
        const z0 = -domainMax + k * step, z1 = z0 + step;

        const cubeP: MathPoint3D[] = [
          [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
          [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
        ];
        const cubeV = [
          vals[idx3(i, j, k)], vals[idx3(i + 1, j, k)],
          vals[idx3(i + 1, j + 1, k)], vals[idx3(i, j + 1, k)],
          vals[idx3(i, j, k + 1)], vals[idx3(i + 1, j, k + 1)],
          vals[idx3(i + 1, j + 1, k + 1)], vals[idx3(i, j + 1, k + 1)]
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
            const i0 = inside[0], i1 = inside[1], o0 = outside[0], o1 = outside[1];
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

function proyectarSobreInterseccion(
  p: MathPoint3D,
  fnG1: ScalarField3D,
  fnG2: ScalarField3D,
  g1Grad: VectorField3D,
  g2Grad: VectorField3D
): MathPoint3D {
  let [x, y, z] = p;
  for (let it = 0; it < 3; it++) {
    const f1 = fnG1(x, y, z);
    const f2 = fnG2(x, y, z);
    if (Math.abs(f1) + Math.abs(f2) < 1e-9) break;

    const g1 = g1Grad(x, y, z);
    const g2 = g2Grad(x, y, z);

    const a11 = g1[0] * g1[0] + g1[1] * g1[1] + g1[2] * g1[2];
    const a12 = g1[0] * g2[0] + g1[1] * g2[1] + g1[2] * g2[2];
    const a22 = g2[0] * g2[0] + g2[1] * g2[1] + g2[2] * g2[2];
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-12) break;

    const alpha1 = (a22 * f1 - a12 * f2) / det;
    const alpha2 = (-a12 * f1 + a11 * f2) / det;

    x -= alpha1 * g1[0] + alpha2 * g2[0];
    y -= alpha1 * g1[1] + alpha2 * g2[1];
    z -= alpha1 * g1[2] + alpha2 * g2[2];
  }
  return [x, y, z];
}

function encadenarSegmentos(rawSegments: [MathPoint3D, MathPoint3D][], tol = 1e-4): MathPoint3D[][] {
  const m = rawSegments.length;
  if (m === 0) return [];
  const usado = new Uint8Array(m);
  const cadenas: MathPoint3D[][] = [];
  const dist = (a: MathPoint3D, b: MathPoint3D) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  for (let i = 0; i < m; i++) {
    if (usado[i]) continue;
    usado[i] = 1;
    const cadena: MathPoint3D[] = [rawSegments[i][0], rawSegments[i][1]];

    let crecio = true;
    while (crecio) {
      crecio = false;
      const cabeza = cadena[0];
      const cola = cadena[cadena.length - 1];

      for (let j = 0; j < m; j++) {
        if (usado[j]) continue;
        const [pA, pB] = rawSegments[j];

        if (dist(cola, pA) < tol) {
          cadena.push(pB); usado[j] = 1; crecio = true; break;
        } else if (dist(cola, pB) < tol) {
          cadena.push(pA); usado[j] = 1; crecio = true; break;
        } else if (dist(cabeza, pB) < tol) {
          cadena.unshift(pA); usado[j] = 1; crecio = true; break;
        } else if (dist(cabeza, pA) < tol) {
          cadena.unshift(pB); usado[j] = 1; crecio = true; break;
        }
      }
    }
    if (cadena.length >= 3) cadenas.push(cadena);
  }
  return cadenas;
}

export function extraerCurvaInterseccion(
  fnG1: ScalarField3D,
  fnG2: ScalarField3D,
  domainMax: number,
  res = 36
): THREE.Vector3[][] {
  const n = res + 1;
  const step = (2 * domainMax) / res;
  const v1Grid = new Float32Array(n * n * n);
  const v2Grid = new Float32Array(n * n * n);

  let ptr = 0;
  for (let i = 0; i < n; i++) {
    const x = -domainMax + i * step;
    for (let j = 0; j < n; j++) {
      const y = -domainMax + j * step;
      for (let k = 0; k < n; k++) {
        const z = -domainMax + k * step;
        v1Grid[ptr] = fnG1(x, y, z);
        v2Grid[ptr] = fnG2(x, y, z);
        ptr++;
      }
    }
  }

  const idx3 = (i: number, j: number, k: number) => (i * n + j) * n + k;
  const rawSegments: [MathPoint3D, MathPoint3D][] = [];

  const interp = (p1: MathPoint3D, p2: MathPoint3D, a: number, b: number): MathPoint3D => {
    const t = Math.abs(a - b) > 1e-12 ? a / (a - b) : 0.5;
    return [
      p1[0] + t * (p2[0] - p1[0]),
      p1[1] + t * (p2[1] - p1[1]),
      p1[2] + t * (p2[2] - p1[2])
    ];
  };

  for (let i = 0; i < res; i++) {
    const x0 = -domainMax + i * step, x1 = x0 + step;
    for (let j = 0; j < res; j++) {
      const y0 = -domainMax + j * step, y1 = y0 + step;
      for (let k = 0; k < res; k++) {
        const z0 = -domainMax + k * step, z1 = z0 + step;

        const cP: MathPoint3D[] = [
          [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
          [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
        ];
        const cIds = [
          idx3(i, j, k), idx3(i + 1, j, k), idx3(i + 1, j + 1, k), idx3(i, j + 1, k),
          idx3(i, j, k + 1), idx3(i + 1, j, k + 1), idx3(i + 1, j + 1, k + 1), idx3(i, j + 1, k + 1)
        ];

        for (const tet of TETRAHEDRA) {
          const ins: number[] = [];
          const out: number[] = [];
          for (let m = 0; m < 4; m++) {
            if (v1Grid[cIds[tet[m]]] < 0) ins.push(tet[m]);
            else out.push(tet[m]);
          }

          const cortarTrianguloConG2 = (triP: MathPoint3D[], triG2: number[]) => {
            const cruces: MathPoint3D[] = [];
            for (let e = 0; e < 3; e++) {
              const eNext = (e + 1) % 3;
              if ((triG2[e] < 0) !== (triG2[eNext] < 0)) {
                cruces.push(interp(triP[e], triP[eNext], triG2[e], triG2[eNext]));
              }
            }
            if (cruces.length === 2) {
              rawSegments.push([cruces[0], cruces[1]]);
            }
          };

          if (ins.length === 1 || ins.length === 3) {
            const single = ins.length === 1 ? ins[0] : out[0];
            const others = ins.length === 1 ? out : ins;
            const triP: MathPoint3D[] = [];
            const triG2: number[] = [];
            for (const o of others) {
              const idS = cIds[single], idO = cIds[o];
              const t = v1Grid[idS] / (v1Grid[idS] - v1Grid[idO]);
              triP.push(interp(cP[single], cP[o], v1Grid[idS], v1Grid[idO]));
              triG2.push(v2Grid[idS] + t * (v2Grid[idO] - v2Grid[idS]));
            }
            cortarTrianguloConG2(triP, triG2);
          } else if (ins.length === 2) {
            const pairs: [number, number][] = [
              [ins[0], out[0]], [ins[0], out[1]],
              [ins[1], out[0]], [ins[1], out[1]]
            ];
            const qP: MathPoint3D[] = [];
            const qG2: number[] = [];
            for (const [a, b] of pairs) {
              const idA = cIds[a], idB = cIds[b];
              const t = v1Grid[idA] / (v1Grid[idA] - v1Grid[idB]);
              qP.push(interp(cP[a], cP[b], v1Grid[idA], v1Grid[idB]));
              qG2.push(v2Grid[idA] + t * (v2Grid[idB] - v2Grid[idA]));
            }
            cortarTrianguloConG2([qP[0], qP[1], qP[2]], [qG2[0], qG2[1], qG2[2]]);
            cortarTrianguloConG2([qP[1], qP[3], qP[2]], [qG2[1], qG2[3], qG2[2]]);
          }
        }
      }
    }
  }

  const g1Grad = gradNum(fnG1);
  const g2Grad = gradNum(fnG2);
  const cadenas = encadenarSegmentos(rawSegments);

  return cadenas.map((cad) =>
    cad.map((p) => mathToThree(proyectarSobreInterseccion(p, fnG1, fnG2, g1Grad, g2Grad)))
  );
}

export function construirTubosCurva(
  cadenas: THREE.Vector3[][],
  radius = 0.022,
  color = 0xfbbf24
): THREE.Mesh[] {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.45,
    roughness: 0.25
  });

  const meshes: THREE.Mesh[] = [];
  for (const pts of cadenas) {
    if (pts.length < 3) continue;
    const copia = [...pts];
    const esCerrada = copia[0].distanceTo(copia[copia.length - 1]) < 0.08;
    if (esCerrada) copia.pop();

    const spline = new THREE.CatmullRomCurve3(copia, esCerrada, 'centripetal', 0.5);
    const geo = new THREE.TubeGeometry(spline, Math.max(48, copia.length * 3), radius, 8, esCerrada);
    meshes.push(new THREE.Mesh(geo, mat));
  }
  return meshes;
}