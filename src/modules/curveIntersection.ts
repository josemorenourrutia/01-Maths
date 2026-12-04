import * as THREE from 'three/webgpu';
import { latexANerdamer, renderLatex, exprToTeX, nerdamer } from '../core/symbolic';
import { resolverSistemaLineal, determinanteNxN } from '../core/linalg';
import { extraerIsosuperficie, mathToThree } from '../core/marchingTetrahedra';
import type { LabSceneContext } from '../core/webgpuScene';
import type { MathPoint3D, ScalarField3D, VectorField3D } from '../core/types';

interface MathfieldElement extends HTMLElement {
  getValue(format?: string): string;
  setValue(value: string): void;
}

export interface LagrangeCurveSolution {
  x: number;
  y: number;
  z: number;
  fVal: number;
  l1: number;
  l2: number;
  detHB: number;
  tipo: 'MÁXIMO LOCAL' | 'MÍNIMO LOCAL' | 'PUNTO INFLEXIÓN';
  claseCss: 'crit-max' | 'crit-min' | 'crit-saddle';
  colorHex: number;
  gradF: [number, number, number];
  gradG1: [number, number, number];
  gradG2: [number, number, number];
  tangente: [number, number, number];
}

export const CURVE_LAGRANGE_PRESETS: Record<
  string,
  { label: string; f: string; g1: string; g2: string; domain: number }
> = {
  viviani: {
    label: 'Preset 1: Curva de Viviani (Esfera ∩ Cilindro)',
    f: 'x + y + 2z',
    g1: 'x^2 + y^2 + z^2 - 4',
    g2: '(x - 1)^2 + y^2 - 1',
    domain: 2.6
  },
  elipse_espacial: {
    label: 'Preset 2: Elipse 3D (Cilindro ∩ Plano inclinado)',
    f: 'x^2 + y^2 + z^2',
    g1: 'x^2 + y^2 - 2',
    g2: 'x + y + z - 2',
    domain: 2.8
  },
  paraboloide_esfera: {
    label: 'Preset 3: Paraboloide ∩ Esfera descentrada',
    f: 'z - 0.5x',
    g1: 'x^2 + y^2 - z',
    g2: 'x^2 + y^2 + (z - 1.5)^2 - 2.25',
    domain: 2.8
  },
  silla_cilindro: {
    label: 'Preset 4: Paraboloide hiperbólico ∩ Cilindro',
    f: 'x + 2y + z',
    g1: 'x^2 - y^2 - z',
    g2: 'x^2 + y^2 - 2.25',
    domain: 2.6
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

function proyectarSobreInterseccion(
  p: MathPoint3D,
  fnG1: ScalarField3D,
  fnG2: ScalarField3D,
  gradG1: VectorField3D,
  gradG2: VectorField3D
): MathPoint3D {
  let [x, y, z] = p;
  for (let it = 0; it < 3; it++) {
    const f1 = fnG1(x, y, z);
    const f2 = fnG2(x, y, z);
    if (Math.abs(f1) + Math.abs(f2) < 1e-9) break;

    const g1 = gradG1(x, y, z);
    const g2 = gradG2(x, y, z);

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

function encadenarSegmentos(
  rawSegments: [MathPoint3D, MathPoint3D][],
  tol = 1e-4
): MathPoint3D[][] {
  const m = rawSegments.length;
  if (m === 0) return [];
  const usado = new Uint8Array(m);
  const cadenas: MathPoint3D[][] = [];
  const dist = (a: MathPoint3D, b: MathPoint3D) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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
          cadena.push(pB);
          usado[j] = 1;
          crecio = true;
          break;
        } else if (dist(cola, pB) < tol) {
          cadena.push(pA);
          usado[j] = 1;
          crecio = true;
          break;
        } else if (dist(cabeza, pB) < tol) {
          cadena.unshift(pA);
          usado[j] = 1;
          crecio = true;
          break;
        } else if (dist(cabeza, pA) < tol) {
          cadena.unshift(pB);
          usado[j] = 1;
          crecio = true;
          break;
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
    const x0 = -domainMax + i * step;
    const x1 = x0 + step;
    for (let j = 0; j < res; j++) {
      const y0 = -domainMax + j * step;
      const y1 = y0 + step;
      for (let k = 0; k < res; k++) {
        const z0 = -domainMax + k * step;
        const z1 = z0 + step;

        const cP: MathPoint3D[] = [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y1, z0],
          [x0, y1, z0],
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z1]
        ];
        const cIds = [
          idx3(i, j, k),
          idx3(i + 1, j, k),
          idx3(i + 1, j + 1, k),
          idx3(i, j + 1, k),
          idx3(i, j, k + 1),
          idx3(i + 1, j, k + 1),
          idx3(i + 1, j + 1, k + 1),
          idx3(i, j + 1, k + 1)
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
              const idS = cIds[single];
              const idO = cIds[o];
              const t = v1Grid[idS] / (v1Grid[idS] - v1Grid[idO]);
              triP.push(interp(cP[single], cP[o], v1Grid[idS], v1Grid[idO]));
              triG2.push(v2Grid[idS] + t * (v2Grid[idO] - v2Grid[idS]));
            }
            cortarTrianguloConG2(triP, triG2);
          } else if (ins.length === 2) {
            const pairs: [number, number][] = [
              [ins[0], out[0]],
              [ins[0], out[1]],
              [ins[1], out[0]],
              [ins[1], out[1]]
            ];
            const qP: MathPoint3D[] = [];
            const qG2: number[] = [];
            for (const [a, b] of pairs) {
              const idA = cIds[a];
              const idB = cIds[b];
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
  const cadenas = encadenarSegmentos(rawSegments, 1e-4);

  return cadenas.map((cad) =>
    cad.map((p) => {
      const proyectado = proyectarSobreInterseccion(p, fnG1, fnG2, g1Grad, g2Grad);
      return mathToThree(proyectado);
    })
  );
}

export function resolverLagrangeDosRestricciones(
  fLatex: string,
  g1Latex: string,
  g2Latex: string,
  domainMax: number,
  lagrangeEl?: HTMLElement | null,
  hessianEl?: HTMLElement | null
) {
  const fStr = latexANerdamer(fLatex);
  const g1Str = latexANerdamer(g1Latex);
  const g2Str = latexANerdamer(g2Latex);

  const LExpr = nerdamer(`(${fStr}) - lambda1 * (${g1Str}) - lambda2 * (${g2Str})`);

  const Lx = nerdamer.diff(LExpr, 'x');
  const Ly = nerdamer.diff(LExpr, 'y');
  const Lz = nerdamer.diff(LExpr, 'z');

  const Fx = nerdamer.diff(fStr, 'x');
  const Fy = nerdamer.diff(fStr, 'y');
  const Fz = nerdamer.diff(fStr, 'z');

  const G1x = nerdamer.diff(g1Str, 'x');
  const G1y = nerdamer.diff(g1Str, 'y');
  const G1z = nerdamer.diff(g1Str, 'z');

  const G2x = nerdamer.diff(g2Str, 'x');
  const G2y = nerdamer.diff(g2Str, 'y');
  const G2z = nerdamer.diff(g2Str, 'z');

  const Lxx = nerdamer.diff(Lx, 'x');
  const Lxy = nerdamer.diff(Lx, 'y');
  const Lxz = nerdamer.diff(Lx, 'z');
  const Lyy = nerdamer.diff(Ly, 'y');
  const Lyz = nerdamer.diff(Ly, 'z');
  const Lzz = nerdamer.diff(Lz, 'z');

  const fmt = (e: ReturnType<typeof nerdamer>) =>
    exprToTeX(e)
      .replace(/lambda1/g, '\\lambda_1')
      .replace(/lambda2/g, '\\lambda_2');

  if (lagrangeEl) {
    renderLatex(
      `\\nabla \\mathcal{L} = \\begin{cases}
        ${fmt(Lx)} = 0 \\\\
        ${fmt(Ly)} = 0 \\\\
        ${fmt(Lz)} = 0 \\\\
        G_1 = ${fmt(nerdamer(g1Str))} = 0 \\\\
        G_2 = ${fmt(nerdamer(g2Str))} = 0
      \\end{cases}`,
      lagrangeEl
    );
  }

  if (hessianEl) {
    renderLatex(
      `H_B = \\begin{bmatrix}
        0 & 0 & G_{1x} & G_{1y} & G_{1z} \\\\
        0 & 0 & G_{2x} & G_{2y} & G_{2z} \\\\
        G_{1x} & G_{2x} & \\mathcal{L}_{xx} & \\mathcal{L}_{xy} & \\mathcal{L}_{xz} \\\\
        G_{1y} & G_{2y} & \\mathcal{L}_{xy} & \\mathcal{L}_{yy} & \\mathcal{L}_{yz} \\\\
        G_{1z} & G_{2z} & \\mathcal{L}_{xz} & \\mathcal{L}_{yz} & \\mathcal{L}_{zz}
      \\end{bmatrix}`,
      hessianEl
    );
  }

  const vars3 = ['x', 'y', 'z'];
  const vars5 = ['x', 'y', 'z', 'lambda1', 'lambda2'];

  const fnF = nerdamer(fStr).buildFunction(vars3) as ScalarField3D;
  const fnG1 = nerdamer(g1Str).buildFunction(vars3) as ScalarField3D;
  const fnG2 = nerdamer(g2Str).buildFunction(vars3) as ScalarField3D;

  const fnFx = Fx.buildFunction(vars3) as ScalarField3D;
  const fnFy = Fy.buildFunction(vars3) as ScalarField3D;
  const fnFz = Fz.buildFunction(vars3) as ScalarField3D;

  const fnG1x = G1x.buildFunction(vars3) as ScalarField3D;
  const fnG1y = G1y.buildFunction(vars3) as ScalarField3D;
  const fnG1z = G1z.buildFunction(vars3) as ScalarField3D;

  const fnG2x = G2x.buildFunction(vars3) as ScalarField3D;
  const fnG2y = G2y.buildFunction(vars3) as ScalarField3D;
  const fnG2z = G2z.buildFunction(vars3) as ScalarField3D;

  type ScalarField5D = (x: number, y: number, z: number, l1: number, l2: number) => number;
  const fnLx = Lx.buildFunction(vars5) as ScalarField5D;
  const fnLy = Ly.buildFunction(vars5) as ScalarField5D;
  const fnLz = Lz.buildFunction(vars5) as ScalarField5D;

  const fnLxx = Lxx.buildFunction(vars5) as ScalarField5D;
  const fnLxy = Lxy.buildFunction(vars5) as ScalarField5D;
  const fnLxz = Lxz.buildFunction(vars5) as ScalarField5D;
  const fnLyy = Lyy.buildFunction(vars5) as ScalarField5D;
  const fnLyz = Lyz.buildFunction(vars5) as ScalarField5D;
  const fnLzz = Lzz.buildFunction(vars5) as ScalarField5D;

  const soluciones: LagrangeCurveSolution[] = [];
  const coords = [-0.7 * domainMax, -0.2 * domainMax, 0.25 * domainMax, 0.75 * domainMax];

  for (const x0 of coords) {
    for (const y0 of coords) {
      for (const z0 of coords) {
        for (const [l1_0, l2_0] of [
          [0.6, -0.6],
          [-0.6, 0.6]
        ]) {
          let x = x0;
          let y = y0;
          let z = z0;
          let l1 = l1_0;
          let l2 = l2_0;
          let conv = false;

          for (let it = 0; it < 24; it++) {
            const r0 = fnLx(x, y, z, l1, l2);
            const r1 = fnLy(x, y, z, l1, l2);
            const r2 = fnLz(x, y, z, l1, l2);
            const r3 = fnG1(x, y, z);
            const r4 = fnG2(x, y, z);

            if (![r0, r1, r2, r3, r4].every(Number.isFinite)) break;
            if (Math.max(Math.abs(r0), Math.abs(r1), Math.abs(r2), Math.abs(r3), Math.abs(r4)) < 1e-8) {
              conv = true;
              break;
            }

            const g1x = fnG1x(x, y, z);
            const g1y = fnG1y(x, y, z);
            const g1z = fnG1z(x, y, z);
            const g2x = fnG2x(x, y, z);
            const g2y = fnG2y(x, y, z);
            const g2z = fnG2z(x, y, z);
            const lxx = fnLxx(x, y, z, l1, l2);
            const lxy = fnLxy(x, y, z, l1, l2);
            const lxz = fnLxz(x, y, z, l1, l2);
            const lyy = fnLyy(x, y, z, l1, l2);
            const lyz = fnLyz(x, y, z, l1, l2);
            const lzz = fnLzz(x, y, z, l1, l2);

            const J = [
              [lxx, lxy, lxz, -g1x, -g2x],
              [lxy, lyy, lyz, -g1y, -g2y],
              [lxz, lyz, lzz, -g1z, -g2z],
              [g1x, g1y, g1z, 0, 0],
              [g2x, g2y, g2z, 0, 0]
            ];

            const d = resolverSistemaLineal(J, [-r0, -r1, -r2, -r3, -r4]);
            if (!d) break;

            x += d[0];
            y += d[1];
            z += d[2];
            l1 += d[3];
            l2 += d[4];
            if (Math.abs(x) > domainMax * 2 || Math.abs(y) > domainMax * 2 || Math.abs(z) > domainMax * 2) {
              break;
            }
          }

          if (conv && Math.abs(x) <= domainMax && Math.abs(y) <= domainMax && Math.abs(z) <= domainMax) {
            if (!soluciones.some((s) => Math.hypot(s.x - x, s.y - y, s.z - z) < 1e-3)) {
              const g1x = fnG1x(x, y, z);
              const g1y = fnG1y(x, y, z);
              const g1z = fnG1z(x, y, z);
              const g2x = fnG2x(x, y, z);
              const g2y = fnG2y(x, y, z);
              const g2z = fnG2z(x, y, z);
              const lxx = fnLxx(x, y, z, l1, l2);
              const lxy = fnLxy(x, y, z, l1, l2);
              const lxz = fnLxz(x, y, z, l1, l2);
              const lyy = fnLyy(x, y, z, l1, l2);
              const lyz = fnLyz(x, y, z, l1, l2);
              const lzz = fnLzz(x, y, z, l1, l2);

              const HB = [
                [0, 0, g1x, g1y, g1z],
                [0, 0, g2x, g2y, g2z],
                [g1x, g2x, lxx, lxy, lxz],
                [g1y, g2y, lxy, lyy, lyz],
                [g1z, g2z, lxz, lyz, lzz]
              ];

              const detHB = determinanteNxN(HB);

              let tipo: LagrangeCurveSolution['tipo'] = 'PUNTO INFLEXIÓN';
              let claseCss: LagrangeCurveSolution['claseCss'] = 'crit-saddle';
              let colorHex = 0xeab308;

              if (detHB > 1e-5) {
                tipo = 'MÁXIMO LOCAL';
                claseCss = 'crit-max';
                colorHex = 0x10b981;
              } else if (detHB < -1e-5) {
                tipo = 'MÍNIMO LOCAL';
                claseCss = 'crit-min';
                colorHex = 0xf43f5e;
              }

              const tx = g1y * g2z - g1z * g2y;
              const ty = g1z * g2x - g1x * g2z;
              const tz = g1x * g2y - g1y * g2x;

              soluciones.push({
                x,
                y,
                z,
                fVal: fnF(x, y, z),
                l1,
                l2,
                detHB,
                tipo,
                claseCss,
                colorHex,
                gradF: [fnFx(x, y, z), fnFy(x, y, z), fnFz(x, y, z)],
                gradG1: [g1x, g1y, g1z],
                gradG2: [g2x, g2y, g2z],
                tangente: [tx, ty, tz]
              });
            }
          }
        }
      }
    }
  }

  return { fnF, fnG1, fnG2, soluciones };
}

/**
 * Monta la interfaz y la lógica completa del Módulo 2 en el panel lateral
 * y renderiza sobre la escena WebGPU compartida.
 */
export async function mountCurveLagrangeModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Tubo dorado:</strong> G₁=0 ∩ G₂=0 |
    <strong>Cian:</strong> G₁=0 | <strong>Violeta:</strong> G₂=0 |
    <strong>Ámbar:</strong> Nivel F=F*<br />
    <strong>Vectores coplanares:</strong>
    <span style="color: #4ade80">∇F (Verde)</span> =
    <span style="color: #fb923c">λ₁∇G₁ (Naranja)</span> +
    <span style="color: #f472b6">λ₂∇G₂ (Rosa)</span> |
    <span style="color: #f8fafc">Tangente (Blanco)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>2. Optimización sobre Curva G₁=0 ∩ G₂=0</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Dos multiplicadores (λ₁, λ₂) + Hessiana Orlada 5×5
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Objetivo y Dos Restricciones</div>
      <select id="m2PresetSelect"></select>

      <div class="math-row">
        <span class="math-lbl" id="m2LblF"></span>
        <math-field id="m2MfF">x + y + 2z</math-field>
      </div>
      <div class="math-row">
        <span class="math-lbl" id="m2LblG1"></span>
        <math-field id="m2MfG1">x^2 + y^2 + z^2 - 4</math-field>
      </div>
      <div class="math-row">
        <span class="math-lbl" id="m2LblG2"></span>
        <math-field id="m2MfG2">(x - 1)^2 + y^2 - 1</math-field>
      </div>

      <div class="checks-grid">
        <label class="check-row"><input type="checkbox" id="m2ChkG1" checked /> G₁=0 (Cian)</label>
        <label class="check-row"><input type="checkbox" id="m2ChkG2" checked /> G₂=0 (Violeta)</label>
        <label class="check-row"><input type="checkbox" id="m2ChkF" checked /> F=F* (Ámbar)</label>
      </div>

      <button id="m2BtnResolver">Calcular Extremos sobre la Curva 3D</button>
      <div class="err-log" id="m2ErrLog"></div>
    </div>

    <div class="card">
      <div class="card-title">2. Sistema ∇L = 0 (5×5)</div>
      <div class="math-out" id="m2LagrangeRender"></div>
    </div>

    <div class="card">
      <div class="card-title">3. Hessiana Orlada 5×5</div>
      <div class="math-out" id="m2HessianRender"></div>
    </div>

    <div class="card">
      <div class="card-title">4. Puntos Críticos (clic para inspeccionar)</div>
      <div id="m2CriticosList"></div>
    </div>
  `;

  renderLatex('F(x,y,z) =', panel.querySelector('#m2LblF')!);
  renderLatex('G_1(x,y,z) =', panel.querySelector('#m2LblG1')!);
  renderLatex('G_2(x,y,z) =', panel.querySelector('#m2LblG2')!);

  const presetSelect = panel.querySelector('#m2PresetSelect') as HTMLSelectElement;
  const mfF = panel.querySelector('#m2MfF') as MathfieldElement;
  const mfG1 = panel.querySelector('#m2MfG1') as MathfieldElement;
  const mfG2 = panel.querySelector('#m2MfG2') as MathfieldElement;

  const chkG1 = panel.querySelector('#m2ChkG1') as HTMLInputElement;
  const chkG2 = panel.querySelector('#m2ChkG2') as HTMLInputElement;
  const chkF = panel.querySelector('#m2ChkF') as HTMLInputElement;

  const btnResolver = panel.querySelector('#m2BtnResolver') as HTMLButtonElement;
  const errLog = panel.querySelector('#m2ErrLog') as HTMLElement;
  const lagrangeRender = panel.querySelector('#m2LagrangeRender') as HTMLElement;
  const hessianRender = panel.querySelector('#m2HessianRender') as HTMLElement;
  const criticosList = panel.querySelector('#m2CriticosList') as HTMLElement;

  Object.entries(CURVE_LAGRANGE_PRESETS).forEach(([key, preset]) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  });

  let meshG1: THREE.Mesh | null = null;
  let meshG2: THREE.Mesh | null = null;
  let meshF: THREE.Mesh | null = null;

  const renderizar = (
    fnF: ScalarField3D,
    fnG1: ScalarField3D,
    fnG2: ScalarField3D,
    soluciones: LagrangeCurveSolution[],
    domainMax: number,
    idxActivo = 0
  ) => {
    lab.limpiarEscena(domainMax);

    const geoG1 = extraerIsosuperficie(fnG1, gradNum(fnG1), domainMax, 28);
    meshG1 = new THREE.Mesh(
      geoG1,
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.35
      })
    );
    meshG1.visible = chkG1.checked;
    lab.grupoEscena.add(meshG1);

    const geoG2 = extraerIsosuperficie(fnG2, gradNum(fnG2), domainMax, 28);
    meshG2 = new THREE.Mesh(
      geoG2,
      new THREE.MeshStandardMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.35
      })
    );
    meshG2.visible = chkG2.checked;
    lab.grupoEscena.add(meshG2);

    meshF = null;
    if (soluciones.length > 0 && soluciones[idxActivo]) {
      const fStar = soluciones[idxActivo].fVal;
      const fnIsoF: ScalarField3D = (x, y, z) => fnF(x, y, z) - fStar;
      const geoF = extraerIsosuperficie(fnIsoF, gradNum(fnIsoF), domainMax, 26);
      meshF = new THREE.Mesh(
        geoF,
        new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
          roughness: 0.35
        })
      );
      meshF.visible = chkF.checked;
      lab.grupoEscena.add(meshF);
    }

    const cadenasCurva = extraerCurvaInterseccion(fnG1, fnG2, domainMax, 36);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.25
    });

    for (const cad of cadenasCurva) {
      const pts = cad.map((v) => v.clone());
      if (pts.length < 3) continue;
      const esCerrada = pts[0].distanceTo(pts[pts.length - 1]) < 0.08;
      if (esCerrada) pts.pop();

      const spline = new THREE.CatmullRomCurve3(pts, esCerrada, 'centripetal', 0.5);
      const tubeGeo = new THREE.TubeGeometry(
        spline,
        Math.max(48, pts.length * 3),
        0.015,
        8,
        esCerrada
      );
      lab.grupoEscena.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    soluciones.forEach((sol, idx) => {
      const pos = mathToThree([sol.x, sol.y, sol.z]);
      const radio = idx === idxActivo ? 0.15 : 0.1;

      const esfera = new THREE.Mesh(
        new THREE.SphereGeometry(radio, 20, 20),
        new THREE.MeshStandardMaterial({
          color: sol.colorHex,
          emissive: sol.colorHex,
          emissiveIntensity: idx === idxActivo ? 0.6 : 0.2
        })
      );
      esfera.position.copy(pos);
      lab.grupoEscena.add(esfera);

      if (idx === idxActivo) {
        const vF = mathToThree(sol.gradF);
        if (vF.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(vF.clone().normalize(), pos, 1.35, 0x4ade80, 0.22, 0.14)
          );
        }
        const v1 = mathToThree([
          sol.l1 * sol.gradG1[0],
          sol.l1 * sol.gradG1[1],
          sol.l1 * sol.gradG1[2]
        ]);
        if (v1.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(v1.clone().normalize(), pos, 1.05, 0xfb923c, 0.18, 0.12)
          );
        }
        const v2 = mathToThree([
          sol.l2 * sol.gradG2[0],
          sol.l2 * sol.gradG2[1],
          sol.l2 * sol.gradG2[2]
        ]);
        if (v2.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(v2.clone().normalize(), pos, 1.05, 0xf472b6, 0.18, 0.12)
          );
        }
        const vT = mathToThree(sol.tangente);
        if (vT.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(vT.clone().normalize(), pos, 1.15, 0xf8fafc, 0.18, 0.12)
          );
        }
      }
    });

    criticosList.innerHTML = '';
    if (soluciones.length === 0) {
      criticosList.innerHTML =
        '<div style="font-size:12px; color:#a1a1aa;">Sin extremos en el dominio [-D, D]³.</div>';
    } else {
      soluciones.forEach((s, idx) => {
        const div = document.createElement('div');
        div.className = `crit-item ${s.claseCss} ${idx === idxActivo ? 'crit-active' : ''}`;
        div.innerHTML =
          `<strong>#${idx + 1} ${s.tipo}</strong><br>` +
          `(x, y, z) = (${s.x.toFixed(3)}, ${s.y.toFixed(3)}, ${s.z.toFixed(3)})<br>` +
          `F* = <strong>${s.fVal.toFixed(4)}</strong> | λ₁=${s.l1.toFixed(3)}, λ₂=${s.l2.toFixed(3)}<br>` +
          `det(H_B 5×5) = ${s.detHB.toFixed(3)}`;
        div.onclick = () => renderizar(fnF, fnG1, fnG2, soluciones, domainMax, idx);
        criticosList.appendChild(div);
      });
    }

    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | Ramas: <strong>${cadenasCurva.length}</strong> | Extremos: <strong>${soluciones.length}</strong>`;
  };

  const ejecutar = () => {
    errLog.textContent = '';
    try {
      const preset = CURVE_LAGRANGE_PRESETS[presetSelect.value] ?? { domain: 2.8 };
      const res = resolverLagrangeDosRestricciones(
        mfF.getValue('latex'),
        mfG1.getValue('latex'),
        mfG2.getValue('latex'),
        preset.domain,
        lagrangeRender,
        hessianRender
      );
      renderizar(res.fnF, res.fnG1, res.fnG2, res.soluciones, preset.domain, 0);
    } catch (e) {
      errLog.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  chkG1.onchange = () => {
    if (meshG1) meshG1.visible = chkG1.checked;
  };
  chkG2.onchange = () => {
    if (meshG2) meshG2.visible = chkG2.checked;
  };
  chkF.onchange = () => {
    if (meshF) meshF.visible = chkF.checked;
  };

  presetSelect.onchange = () => {
    const p = CURVE_LAGRANGE_PRESETS[presetSelect.value];
    if (!p) return;
    mfF.setValue(p.f);
    mfG1.setValue(p.g1);
    mfG2.setValue(p.g2);
    ejecutar();
  };

  btnResolver.onclick = ejecutar;

  await customElements.whenDefined('math-field');
  ejecutar();
}