import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, toThree } from '../implicitCsg/types';

export type Lagrange3DPresetId =
  | 'esfera_lineal'
  | 'bola_interior_frontera'
  | 'dos_superficies_cilindro_plano'
  | 'caja_compacta_3d'
  | 'desigualdad_1g'
  | 'desigualdad_2g'
  | 'personalizado_3d';

export type TipoRegion3D =
  | 'solida_3d'
  | 'superficie_1g'
  | 'curva_2g'
  | 'desigualdad_1g'
  | 'desigualdad_2g';

export type TipoRegionCustom3D =
  | 'esfera'
  | 'elipsoide'
  | 'caja'
  | 'implicita_1g'
  | 'interseccion_2g'
  | 'desigualdad_1g'
  | 'desigualdad_2g';

export interface ConfigProblemaPersonalizado3D {
  exprF: string;
  tipoRegion: TipoRegionCustom3D;
  radio: number;
  semiA: number;
  semiB: number;
  semiC: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
  exprG1: string;
  exprG2: string;
}

export type OrigenCandidato3D =
  | 'interior_3d'
  | 'superficie_lagrange'
  | 'superficie_g2'
  | 'curva_2_multiplicadores'
  | 'arista_3d'
  | 'vertice_3d';

export type RolExtremo3D =
  | 'MAX_ABS'
  | 'MIN_ABS'
  | 'SILLA_INT'
  | 'LOCAL_INT'
  | 'CANDIDATO';

export interface PuntoCritico3D {
  id: string;
  x: number;
  y: number;
  z: number;
  valorF: number;
  origen: OrigenCandidato3D;
  rol: RolExtremo3D;
  lambda1?: number;
  lambda2?: number;
  residuo?: number;
  hessianaInfo?: string;
}

export interface DefinicionProblemaLagrange3D {
  id: Lagrange3DPresetId;
  titulo: string;
  tipo: TipoRegion3D;
  latexObjetivo: string;
  latexRestriccion: string;
  latexCondicion: string;
  notaPedagogica: string;
  f: (x: number, y: number, z: number) => number;
  g1: (x: number, y: number, z: number) => number;
  g2?: (x: number, y: number, z: number) => number;
  boxXYZ: number;
  cajaBounds?: [number, number, number, number, number, number];
}

export interface ResultadoOptimizacion3D {
  problema: DefinicionProblemaLagrange3D;
  candidatos: PuntoCritico3D[];
  maxAbsoluto: PuntoCritico3D | null;
  minAbsoluto: PuntoCritico3D | null;
  fMinBox: number;
  fMaxBox: number;
}

export const PROBLEMAS_LAGRANGE_3D: Record<
  Exclude<Lagrange3DPresetId, 'personalizado_3d'>,
  DefinicionProblemaLagrange3D
> = {
  esfera_lineal: {
    id: 'esfera_lineal',
    titulo: '1. Esfera: ∇f = λ∇g en ℝ³',
    tipo: 'superficie_1g',
    latexObjetivo: 'f(x, y, z) = x + 2y + 2z',
    latexRestriccion: 'g(x, y, z) = x^2 + y^2 + z^2 - 1.44 = 0',
    latexCondicion: '\\nabla f = \\lambda \\nabla g \\iff (1, 2, 2) = 2\\lambda (x, y, z)',
    notaPedagogica:
      'La superficie de nivel f(x,y,z) = c es un plano que se desplaza hasta ser tangente a la esfera de radio 1.2 en ±(0.4, 0.8, 0.8) con λ = ±5/12.',
    f: (x, y, z) => x + 2 * y + 2 * z,
    g1: (x, y, z) => x * x + y * y + z * z - 1.44,
    boxXYZ: 1.55
  },

  bola_interior_frontera: {
    id: 'bola_interior_frontera',
    titulo: '2. Bola sólida: mínimo interior y máximo en frontera',
    tipo: 'solida_3d',
    latexObjetivo: 'f(x, y, z) = x^2 + 2y^2 + 3z^2 - x',
    latexRestriccion: 'D = \\{(x, y, z) \\in \\mathbb{R}^3 : x^2 + y^2 + z^2 \\le 1.21\\}',
    latexCondicion: '\\text{Interior } (\\nabla f = 0) \\;\\cup\\; \\partial D \\;(\\nabla f = \\lambda \\nabla g)',
    notaPedagogica:
      'En el interior de la bola, ∇f = 0 da el mínimo absoluto (0.5, 0, 0) (Hessiana definida positiva: D₁=2, D₂=8, D₃=48). En la frontera aparecen máximos absolutos con λ = 3.',
    f: (x, y, z) => x * x + 2 * y * y + 3 * z * z - x,
    g1: (x, y, z) => x * x + y * y + z * z - 1.21,
    boxXYZ: 1.45
  },

  dos_superficies_cilindro_plano: {
    id: 'dos_superficies_cilindro_plano',
    titulo: '3. Dos restricciones: cilindro ∩ plano (λ₁, λ₂)',
    tipo: 'curva_2g',
    latexObjetivo: 'f(x, y, z) = x + y + 2z',
    latexRestriccion: 'g_1: x^2 + y^2 - 1 = 0, \\quad g_2: x + y + z - 1 = 0',
    latexCondicion: '\\nabla f = \\lambda_1 \\nabla g_1 + \\lambda_2 \\nabla g_2',
    notaPedagogica:
      'La intersección del cilindro y el plano es una elipse en ℝ³. En los extremos, ∇f pertenece al plano normal generado por ∇g₁ y ∇g₂, con dos multiplicadores λ₁ y λ₂.',
    f: (x, y, z) => x + y + 2 * z,
    g1: (x, y, _z) => x * x + y * y - 1,
    g2: (x, y, z) => x + y + z - 1,
    boxXYZ: 1.65
  },

  caja_compacta_3d: {
    id: 'caja_compacta_3d',
    titulo: '4. Caja compacta: interior + caras + aristas + vértices',
    tipo: 'solida_3d',
    latexObjetivo: 'f(x, y, z) = x y z - x - y + 0.5z',
    latexRestriccion: 'D = [-1.1, 1.1]^3',
    latexCondicion: '\\text{Interior (0D)} \\cup \\text{6 Caras (2D)} \\cup \\text{12 Aristas (1D)} \\cup \\text{8 Vértices (0D)}',
    notaPedagogica:
      'En un compacto poliédrico 3D hay que analizar el interior (∇f=0), las 6 caras (1 multiplicador), las 12 aristas (2 multiplicadores) y los 8 vértices donde no hay normal única.',
    f: (x, y, z) => x * y * z - x - y + 0.5 * z,
    g1: (x, y, z) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - 1.1,
    boxXYZ: 1.45,
    cajaBounds: [-1.1, 1.1, -1.1, 1.1, -1.1, 1.1]
  },

  desigualdad_1g: {
    id: 'desigualdad_1g',
    titulo: '5. Desigualdad 1 restricción: g₁(x,y,z) ≤ 0 (KKT)',
    tipo: 'desigualdad_1g',
    latexObjetivo: 'f(x, y, z) = (x - 0.5)^2 + (y + 0.3)^2 + z^2',
    latexRestriccion: 'g_1(x, y, z) = x^2 + y^2 + z^2 - 1 \\le 0',
    latexCondicion: '\\nabla f = \\lambda_1 \\nabla g_1, \\quad g_1 \\le 0, \\quad \\lambda_1 g_1 = 0',
    notaPedagogica:
      'En KKT con g₁ ≤ 0, el mínimo está en el interior (0.5, -0.3, 0) con λ₁ = 0 (restricción inactiva), mientras que el máximo ocurre en la frontera g₁ = 0 con λ₁ ≠ 0 (restricción activa).',
    f: (x, y, z) => (x - 0.5) ** 2 + (y + 0.3) ** 2 + z * z,
    g1: (x, y, z) => x * x + y * y + z * z - 1,
    boxXYZ: 1.45
  },

  desigualdad_2g: {
    id: 'desigualdad_2g',
    titulo: '6. Desigualdades 2 restricciones: g₁ ≤ 0 ∧ g₂ ≤ 0 (KKT)',
    tipo: 'desigualdad_2g',
    latexObjetivo: 'f(x, y, z) = x + y + 2z',
    latexRestriccion: 'g_1: x^2 + y^2 - 1 \\le 0, \\quad g_2: x + y + z - 1 \\le 0',
    latexCondicion: '\\nabla f = \\lambda_1 \\nabla g_1 + \\lambda_2 \\nabla g_2, \\quad \\lambda_i g_i = 0',
    notaPedagogica:
      'Dominio factible: cilindro sólido cortado por el semiespacio x + y + z ≤ 1. Se evalúan el interior, cada frontera activa por separado (g₁=0 o g₂=0) y la curva de intersección (g₁=0 ∧ g₂=0).',
    f: (x, y, z) => x + y + 2 * z,
    g1: (x, y, _z) => x * x + y * y - 1,
    g2: (x, y, z) => x + y + z - 1,
    boxXYZ: 1.65
  }
};

export function compilarExpresion3D(
  rawInput: string,
  permitirIgualdad = false
): {
  ok: boolean;
  fn?: (x: number, y: number, z: number) => number;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'La expresión no puede estar vacía.' };
  }

  const parts = trimmed.split('=');
  if (parts.length > 2) {
    return { ok: false, error: 'Solo se permite un signo "=".' };
  }
  if (parts.length === 2 && !permitirIgualdad) {
    return { ok: false, error: 'Escribe solo la expresión de f(x, y, z), sin "=".' };
  }

  const exprRaw = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : trimmed;

  const jsExpr = exprRaw
    .replace(/\^/g, '**')
    .replace(/(\d)([a-zA-Z(])/g, '$1*$2')
    .replace(/\)(\d|[a-zA-Z(])/g, ')*$1')
    .replace(/\b(x|y|z)\s*(x|y|z)\b/g, '$1*$2')
    .replace(/\bxy\b/g, 'x*y')
    .replace(/\bxz\b/g, 'x*z')
    .replace(/\byz\b/g, 'y*z')
    .replace(/\bxyz\b/g, 'x*y*z');

  const allowedIds = new Set([
    'x', 'y', 'z',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2',
    'sinh', 'cosh', 'tanh',
    'exp', 'log', 'sqrt', 'cbrt', 'abs', 'pow', 'min', 'max',
    'pi', 'PI', 'e', 'E'
  ]);

  const tokens = jsExpr.match(/[a-zA-Z_]\w*/g) ?? [];
  for (const tok of tokens) {
    if (!allowedIds.has(tok)) {
      return {
        ok: false,
        error: `Símbolo no reconocido: "${tok}". Usa x, y, z y funciones estándar.`
      };
    }
  }

  try {
    const compiled = new Function(
      'x',
      'y',
      'z',
      `
      const { sin, cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh, exp, log, sqrt, cbrt, abs, pow, min, max, PI, E } = Math;
      const pi = PI, e = E;
      return (${jsExpr});
      `
    ) as (x: number, y: number, z: number) => number;

    const testVal = compiled(0.25, -0.35, 0.45);
    if (typeof testVal !== 'number' || Number.isNaN(testVal)) {
      return { ok: false, error: 'La expresión no produce un número real válido.' };
    }

    return { ok: true, fn: compiled };
  } catch (err) {
    return {
      ok: false,
      error: `Error de sintaxis: ${(err as Error).message}`
    };
  }
}

export function gradiente3D(
  fn: (x: number, y: number, z: number) => number,
  x: number,
  y: number,
  z: number,
  h = 1e-4
): [number, number, number] {
  const inv2h = 1 / (2 * h);
  return [
    (fn(x + h, y, z) - fn(x - h, y, z)) * inv2h,
    (fn(x, y + h, z) - fn(x, y - h, z)) * inv2h,
    (fn(x, y, z + h) - fn(x, y, z - h)) * inv2h
  ];
}

export function hessiana3D(
  fn: (x: number, y: number, z: number) => number,
  x: number,
  y: number,
  z: number,
  h = 1e-3
): number[][] {
  const f0 = fn(x, y, z);
  const invH2 = 1 / (h * h);
  const inv4H2 = 1 / (4 * h * h);

  const fxx = (fn(x + h, y, z) - 2 * f0 + fn(x - h, y, z)) * invH2;
  const fyy = (fn(x, y + h, z) - 2 * f0 + fn(x, y - h, z)) * invH2;
  const fzz = (fn(x, y, z + h) - 2 * f0 + fn(x, y, z - h)) * invH2;

  const fxy =
    (fn(x + h, y + h, z) - fn(x + h, y - h, z) - fn(x - h, y + h, z) + fn(x - h, y - h, z)) *
    inv4H2;
  const fxz =
    (fn(x + h, y, z + h) - fn(x + h, y, z - h) - fn(x - h, y, z + h) + fn(x - h, y, z - h)) *
    inv4H2;
  const fyz =
    (fn(x, y + h, z + h) - fn(x, y + h, z - h) - fn(x, y - h, z + h) + fn(x, y - h, z - h)) *
    inv4H2;

  return [
    [fxx, fxy, fxz],
    [fxy, fyy, fyz],
    [fxz, fyz, fzz]
  ];
}

function clasificarHessiana3D(H: number[][]): { rol: RolExtremo3D; info: string } {
  const d1 = H[0][0];
  const d2 = H[0][0] * H[1][1] - H[0][1] * H[1][0];
  const d3 =
    H[0][0] * (H[1][1] * H[2][2] - H[1][2] * H[2][1]) -
    H[0][1] * (H[1][0] * H[2][2] - H[1][2] * H[2][0]) +
    H[0][2] * (H[1][0] * H[2][1] - H[1][1] * H[2][0]);

  if (d1 > 1e-4 && d2 > 1e-4 && d3 > 1e-4) {
    return { rol: 'LOCAL_INT', info: `Mínimo local (D₁=${d1.toFixed(1)}, D₂=${d2.toFixed(1)}, D₃=${d3.toFixed(1)} > 0)` };
  }
  if (d1 < -1e-4 && d2 > 1e-4 && d3 < -1e-4) {
    return { rol: 'LOCAL_INT', info: `Máximo local (D₁<0, D₂>0, D₃<0)` };
  }
  if (Math.abs(d3) > 1e-4) {
    return { rol: 'SILLA_INT', info: `Punto de silla 3D (D₁=${d1.toFixed(1)}, D₂=${d2.toFixed(1)}, D₃=${d3.toFixed(1)})` };
  }
  return { rol: 'LOCAL_INT', info: 'Hessiana semidefinida / degenerada' };
}

function resolverSistemaLineal(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-11) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }

    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

function newtonND(
  F: (u: number[]) => number[],
  u0: number[],
  maxIters = 28
): number[] | null {
  const u = [...u0];
  const n = u.length;
  const eps = 1e-5;

  for (let iter = 0; iter < maxIters; iter++) {
    const fVal = F(u);
    const norm = Math.hypot(...fVal);
    if (norm < 1e-8) return u;

    const J: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let j = 0; j < n; j++) {
      const uPlus = [...u];
      const uMinus = [...u];
      uPlus[j] += eps;
      uMinus[j] -= eps;
      const fp = F(uPlus);
      const fm = F(uMinus);
      for (let i = 0; i < n; i++) {
        J[i][j] = (fp[i] - fm[i]) / (2 * eps);
      }
    }

    const delta = resolverSistemaLineal(J, fVal.map((v) => -v));
    if (!delta) return null;

    let stepNorm = 0;
    for (let j = 0; j < n; j++) {
      u[j] += delta[j];
      stepNorm += delta[j] * delta[j];
    }
    if (Math.sqrt(stepNorm) > 4.0) return null;
  }

  return Math.hypot(...F(u)) < 1e-6 ? u : null;
}

export function construirProblemaPersonalizado3D(
  cfg: ConfigProblemaPersonalizado3D
): {
  ok: boolean;
  problema?: DefinicionProblemaLagrange3D;
  error?: string;
} {
  const compF = compilarExpresion3D(cfg.exprF, false);
  if (!compF.ok || !compF.fn) {
    return { ok: false, error: `En f(x, y, z): ${compF.error}` };
  }
  const f = compF.fn;

  if (cfg.tipoRegion === 'esfera') {
    const R = Math.max(0.25, Math.min(2.1, cfg.radio || 1.2));
    return {
      ok: true,
      problema: {
        id: 'personalizado_3d',
        titulo: 'Personalizado 3D (Esfera)',
        tipo: 'solida_3d',
        latexObjetivo: `f(x, y, z) = ${cfg.exprF}`,
        latexRestriccion: `D : x^2 + y^2 + z^2 \\le ${R.toFixed(2)}^2`,
        latexCondicion: '\\nabla f = 0 \\text{ (int)} \\;\\cup\\; \\nabla f = \\lambda \\nabla g \\text{ (}\\partial D\\text{)}',
        notaPedagogica:
          'Optimización sobre esfera sólida 3D: se evalúan críticos interiores (Hessiana 3×3) y puntos de tangencia ∇f = λ∇g sobre la superficie esférica.',
        f,
        g1: (x, y, z) => x * x + y * y + z * z - R * R,
        boxXYZ: Math.min(DOMAIN_MAX * 0.92, R * 1.3)
      }
    };
  }

  if (cfg.tipoRegion === 'elipsoide') {
    const a = Math.max(0.25, Math.min(2.1, cfg.semiA || 1.4));
    const b = Math.max(0.25, Math.min(2.1, cfg.semiB || 1.1));
    const c = Math.max(0.25, Math.min(2.1, cfg.semiC || 0.9));
    return {
      ok: true,
      problema: {
        id: 'personalizado_3d',
        titulo: 'Personalizado 3D (Elipsoide)',
        tipo: 'solida_3d',
        latexObjetivo: `f(x, y, z) = ${cfg.exprF}`,
        latexRestriccion: `D : \\frac{x^2}{${a.toFixed(2)}^2} + \\frac{y^2}{${b.toFixed(2)}^2} + \\frac{z^2}{${c.toFixed(2)}^2} \\le 1`,
        latexCondicion: '\\nabla f = 0 \\;\\cup\\; \\nabla f = \\lambda \\nabla g',
        notaPedagogica:
          'Optimización sobre elipsoide compacto en ℝ³: los extremos se buscan en el interior y en la superficie elipsoidal por multiplicadores de Lagrange.',
        f,
        g1: (x, y, z) => (x * x) / (a * a) + (y * y) / (b * b) + (z * z) / (c * c) - 1,
        boxXYZ: Math.min(DOMAIN_MAX * 0.92, Math.max(a, b, c) * 1.25)
      }
    };
  }

  if (cfg.tipoRegion === 'caja') {
    const x0 = Math.min(cfg.xMin, cfg.xMax - 0.1);
    const x1 = Math.max(cfg.xMax, x0 + 0.1);
    const y0 = Math.min(cfg.yMin, cfg.yMax - 0.1);
    const y1 = Math.max(cfg.yMax, y0 + 0.1);
    const z0 = Math.min(cfg.zMin, cfg.zMax - 0.1);
    const z1 = Math.max(cfg.zMax, z0 + 0.1);
    const cx = 0.5 * (x0 + x1);
    const cy = 0.5 * (y0 + y1);
    const cz = 0.5 * (z0 + z1);
    const hx = 0.5 * (x1 - x0);
    const hy = 0.5 * (y1 - y0);
    const hz = 0.5 * (z1 - z0);
    const maxCoord = Math.max(
      Math.abs(x0), Math.abs(x1),
      Math.abs(y0), Math.abs(y1),
      Math.abs(z0), Math.abs(z1)
    );

    return {
      ok: true,
      problema: {
        id: 'personalizado_3d',
        titulo: 'Personalizado 3D (Caja)',
        tipo: 'solida_3d',
        latexObjetivo: `f(x, y, z) = ${cfg.exprF}`,
        latexRestriccion: `D = [${x0.toFixed(1)}, ${x1.toFixed(1)}] \\times [${y0.toFixed(1)}, ${y1.toFixed(1)}] \\times [${z0.toFixed(1)}, ${z1.toFixed(1)}]`,
        latexCondicion: '\\text{Interior} \\cup \\text{6 Caras} \\cup \\text{12 Aristas} \\cup \\text{8 Vértices}',
        notaPedagogica:
          'Descomposición estratificada completa de una caja 3D: interior, 6 caras (2D), 12 aristas (1D) y 8 vértices (0D).',
        f,
        g1: (x, y, z) =>
          Math.max(Math.abs(x - cx) / hx, Math.abs(y - cy) / hy, Math.abs(z - cz) / hz) - 1,
        boxXYZ: Math.min(DOMAIN_MAX * 0.92, Math.max(1.2, maxCoord * 1.25)),
        cajaBounds: [x0, x1, y0, y1, z0, z1]
      }
    };
  }

  if (cfg.tipoRegion === 'interseccion_2g' || cfg.tipoRegion === 'desigualdad_2g') {
    const compG1 = compilarExpresion3D(cfg.exprG1, true);
    if (!compG1.ok || !compG1.fn) {
      return { ok: false, error: `En g₁(x, y, z): ${compG1.error}` };
    }
    const compG2 = compilarExpresion3D(cfg.exprG2, true);
    if (!compG2.ok || !compG2.fn) {
      return { ok: false, error: `En g₂(x, y, z): ${compG2.error}` };
    }

    const esDesig = cfg.tipoRegion === 'desigualdad_2g';
    return {
      ok: true,
      problema: {
        id: 'personalizado_3d',
        titulo: esDesig
          ? 'Personalizado 3D (2 desigualdades KKT)'
          : 'Personalizado 3D (2 igualdades)',
        tipo: esDesig ? 'desigualdad_2g' : 'curva_2g',
        latexObjetivo: `f(x, y, z) = ${cfg.exprF}`,
        latexRestriccion: esDesig
          ? `g_1: ${cfg.exprG1} \\le 0, \\quad g_2: ${cfg.exprG2} \\le 0`
          : `g_1: ${cfg.exprG1} = 0, \\quad g_2: ${cfg.exprG2} = 0`,
        latexCondicion: esDesig
          ? '\\nabla f = \\lambda_1 \\nabla g_1 + \\lambda_2 \\nabla g_2, \\quad \\lambda_i g_i = 0'
          : '\\nabla f = \\lambda_1 \\nabla g_1 + \\lambda_2 \\nabla g_2',
        notaPedagogica: esDesig
          ? 'Condiciones KKT con dos desigualdades g₁ ≤ 0 y g₂ ≤ 0: se analizan interior, frontera g₁=0, frontera g₂=0 y la curva de intersección g₁=0 ∧ g₂=0.'
          : 'Dos restricciones de igualdad en ℝ³ definen una curva de intersección: en los extremos, ∇f es combinación lineal de ∇g₁ y ∇g₂.',
        f,
        g1: compG1.fn,
        g2: compG2.fn,
        boxXYZ: 1.75
      }
    };
  }

  const compG = compilarExpresion3D(cfg.exprG1, true);
  if (!compG.ok || !compG.fn) {
    return { ok: false, error: `En g(x, y, z): ${compG.error}` };
  }

  const esDesig1 = cfg.tipoRegion === 'desigualdad_1g';
  return {
    ok: true,
    problema: {
      id: 'personalizado_3d',
      titulo: esDesig1
        ? 'Personalizado 3D (Desigualdad g ≤ 0)'
        : 'Personalizado 3D (Superficie g = 0)',
      tipo: esDesig1 ? 'desigualdad_1g' : 'superficie_1g',
      latexObjetivo: `f(x, y, z) = ${cfg.exprF}`,
      latexRestriccion: esDesig1
        ? `g_1(x, y, z) : ${cfg.exprG1} \\le 0`
        : `g(x, y, z) : ${cfg.exprG1.includes('=') ? cfg.exprG1 : `${cfg.exprG1} = 0`}`,
      latexCondicion: esDesig1
        ? '\\nabla f = \\lambda_1 \\nabla g_1, \\quad g_1 \\le 0, \\quad \\lambda_1 g_1 = 0'
        : '\\nabla f = \\lambda \\nabla g, \\quad g(x, y, z) = 0',
      notaPedagogica: esDesig1
        ? 'Condiciones KKT con g₁(x,y,z) ≤ 0: evalúa críticos interiores (λ₁ = 0) y puntos en la frontera g₁ = 0 (λ₁ ≠ 0).'
        : 'Multiplicadores de Lagrange sobre superficie implícita g(x,y,z)=0: la superficie de nivel de f es tangente a g=0 en los puntos críticos.',
      f,
      g1: compG.fn,
      boxXYZ: 1.75
    }
  };
}

export function resolverProblemaOptimizacion3D(
  problema: DefinicionProblemaLagrange3D
): ResultadoOptimizacion3D {
  const candidatos: PuntoCritico3D[] = [];
  const L = problema.boxXYZ;

  const yaExiste = (x: number, y: number, z: number, tol = 3.5e-2): boolean =>
    candidatos.some((c) => Math.hypot(c.x - x, c.y - y, c.z - z) < tol);

  const limpiarCero = (v: number): number => (Math.abs(v) < 1e-6 ? 0 : v);

  // 1. Caso especial: Caja 3D (interior + 6 caras + 12 aristas + 8 vértices)
  if (problema.cajaBounds) {
    const [x0, x1, y0, y1, z0, z1] = problema.cajaBounds;

    // 1a. Interior 3D: ∇f = 0
    for (const sx of [0.3, 0.7]) {
      for (const sy of [0.3, 0.7]) {
        for (const sz of [0.3, 0.7]) {
          const sol = newtonND(
            ([x, y, z]) => gradiente3D(problema.f, x, y, z),
            [x0 + sx * (x1 - x0), y0 + sy * (y1 - y0), z0 + sz * (z1 - z0)]
          );
          if (sol) {
            const [rx, ry, rz] = sol.map(limpiarCero);
            if (rx > x0 + 1e-4 && rx < x1 - 1e-4 && ry > y0 + 1e-4 && ry < y1 - 1e-4 && rz > z0 + 1e-4 && rz < z1 - 1e-4) {
              if (!yaExiste(rx, ry, rz)) {
                const H = hessiana3D(problema.f, rx, ry, rz);
                const { rol, info } = clasificarHessiana3D(H);
                candidatos.push({
                  id: `int3d_${candidatos.length + 1}`,
                  x: rx,
                  y: ry,
                  z: rz,
                  valorF: problema.f(rx, ry, rz),
                  origen: 'interior_3d',
                  rol,
                  lambda1: 0,
                  hessianaInfo: info
                });
              }
            }
          }
        }
      }
    }

    // 1b. 6 Caras (2D)
    for (const cxVal of [x0, x1]) {
      for (const sy of [0.25, 0.75]) {
        for (const sz of [0.25, 0.75]) {
          const sol = newtonND(
            ([y, z]) => {
              const g = gradiente3D(problema.f, cxVal, y, z);
              return [g[1], g[2]];
            },
            [y0 + sy * (y1 - y0), z0 + sz * (z1 - z0)]
          );
          if (sol) {
            const ry = limpiarCero(sol[0]);
            const rz = limpiarCero(sol[1]);
            if (ry > y0 + 1e-4 && ry < y1 - 1e-4 && rz > z0 + 1e-4 && rz < z1 - 1e-4 && !yaExiste(cxVal, ry, rz)) {
              const g = gradiente3D(problema.f, cxVal, ry, rz);
              candidatos.push({
                id: `cara_${candidatos.length + 1}`,
                x: cxVal,
                y: ry,
                z: rz,
                valorF: problema.f(cxVal, ry, rz),
                origen: 'superficie_lagrange',
                rol: 'CANDIDATO',
                lambda1: cxVal === x1 ? g[0] : -g[0]
              });
            }
          }
        }
      }
    }

    for (const cyVal of [y0, y1]) {
      for (const sx of [0.25, 0.75]) {
        for (const sz of [0.25, 0.75]) {
          const sol = newtonND(
            ([x, z]) => {
              const g = gradiente3D(problema.f, x, cyVal, z);
              return [g[0], g[2]];
            },
            [x0 + sx * (x1 - x0), z0 + sz * (z1 - z0)]
          );
          if (sol) {
            const rx = limpiarCero(sol[0]);
            const rz = limpiarCero(sol[1]);
            if (rx > x0 + 1e-4 && rx < x1 - 1e-4 && rz > z0 + 1e-4 && rz < z1 - 1e-4 && !yaExiste(rx, cyVal, rz)) {
              const g = gradiente3D(problema.f, rx, cyVal, rz);
              candidatos.push({
                id: `cara_${candidatos.length + 1}`,
                x: rx,
                y: cyVal,
                z: rz,
                valorF: problema.f(rx, cyVal, rz),
                origen: 'superficie_lagrange',
                rol: 'CANDIDATO',
                lambda1: cyVal === y1 ? g[1] : -g[1]
              });
            }
          }
        }
      }
    }

    for (const czVal of [z0, z1]) {
      for (const sx of [0.25, 0.75]) {
        for (const sy of [0.25, 0.75]) {
          const sol = newtonND(
            ([x, y]) => {
              const g = gradiente3D(problema.f, x, y, czVal);
              return [g[0], g[1]];
            },
            [x0 + sx * (x1 - x0), y0 + sy * (y1 - y0)]
          );
          if (sol) {
            const rx = limpiarCero(sol[0]);
            const ry = limpiarCero(sol[1]);
            if (rx > x0 + 1e-4 && rx < x1 - 1e-4 && ry > y0 + 1e-4 && ry < y1 - 1e-4 && !yaExiste(rx, ry, czVal)) {
              const g = gradiente3D(problema.f, rx, ry, czVal);
              candidatos.push({
                id: `cara_${candidatos.length + 1}`,
                x: rx,
                y: ry,
                z: czVal,
                valorF: problema.f(rx, ry, czVal),
                origen: 'superficie_lagrange',
                rol: 'CANDIDATO',
                lambda1: czVal === z1 ? g[2] : -g[2]
              });
            }
          }
        }
      }
    }

    // 1c. 12 Aristas (1D)
    for (const cy of [y0, y1]) {
      for (const cz of [z0, z1]) {
        const sol = newtonND(([x]) => [gradiente3D(problema.f, x, cy, cz)[0]], [0.5 * (x0 + x1)]);
        if (sol && sol[0] > x0 + 1e-4 && sol[0] < x1 - 1e-4 && !yaExiste(sol[0], cy, cz)) {
          const rx = limpiarCero(sol[0]);
          candidatos.push({
            id: `arista_${candidatos.length + 1}`,
            x: rx,
            y: cy,
            z: cz,
            valorF: problema.f(rx, cy, cz),
            origen: 'arista_3d',
            rol: 'CANDIDATO'
          });
        }
      }
    }
    for (const cx of [x0, x1]) {
      for (const cz of [z0, z1]) {
        const sol = newtonND(([y]) => [gradiente3D(problema.f, cx, y, cz)[1]], [0.5 * (y0 + y1)]);
        if (sol && sol[0] > y0 + 1e-4 && sol[0] < y1 - 1e-4 && !yaExiste(cx, sol[0], cz)) {
          const ry = limpiarCero(sol[0]);
          candidatos.push({
            id: `arista_${candidatos.length + 1}`,
            x: cx,
            y: ry,
            z: cz,
            valorF: problema.f(cx, ry, cz),
            origen: 'arista_3d',
            rol: 'CANDIDATO'
          });
        }
      }
    }
    for (const cx of [x0, x1]) {
      for (const cy of [y0, y1]) {
        const sol = newtonND(([z]) => [gradiente3D(problema.f, cx, cy, z)[2]], [0.5 * (z0 + z1)]);
        if (sol && sol[0] > z0 + 1e-4 && sol[0] < z1 - 1e-4 && !yaExiste(cx, cy, sol[0])) {
          const rz = limpiarCero(sol[0]);
          candidatos.push({
            id: `arista_${candidatos.length + 1}`,
            x: cx,
            y: cy,
            z: rz,
            valorF: problema.f(cx, cy, rz),
            origen: 'arista_3d',
            rol: 'CANDIDATO'
          });
        }
      }
    }

    // 1d. 8 Vértices (0D)
    for (const vx of [x0, x1]) {
      for (const vy of [y0, y1]) {
        for (const vz of [z0, z1]) {
          if (!yaExiste(vx, vy, vz)) {
            candidatos.push({
              id: `vert3d_${candidatos.length + 1}`,
              x: vx,
              y: vy,
              z: vz,
              valorF: problema.f(vx, vy, vz),
              origen: 'vertice_3d',
              rol: 'CANDIDATO'
            });
          }
        }
      }
    }
  } else {
    const admiteInterior =
      problema.tipo === 'solida_3d' ||
      problema.tipo === 'desigualdad_1g' ||
      problema.tipo === 'desigualdad_2g';

    const esDosDesigualdades = problema.tipo === 'desigualdad_2g' && Boolean(problema.g2);

    // 2. Interior estricto 3D (g1 < 0, y g2 < 0 si hay 2 desigualdades): λ1 = λ2 = 0
    if (admiteInterior) {
      const N = 4;
      for (let iz = 0; iz <= N; iz++) {
        const z0 = -L + (2 * L * iz) / N;
        for (let iy = 0; iy <= N; iy++) {
          const y0 = -L + (2 * L * iy) / N;
          for (let ix = 0; ix <= N; ix++) {
            const x0 = -L + (2 * L * ix) / N;
            if (problema.g1(x0, y0, z0) >= 0) continue;
            if (esDosDesigualdades && problema.g2 && problema.g2(x0, y0, z0) >= 0) continue;

            const sol = newtonND(
              ([x, y, z]) => gradiente3D(problema.f, x, y, z),
              [x0, y0, z0]
            );
            if (sol) {
              const [rx, ry, rz] = sol.map(limpiarCero);
              const cumpleG1 = problema.g1(rx, ry, rz) < -1e-4;
              const cumpleG2 = !esDosDesigualdades || !problema.g2 || problema.g2(rx, ry, rz) < -1e-4;
              if (
                Math.abs(rx) <= L &&
                Math.abs(ry) <= L &&
                Math.abs(rz) <= L &&
                cumpleG1 &&
                cumpleG2 &&
                !yaExiste(rx, ry, rz)
              ) {
                const H = hessiana3D(problema.f, rx, ry, rz);
                const { rol, info } = clasificarHessiana3D(H);
                candidatos.push({
                  id: `int3d_${candidatos.length + 1}`,
                  x: rx,
                  y: ry,
                  z: rz,
                  valorF: problema.f(rx, ry, rz),
                  origen: 'interior_3d',
                  rol,
                  lambda1: 0,
                  lambda2: esDosDesigualdades ? 0 : undefined,
                  hessianaInfo: info
                });
              }
            }
          }
        }
      }
    }

    // 3. Dos restricciones activas simultáneamente: g1 = 0 ∧ g2 = 0 (curva_2g o desigualdad_2g)
    if ((problema.tipo === 'curva_2g' || problema.tipo === 'desigualdad_2g') && problema.g2) {
      const g2 = problema.g2;
      const N = 5;
      for (let iz = 0; iz <= N; iz++) {
        const z0 = -L + (2 * L * iz) / N;
        for (let iy = 0; iy <= N; iy++) {
          const y0 = -L + (2 * L * iy) / N;
          for (let ix = 0; ix <= N; ix++) {
            const x0 = -L + (2 * L * ix) / N;

            const sol = newtonND(
              ([x, y, z, l1, l2]) => {
                const gf = gradiente3D(problema.f, x, y, z);
                const gg1 = gradiente3D(problema.g1, x, y, z);
                const gg2 = gradiente3D(g2, x, y, z);
                return [
                  gf[0] - l1 * gg1[0] - l2 * gg2[0],
                  gf[1] - l1 * gg1[1] - l2 * gg2[1],
                  gf[2] - l1 * gg1[2] - l2 * gg2[2],
                  problema.g1(x, y, z),
                  g2(x, y, z)
                ];
              },
              [x0, y0, z0, 0.5, 0.5]
            );

            if (sol) {
              const rx = limpiarCero(sol[0]);
              const ry = limpiarCero(sol[1]);
              const rz = limpiarCero(sol[2]);
              if (
                Math.abs(rx) <= L * 1.1 &&
                Math.abs(ry) <= L * 1.1 &&
                Math.abs(rz) <= L * 1.1 &&
                !yaExiste(rx, ry, rz)
              ) {
                candidatos.push({
                  id: `lag2_${candidatos.length + 1}`,
                  x: rx,
                  y: ry,
                  z: rz,
                  valorF: problema.f(rx, ry, rz),
                  origen: 'curva_2_multiplicadores',
                  rol: 'CANDIDATO',
                  lambda1: sol[3],
                  lambda2: sol[4]
                });
              }
            }
          }
        }
      }
    }

    // 4. Frontera g1 = 0 activa (en superficie_1g, solida_3d, desigualdad_1g y desigualdad_2g con g2 <= 0)
    if (problema.tipo !== 'curva_2g') {
      const N = 5;
      for (let iz = 0; iz <= N; iz++) {
        const z0 = -L + (2 * L * iz) / N;
        for (let iy = 0; iy <= N; iy++) {
          const y0 = -L + (2 * L * iy) / N;
          for (let ix = 0; ix <= N; ix++) {
            const x0 = -L + (2 * L * ix) / N;

            const gf0 = gradiente3D(problema.f, x0, y0, z0);
            const gg0 = gradiente3D(problema.g1, x0, y0, z0);
            const ggNorm2 = gg0[0] * gg0[0] + gg0[1] * gg0[1] + gg0[2] * gg0[2];
            const lamInit =
              ggNorm2 > 1e-6
                ? (gf0[0] * gg0[0] + gf0[1] * gg0[1] + gf0[2] * gg0[2]) / ggNorm2
                : 0.5;

            const sol = newtonND(
              ([x, y, z, lam]) => {
                const gf = gradiente3D(problema.f, x, y, z);
                const gg = gradiente3D(problema.g1, x, y, z);
                return [
                  gf[0] - lam * gg[0],
                  gf[1] - lam * gg[1],
                  gf[2] - lam * gg[2],
                  problema.g1(x, y, z)
                ];
              },
              [x0, y0, z0, lamInit]
            );

            if (sol) {
              const rx = limpiarCero(sol[0]);
              const ry = limpiarCero(sol[1]);
              const rz = limpiarCero(sol[2]);
              const cumpleG2 = !esDosDesigualdades || !problema.g2 || problema.g2(rx, ry, rz) <= 1e-4;
              if (
                Math.abs(rx) <= L * 1.1 &&
                Math.abs(ry) <= L * 1.1 &&
                Math.abs(rz) <= L * 1.1 &&
                cumpleG2 &&
                !yaExiste(rx, ry, rz)
              ) {
                candidatos.push({
                  id: `lag1_${candidatos.length + 1}`,
                  x: rx,
                  y: ry,
                  z: rz,
                  valorF: problema.f(rx, ry, rz),
                  origen: 'superficie_lagrange',
                  rol: 'CANDIDATO',
                  lambda1: sol[3],
                  lambda2: esDosDesigualdades ? 0 : undefined
                });
              }
            }
          }
        }
      }
    }

    // 5. Frontera g2 = 0 activa por separado (solo en desigualdad_2g con g1 <= 0)
    if (esDosDesigualdades && problema.g2) {
      const g2 = problema.g2;
      const N = 5;
      for (let iz = 0; iz <= N; iz++) {
        const z0 = -L + (2 * L * iz) / N;
        for (let iy = 0; iy <= N; iy++) {
          const y0 = -L + (2 * L * iy) / N;
          for (let ix = 0; ix <= N; ix++) {
            const x0 = -L + (2 * L * ix) / N;

            const gf0 = gradiente3D(problema.f, x0, y0, z0);
            const gg0 = gradiente3D(g2, x0, y0, z0);
            const ggNorm2 = gg0[0] * gg0[0] + gg0[1] * gg0[1] + gg0[2] * gg0[2];
            const lamInit =
              ggNorm2 > 1e-6
                ? (gf0[0] * gg0[0] + gf0[1] * gg0[1] + gf0[2] * gg0[2]) / ggNorm2
                : 0.5;

            const sol = newtonND(
              ([x, y, z, lam2]) => {
                const gf = gradiente3D(problema.f, x, y, z);
                const gg = gradiente3D(g2, x, y, z);
                return [
                  gf[0] - lam2 * gg[0],
                  gf[1] - lam2 * gg[1],
                  gf[2] - lam2 * gg[2],
                  g2(x, y, z)
                ];
              },
              [x0, y0, z0, lamInit]
            );

            if (sol) {
              const rx = limpiarCero(sol[0]);
              const ry = limpiarCero(sol[1]);
              const rz = limpiarCero(sol[2]);
              const cumpleG1 = problema.g1(rx, ry, rz) <= 1e-4;
              if (
                Math.abs(rx) <= L * 1.1 &&
                Math.abs(ry) <= L * 1.1 &&
                Math.abs(rz) <= L * 1.1 &&
                cumpleG1 &&
                !yaExiste(rx, ry, rz)
              ) {
                candidatos.push({
                  id: `lagg2_${candidatos.length + 1}`,
                  x: rx,
                  y: ry,
                  z: rz,
                  valorF: problema.f(rx, ry, rz),
                  origen: 'superficie_g2',
                  rol: 'CANDIDATO',
                  lambda1: 0,
                  lambda2: sol[3]
                });
              }
            }
          }
        }
      }
    }
  }

  // Determinar Máximo y Mínimo Absoluto entre candidatos elegibles (descartando sillas interiores)
  const elegibles = candidatos.filter((c) => c.rol !== 'SILLA_INT');
  let maxAbsoluto: PuntoCritico3D | null = null;
  let minAbsoluto: PuntoCritico3D | null = null;

  if (elegibles.length > 0) {
    const maxVal = Math.max(...elegibles.map((c) => c.valorF));
    const minVal = Math.min(...elegibles.map((c) => c.valorF));

    for (const c of elegibles) {
      if (Math.abs(c.valorF - maxVal) < 1e-4) {
        c.rol = 'MAX_ABS';
        if (!maxAbsoluto) maxAbsoluto = c;
      } else if (Math.abs(c.valorF - minVal) < 1e-4) {
        c.rol = 'MIN_ABS';
        if (!minAbsoluto) minAbsoluto = c;
      }
    }
  }

  candidatos.sort((a, b) => b.valorF - a.valorF);

  let fMinBox = Infinity;
  let fMaxBox = -Infinity;
  const S = 10;
  for (let iz = 0; iz <= S; iz++) {
    const z = -L + (2 * L * iz) / S;
    for (let iy = 0; iy <= S; iy++) {
      const y = -L + (2 * L * iy) / S;
      for (let ix = 0; ix <= S; ix++) {
        const x = -L + (2 * L * ix) / S;
        const v = problema.f(x, y, z);
        if (Number.isFinite(v)) {
          if (v < fMinBox) fMinBox = v;
          if (v > fMaxBox) fMaxBox = v;
        }
      }
    }
  }

  return {
    problema,
    candidatos,
    maxAbsoluto,
    minAbsoluto,
    fMinBox: Number.isFinite(fMinBox) ? fMinBox : -2,
    fMaxBox: Number.isFinite(fMaxBox) ? fMaxBox : 2
  };
}

export function toThree3D(x: number, y: number, z: number): THREE.Vector3 {
  const [tx, ty, tz] = toThree([
    THREE.MathUtils.clamp(x, -DOMAIN_MAX, DOMAIN_MAX),
    THREE.MathUtils.clamp(y, -DOMAIN_MAX, DOMAIN_MAX),
    THREE.MathUtils.clamp(z, -DOMAIN_MAX, DOMAIN_MAX)
  ]);
  return new THREE.Vector3(tx, ty, tz);
}