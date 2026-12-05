import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, toThree } from '../implicitCsg/types';

export type LagrangePresetId =
  | 'disco_paraboloide'
  | 'elipse_silla'
  | 'cuadrado_vertices'
  | 'restriccion_lineal'
  | 'interseccion_fronteras'
  | 'personalizado';

export type TipoRegion = 'compacta_2d' | 'igualdad_1d';

export type TipoRegionCustom =
  | 'disco'
  | 'elipse'
  | 'rectangulo'
  | 'implicita_g'
  | 'interseccion_2g';

export interface ConfigProblemaPersonalizado {
  exprF: string;
  tipoRegion: TipoRegionCustom;
  radio: number;
  semiA: number;
  semiB: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  exprG: string;
  exprG2: string;
}

export type OrigenCandidato =
  | 'interior'
  | 'frontera_lagrange'
  | 'vertice'
  | 'interseccion_fronteras'
  | 'extremo_intervalo';

export type RolExtremo =
  | 'MAX_ABS'
  | 'MIN_ABS'
  | 'SILLA_INT'
  | 'LOCAL_INT'
  | 'CANDIDATO';

export interface PuntoCriticoOptimizacion {
  id: string;
  x: number;
  y: number;
  z: number;
  origen: OrigenCandidato;
  rol: RolExtremo;
  etiqueta: string;
  tParam?: number;
  lambda?: number;
  residuoLagrange?: number;
  hessianaInfo?: string;
}

export interface EstadoParametroFrontera {
  t: number;
  x: number;
  y: number;
  z: number;
  gradF: [number, number];
  gradG: [number, number];
  tangenteGamma: [number, number];
  lambdaProyectado: number;
  residuoColinealidad: number;
  esTangente: boolean;
  punto3DThree: THREE.Vector3;
  puntoFloorThree: THREE.Vector3;
}

export interface DefinicionProblemaLagrange {
  id: LagrangePresetId;
  titulo: string;
  tipo: TipoRegion;
  latexObjetivo: string;
  latexRestriccion: string;
  latexParametrizacion: string;
  notaPedagogica: string;
  f: (x: number, y: number) => number;
  g: (x: number, y: number) => number;
  gamma: (t: number) => [number, number];
  tEspeciales: number[];
  tIntersecciones?: number[];
  boxXY: number;
}

export interface ResultadoOptimizacionCompleto {
  problema: DefinicionProblemaLagrange;
  candidatos: PuntoCriticoOptimizacion[];
  maxAbsoluto: PuntoCriticoOptimizacion | null;
  minAbsoluto: PuntoCriticoOptimizacion | null;
  zMinSuperficie: number;
  zMaxSuperficie: number;
}

// Ángulos exactos de corte entre x^2 + y^2 = 1.44 (R = 1.2) y x + y = 0.8:
// x + y = 0.8 => r cos(θ - π/4) = 0.8 / √2 => θ = π/4 ± arccos(0.8 / (1.2√2))
const R_CASO5 = 1.2;
const THETA_MID_CASO5 = Math.PI / 4;
const DELTA_THETA_CASO5 = Math.acos(0.8 / (R_CASO5 * Math.SQRT2));
const THETA_A_CASO5 = THETA_MID_CASO5 + DELTA_THETA_CASO5; // Corte superior-izquierdo
const THETA_B_CASO5 = THETA_MID_CASO5 - DELTA_THETA_CASO5 + 2 * Math.PI; // Corte inferior-derecho
const P_A_CASO5: [number, number] = [
  R_CASO5 * Math.cos(THETA_A_CASO5),
  R_CASO5 * Math.sin(THETA_A_CASO5)
];
const P_B_CASO5: [number, number] = [
  R_CASO5 * Math.cos(THETA_B_CASO5),
  R_CASO5 * Math.sin(THETA_B_CASO5)
];

export const PROBLEMAS_LAGRANGE: Record<
  Exclude<LagrangePresetId, 'personalizado'>,
  DefinicionProblemaLagrange
> = {
  disco_paraboloide: {
    id: 'disco_paraboloide',
    titulo: '1. Disco unidad: mínimo interior y máximos en frontera',
    tipo: 'compacta_2d',
    latexObjetivo: 'f(x, y) = x^2 + 2y^2 - x',
    latexRestriccion: 'D = \\{(x, y) \\in \\mathbb{R}^2 : x^2 + y^2 \\le 1\\}',
    latexParametrizacion: '\\gamma(t) = (\\cos 2\\pi t,\\; \\sin 2\\pi t), \\quad t \\in [0, 1]',
    notaPedagogica:
      'El punto crítico interior (1/2, 0) es el mínimo absoluto, mientras que los máximos absolutos aparecen en la frontera por tangencia ∇f = λ∇g en (-1/2, ±√3/2) con λ = 2.',
    f: (x, y) => x * x + 2 * y * y - x,
    g: (x, y) => x * x + y * y - 1,
    gamma: (t) => {
      const theta = 2 * Math.PI * t;
      return [Math.cos(theta), Math.sin(theta)];
    },
    tEspeciales: [],
    boxXY: 1.45
  },

  elipse_silla: {
    id: 'elipse_silla',
    titulo: '2. Silla de montar sobre elipse (crítico interior descartado)',
    tipo: 'compacta_2d',
    latexObjetivo: 'f(x, y) = x^2 - y^2',
    latexRestriccion: 'D = \\left\\{(x, y) : \\frac{x^2}{2.25} + y^2 \\le 1\\right\\}',
    latexParametrizacion: '\\gamma(t) = (1.5\\cos 2\\pi t,\\; \\sin 2\\pi t), \\quad t \\in [0, 1]',
    notaPedagogica:
      'En (0,0) se anula ∇f = 0, pero su Hessiana es indefinida (punto de silla). Los extremos absolutos se alcanzan necesariamente en la frontera elíptica.',
    f: (x, y) => x * x - y * y,
    g: (x, y) => (x * x) / 2.25 + y * y - 1,
    gamma: (t) => {
      const theta = 2 * Math.PI * t;
      return [1.5 * Math.cos(theta), Math.sin(theta)];
    },
    tEspeciales: [],
    boxXY: 1.85
  },

  cuadrado_vertices: {
    id: 'cuadrado_vertices',
    titulo: '3. Cuadrado compacto: extremos en los vértices',
    tipo: 'compacta_2d',
    latexObjetivo: 'f(x, y) = x y - x - y + 0.5',
    latexRestriccion: 'D = [-1.2,\\; 1.2] \\times [-1.2,\\; 1.2]',
    latexParametrizacion: '\\partial D \\text{ parametrizada en 4 tramos } (t \\in [0, 1])',
    notaPedagogica:
      'El crítico interior (1, 1) es un punto de silla. Al parametrizar los 4 lados y evaluar las esquinas donde ∇g no existe, el máximo absoluto cae en (-1.2, -1.2).',
    f: (x, y) => x * y - x - y + 0.5,
    g: (x, y) => Math.max(Math.abs(x), Math.abs(y)) - 1.2,
    gamma: (t) => {
      const L = 1.2;
      const u = ((t % 1) + 1) % 1;
      const seg = u * 4;
      if (seg < 1) return [-L + 2 * L * seg, -L];
      if (seg < 2) return [L, -L + 2 * L * (seg - 1)];
      if (seg < 3) return [L - 2 * L * (seg - 2), L];
      return [-L, L - 2 * L * (seg - 3)];
    },
    tEspeciales: [0, 0.25, 0.5, 0.75],
    boxXY: 1.65
  },

  restriccion_lineal: {
    id: 'restriccion_lineal',
    titulo: '4. Lagrange puro: distancia mínima a una recta',
    tipo: 'igualdad_1d',
    latexObjetivo: 'f(x, y) = 0.65(x^2 + y^2)',
    latexRestriccion: 'g(x, y) = x + 2y - 1.8 = 0',
    latexParametrizacion: '\\gamma(t) = (-1.6 + 3.2t,\\; 1.7 - 1.6t), \\quad t \\in [0, 1]',
    notaPedagogica:
      'Problema de igualdad pura: buscamos la circunferencia de nivel f(x,y)=c tangente a la recta x + 2y = 1.8. En el mínimo (0.36, 0.72), ∇f y ∇g son exactamente colineales.',
    f: (x, y) => 0.65 * (x * x + y * y),
    g: (x, y) => x + 2 * y - 1.8,
    gamma: (t) => {
      const x = -1.6 + 3.2 * t;
      const y = (1.8 - x) / 2;
      return [x, y];
    },
    tEspeciales: [0, 1],
    boxXY: 1.8
  },

  interseccion_fronteras: {
    id: 'interseccion_fronteras',
    titulo: '5. Dos fronteras: intersección de disco y semiplano',
    tipo: 'compacta_2d',
    latexObjetivo: 'f(x, y) = x - 1.3y + 0.35(x^2 + y^2)',
    latexRestriccion:
      'D = \\{(x, y) : g_1(x, y) = x^2 + y^2 - 1.44 \\le 0,\\; g_2(x, y) = x + y - 0.8 \\le 0\\}',
    latexParametrizacion:
      '\\partial D = \\text{arco } (g_1 = 0, g_2 \\le 0) \\cup \\text{cuerda } (g_2 = 0, g_1 \\le 0)',
    notaPedagogica:
      'Cuando el dominio está acotado por dos restricciones (g₁ ≤ 0 y g₂ ≤ 0), los puntos donde se cortan ambas fronteras (g₁ = 0 y g₂ = 0) forman esquinas donde no hay un único gradiente normal: pasan obligatoriamente a ser candidatos a extremos.',
    f: (x, y) => x - 1.3 * y + 0.35 * (x * x + y * y),
    g: (x, y) => Math.max(x * x + y * y - R_CASO5 * R_CASO5, x + y - 0.8),
    gamma: (t) => {
      const u = ((t % 1) + 1) % 1;
      // t in [0, 0.65]: arco circular desde P_A hasta P_B
      if (u <= 0.65) {
        const s = u / 0.65;
        const theta = THETA_A_CASO5 + s * (THETA_B_CASO5 - THETA_A_CASO5);
        return [R_CASO5 * Math.cos(theta), R_CASO5 * Math.sin(theta)];
      }
      // t in (0.65, 1]: segmento recto desde P_B de vuelta a P_A
      const s = (u - 0.65) / 0.35;
      return [
        P_B_CASO5[0] + s * (P_A_CASO5[0] - P_B_CASO5[0]),
        P_B_CASO5[1] + s * (P_A_CASO5[1] - P_B_CASO5[1])
      ];
    },
    tEspeciales: [0, 0.65],
    tIntersecciones: [0, 0.65],
    boxXY: 1.55
  }
};

export function compilarExpresion2D(
  rawInput: string,
  permitirIgualdad = false
): {
  ok: boolean;
  fn?: (x: number, y: number) => number;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'La expresión no puede estar vacía.' };
  }

  const parts = trimmed.split('=');
  if (parts.length > 2) {
    return { ok: false, error: 'Solo se permite un signo "=" en la ecuación.' };
  }
  if (parts.length === 2 && !permitirIgualdad) {
    return { ok: false, error: 'Escribe solo la expresión de f(x, y), sin "=".' };
  }

  const exprRaw = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : trimmed;

  const jsExpr = exprRaw
    .replace(/\^/g, '**')
    .replace(/(\d)([a-zA-Z(])/g, '$1*$2')
    .replace(/\)(\d|[a-zA-Z(])/g, ')*$1')
    .replace(/\b(x|y)\s*(x|y)\b/g, '$1*$2')
    .replace(/\bxy\b/g, 'x*y')
    .replace(/\byx\b/g, 'y*x');

  const allowedIds = new Set([
    'x', 'y',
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
        error: `Símbolo no reconocido: "${tok}". Usa variables x, y y funciones estándar.`
      };
    }
  }

  try {
    const compiled = new Function(
      'x',
      'y',
      `
      const { sin, cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh, exp, log, sqrt, cbrt, abs, pow, min, max, PI, E } = Math;
      const pi = PI, e = E;
      return (${jsExpr});
      `
    ) as (x: number, y: number) => number;

    const testVal = compiled(0.35, -0.45);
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

/**
 * Encuentra todas las soluciones de g1(x, y) = 0 y g2(x, y) = 0 dentro de [-box, box]^2
 * mediante Newton-Raphson 2D multi-semilla.
 */
export function encontrarInterseccionesFronteras(
  g1: (x: number, y: number) => number,
  g2: (x: number, y: number) => number,
  box: number
): [number, number][] {
  const raices: [number, number][] = [];
  const N = 12;

  for (let iy = 0; iy <= N; iy++) {
    const y0 = -box + (2 * box * iy) / N;
    for (let ix = 0; ix <= N; ix++) {
      const x0 = -box + (2 * box * ix) / N;

      let x = x0;
      let y = y0;
      let ok = false;

      for (let iter = 0; iter < 25; iter++) {
        const f1 = g1(x, y);
        const f2 = g2(x, y);
        if (Math.hypot(f1, f2) < 1e-9) {
          ok = true;
          break;
        }

        const [g1x, g1y] = gradiente2D(g1, x, y);
        const [g2x, g2y] = gradiente2D(g2, x, y);
        const det = g1x * g2y - g1y * g2x;
        if (Math.abs(det) < 1e-10) break;

        const dx = -(f1 * g2y - f2 * g1y) / det;
        const dy = -(-f1 * g2x + f2 * g1x) / det;
        x += dx;
        y += dy;

        if (Math.abs(x) > box * 1.15 || Math.abs(y) > box * 1.15) break;
      }

      if (ok && Math.abs(x) <= box && Math.abs(y) <= box) {
        const rx = Math.abs(x) < 1e-7 ? 0 : x;
        const ry = Math.abs(y) < 1e-7 ? 0 : y;
        if (!raices.some(([px, py]) => Math.hypot(px - rx, py - ry) < 2e-2)) {
          raices.push([rx, ry]);
        }
      }
    }
  }

  return raices;
}

function parametrizarCurvaImplicita2D(
  g: (x: number, y: number) => number,
  box: number,
  interseccionesObjetivo: [number, number][] = []
): {
  ok: boolean;
  gamma?: (t: number) => [number, number];
  cerrada?: boolean;
  tIntersecciones?: number[];
  error?: string;
} {
  const N = 128;
  const step = (2 * box) / N;
  const grid = new Float32Array((N + 1) * (N + 1));

  for (let iy = 0; iy <= N; iy++) {
    const y = -box + iy * step;
    for (let ix = 0; ix <= N; ix++) {
      const x = -box + ix * step;
      grid[iy * (N + 1) + ix] = g(x, y);
    }
  }

  type Seg2D = [[number, number], [number, number]];
  const segments: Seg2D[] = [];

  const interp = (
    x1: number,
    y1: number,
    v1: number,
    x2: number,
    y2: number,
    v2: number
  ): [number, number] => {
    const denom = v1 - v2;
    const t = Math.abs(denom) > 1e-12 ? v1 / denom : 0.5;
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
  };

  for (let iy = 0; iy < N; iy++) {
    const y0 = -box + iy * step;
    const y1 = y0 + step;
    for (let ix = 0; ix < N; ix++) {
      const x0 = -box + ix * step;
      const x1 = x0 + step;

      const v00 = grid[iy * (N + 1) + ix];
      const v10 = grid[iy * (N + 1) + ix + 1];
      const v11 = grid[(iy + 1) * (N + 1) + ix + 1];
      const v01 = grid[(iy + 1) * (N + 1) + ix];

      const s0 = v00 >= 0;
      const s1 = v10 >= 0;
      const s2 = v11 >= 0;
      const s3 = v01 >= 0;

      if (s0 === s1 && s1 === s2 && s2 === s3) continue;

      const pts: [number, number][] = [];
      if (s0 !== s1) pts.push(interp(x0, y0, v00, x1, y0, v10));
      if (s1 !== s2) pts.push(interp(x1, y0, v10, x1, y1, v11));
      if (s2 !== s3) pts.push(interp(x1, y1, v11, x0, y1, v01));
      if (s3 !== s0) pts.push(interp(x0, y1, v01, x0, y0, v00));

      if (pts.length >= 2) {
        segments.push([pts[0], pts[1]]);
        if (pts.length === 4) {
          segments.push([pts[2], pts[3]]);
        }
      }
    }
  }

  if (segments.length < 3) {
    return {
      ok: false,
      error: `No se encontró la frontera g(x, y) = 0 dentro de [-${box.toFixed(1)}, ${box.toFixed(1)}]².`
    };
  }

  const used = new Uint8Array(segments.length);
  const tol = step * 0.85;
  const chains: [number, number][][] = [];

  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const ch: [number, number][] = [segments[startIdx][0], segments[startIdx][1]];

    let extended = true;
    while (extended) {
      extended = false;
      const head = ch[0];
      const tail = ch[ch.length - 1];

      for (let i = 0; i < segments.length; i++) {
        if (used[i]) continue;
        const [a, b] = segments[i];

        if (Math.hypot(a[0] - tail[0], a[1] - tail[1]) < tol) {
          ch.push(b);
          used[i] = 1;
          extended = true;
        } else if (Math.hypot(b[0] - tail[0], b[1] - tail[1]) < tol) {
          ch.push(a);
          used[i] = 1;
          extended = true;
        } else if (Math.hypot(b[0] - head[0], b[1] - head[1]) < tol) {
          ch.unshift(a);
          used[i] = 1;
          extended = true;
        } else if (Math.hypot(a[0] - head[0], a[1] - head[1]) < tol) {
          ch.unshift(b);
          used[i] = 1;
          extended = true;
        }
      }
    }
    chains.push(ch);
  }

  // Filtrar cadenas válidas (descartar micro-artefactos aislados de 1-2 segmentos)
  const validChains = chains.filter((ch) => ch.length >= 4);
  if (validChains.length === 0) {
    return {
      ok: false,
      error: `La frontera g(x, y) = 0 es demasiado pequeña o degenerada en [-${box.toFixed(1)}, ${box.toFixed(1)}]².`
    };
  }

  // Ordenar por longitud de arco para priorizar la frontera principal
  validChains.sort((a, b) => b.length - a.length);

  // Construir tramos individuales (sin unir ramas desconectadas con segmentos rectos falsos)
  type BranchData = {
    pts: [number, number][];
    cumLen: number[];
    len: number;
    closed: boolean;
  };

  const branches: BranchData[] = validChains.map((raw) => {
    const pts = [...raw];
    const closed =
      Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <
      tol * 1.6;
    if (closed) {
      pts.push([pts[0][0], pts[0][1]]);
    }
    const cumLen: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      cumLen.push(cumLen[i - 1] + d);
    }
    return {
      pts,
      cumLen,
      len: cumLen[cumLen.length - 1] || 1,
      closed
    };
  });

  const totalLen = branches.reduce((acc, b) => acc + b.len, 0) || 1;
  const branchOffsets: number[] = [];
  let accum = 0;
  for (const b of branches) {
    branchOffsets.push(accum);
    accum += b.len;
  }

  // Localizar parámetros t correspondientes a las intersecciones g1 = 0 ∩ g2 = 0
  const tIntersecciones: number[] = [];
  for (const [ix, iy] of interseccionesObjetivo) {
    let bestT = 0;
    let bestDist = Infinity;
    for (let bIdx = 0; bIdx < branches.length; bIdx++) {
      const br = branches[bIdx];
      for (let i = 0; i < br.pts.length; i++) {
        const d = Math.hypot(br.pts[i][0] - ix, br.pts[i][1] - iy);
        if (d < bestDist) {
          bestDist = d;
          bestT = (branchOffsets[bIdx] + br.cumLen[i]) / totalLen;
        }
      }
    }
    if (bestDist < step * 2.5) {
      if (!tIntersecciones.some((tPrev) => Math.abs(tPrev - bestT) < 1e-2)) {
        tIntersecciones.push(bestT);
      }
    }
  }

  // Si hay múltiples ramas disjuntas, incluir los cortes de parámetro entre ramas como tEspeciales
  if (branches.length > 1) {
    for (let bIdx = 1; bIdx < branches.length; bIdx++) {
      const tCut = branchOffsets[bIdx] / totalLen;
      if (!tIntersecciones.some((tPrev) => Math.abs(tPrev - tCut) < 1e-2)) {
        tIntersecciones.push(tCut);
      }
    }
  }

  const gamma = (t: number): [number, number] => {
    const uGlobal = THREE.MathUtils.clamp(t, 0, 1) * totalLen;
    let bIdx = 0;
    while (bIdx < branches.length - 1 && branchOffsets[bIdx + 1] <= uGlobal) {
      bIdx++;
    }
    const br = branches[bIdx];
    const u = THREE.MathUtils.clamp(uGlobal - branchOffsets[bIdx], 0, br.len);
    let idx = 1;
    while (idx < br.cumLen.length - 1 && br.cumLen[idx] < u) idx++;
    const l0 = br.cumLen[idx - 1];
    const l1 = br.cumLen[idx];
    const alpha = l1 > l0 ? (u - l0) / (l1 - l0) : 0;
    const x = br.pts[idx - 1][0] + alpha * (br.pts[idx][0] - br.pts[idx - 1][0]);
    const y = br.pts[idx - 1][1] + alpha * (br.pts[idx][1] - br.pts[idx - 1][1]);
    return [x, y];
  };

  const allClosed = branches.every((b) => b.closed);
  return { ok: true, gamma, cerrada: allClosed, tIntersecciones };
}

export function construirProblemaPersonalizado(
  cfg: ConfigProblemaPersonalizado
): {
  ok: boolean;
  problema?: DefinicionProblemaLagrange;
  error?: string;
} {
  const compF = compilarExpresion2D(cfg.exprF, false);
  if (!compF.ok || !compF.fn) {
    return { ok: false, error: `En f(x, y): ${compF.error}` };
  }
  const f = compF.fn;

  if (cfg.tipoRegion === 'disco') {
    const R = Math.max(0.2, Math.min(2.2, cfg.radio || 1));
    return {
      ok: true,
      problema: {
        id: 'personalizado',
        titulo: 'Personalizado',
        tipo: 'compacta_2d',
        latexObjetivo: `f(x, y) = ${cfg.exprF}`,
        latexRestriccion: `D : x^2 + y^2 \\le ${R.toFixed(2)}^2`,
        latexParametrizacion: `\\gamma(t) = (${R.toFixed(2)}\\cos 2\\pi t,\\; ${R.toFixed(2)}\\sin 2\\pi t)`,
        notaPedagogica:
          'Modo personalizado sobre disco compacto: se evalúan críticos interiores (∇f = 0) y extremos de f(γ(t)) donde ∇f = λ∇g.',
        f,
        g: (x, y) => x * x + y * y - R * R,
        gamma: (t) => [R * Math.cos(2 * Math.PI * t), R * Math.sin(2 * Math.PI * t)],
        tEspeciales: [],
        boxXY: Math.min(DOMAIN_MAX * 0.92, R * 1.35)
      }
    };
  }

  if (cfg.tipoRegion === 'elipse') {
    const a = Math.max(0.2, Math.min(2.2, cfg.semiA || 1.5));
    const b = Math.max(0.2, Math.min(2.2, cfg.semiB || 1.0));
    return {
      ok: true,
      problema: {
        id: 'personalizado',
        titulo: 'Personalizado',
        tipo: 'compacta_2d',
        latexObjetivo: `f(x, y) = ${cfg.exprF}`,
        latexRestriccion: `D : \\frac{x^2}{${a.toFixed(2)}^2} + \\frac{y^2}{${b.toFixed(2)}^2} \\le 1`,
        latexParametrizacion: `\\gamma(t) = (${a.toFixed(2)}\\cos 2\\pi t,\\; ${b.toFixed(2)}\\sin 2\\pi t)`,
        notaPedagogica:
          'Modo personalizado sobre elipse compacta: se combinan críticos interiores y condición de tangencia ∇f = λ∇g sobre la elipse.',
        f,
        g: (x, y) => (x * x) / (a * a) + (y * y) / (b * b) - 1,
        gamma: (t) => [a * Math.cos(2 * Math.PI * t), b * Math.sin(2 * Math.PI * t)],
        tEspeciales: [],
        boxXY: Math.min(DOMAIN_MAX * 0.92, Math.max(a, b) * 1.3)
      }
    };
  }

  if (cfg.tipoRegion === 'rectangulo') {
    const x0 = Math.min(cfg.xMin, cfg.xMax - 0.1);
    const x1 = Math.max(cfg.xMax, x0 + 0.1);
    const y0 = Math.min(cfg.yMin, cfg.yMax - 0.1);
    const y1 = Math.max(cfg.yMax, y0 + 0.1);
    const cx = 0.5 * (x0 + x1);
    const cy = 0.5 * (y0 + y1);
    const hx = 0.5 * (x1 - x0);
    const hy = 0.5 * (y1 - y0);
    const maxCoord = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1));

    return {
      ok: true,
      problema: {
        id: 'personalizado',
        titulo: 'Personalizado',
        tipo: 'compacta_2d',
        latexObjetivo: `f(x, y) = ${cfg.exprF}`,
        latexRestriccion: `D = [${x0.toFixed(2)}, ${x1.toFixed(2)}] \\times [${y0.toFixed(2)}, ${y1.toFixed(2)}]`,
        latexParametrizacion: '\\partial D \\text{ en 4 lados + 4 vértices}',
        notaPedagogica:
          'Modo personalizado sobre rectángulo: además del interior y los 4 lados parametrizados, los 4 vértices se incluyen automáticamente como candidatos obligatorios.',
        f,
        g: (x, y) => Math.max(Math.abs(x - cx) / hx, Math.abs(y - cy) / hy) - 1,
        gamma: (t) => {
          const u = ((t % 1) + 1) % 1;
          const seg = u * 4;
          if (seg < 1) return [x0 + (x1 - x0) * seg, y0];
          if (seg < 2) return [x1, y0 + (y1 - y0) * (seg - 1)];
          if (seg < 3) return [x1 - (x1 - x0) * (seg - 2), y1];
          return [x0, y1 - (y1 - y0) * (seg - 3)];
        },
        tEspeciales: [0, 0.25, 0.5, 0.75],
        boxXY: Math.min(DOMAIN_MAX * 0.92, Math.max(1.2, maxCoord * 1.25))
      }
    };
  }

  if (cfg.tipoRegion === 'interseccion_2g') {
    const compG1 = compilarExpresion2D(cfg.exprG, true);
    if (!compG1.ok || !compG1.fn) {
      return { ok: false, error: `En g₁(x, y) ≤ 0: ${compG1.error}` };
    }
    const compG2 = compilarExpresion2D(cfg.exprG2, true);
    if (!compG2.ok || !compG2.fn) {
      return { ok: false, error: `En g₂(x, y) ≤ 0: ${compG2.error}` };
    }

    const g1 = compG1.fn;
    const g2 = compG2.fn;
    const gComb = (x: number, y: number) => Math.max(g1(x, y), g2(x, y));
    const box = 1.85;

    const intersecciones = encontrarInterseccionesFronteras(g1, g2, box);
    const param = parametrizarCurvaImplicita2D(gComb, box, intersecciones);
    if (!param.ok || !param.gamma) {
      return {
        ok: false,
        error:
          param.error ??
          'No se encontró frontera válida para la intersección g₁(x,y) ≤ 0 y g₂(x,y) ≤ 0.'
      };
    }

    const tInter = param.tIntersecciones ?? [];
    const tEsp = param.cerrada ? [...tInter] : Array.from(new Set([0, 1, ...tInter]));

    return {
      ok: true,
      problema: {
        id: 'personalizado',
        titulo: 'Personalizado (2 fronteras)',
        tipo: 'compacta_2d',
        latexObjetivo: `f(x, y) = ${cfg.exprF}`,
        latexRestriccion: `g_1: ${cfg.exprG} \\le 0, \\quad g_2: ${cfg.exprG2} \\le 0`,
        latexParametrizacion:
          '\\partial(D_1 \\cap D_2) \\text{ con puntos de corte } g_1 = g_2 = 0',
        notaPedagogica:
          'Intersección de dos restricciones (g₁ ≤ 0 y g₂ ≤ 0): los puntos donde ambas fronteras se cortan (g₁ = 0 y g₂ = 0) se incorporan automáticamente como candidatos a extremo.',
        f,
        g: gComb,
        gamma: param.gamma,
        tEspeciales: tEsp,
        tIntersecciones: tInter,
        boxXY: box
      }
    };
  }

  const compG = compilarExpresion2D(cfg.exprG, true);
  if (!compG.ok || !compG.fn) {
    return { ok: false, error: `En g(x, y) = 0: ${compG.error}` };
  }
  const g = compG.fn;
  const box = 1.85;
  const param = parametrizarCurvaImplicita2D(g, box);
  if (!param.ok || !param.gamma) {
    return { ok: false, error: param.error };
  }

  return {
    ok: true,
    problema: {
      id: 'personalizado',
      titulo: 'Personalizado',
      tipo: 'igualdad_1d',
      latexObjetivo: `f(x, y) = ${cfg.exprF}`,
      latexRestriccion: `g(x, y) : ${cfg.exprG.includes('=') ? cfg.exprG : `${cfg.exprG} = 0`}`,
      latexParametrizacion: '\\gamma(t) \\text{ parametrizada por longitud de arco } (t \\in [0, 1])',
      notaPedagogica:
        'Multiplicadores de Lagrange sobre restricción implícita libre g(x,y)=0: la curva se extrae numéricamente y se buscan los puntos donde ∇f y ∇g son colineales.',
      f,
      g,
      gamma: param.gamma,
      tEspeciales: param.cerrada ? [] : [0, 1],
      boxXY: box
    }
  };
}

export function gradiente2D(
  fn: (x: number, y: number) => number,
  x: number,
  y: number,
  h = 1e-4
): [number, number] {
  const inv12h = 1 / (12 * h);
  const gx =
    (-fn(x + 2 * h, y) + 8 * fn(x + h, y) - 8 * fn(x - h, y) + fn(x - 2 * h, y)) * inv12h;
  const gy =
    (-fn(x, y + 2 * h) + 8 * fn(x, y + h) - 8 * fn(x, y - h) + fn(x, y - 2 * h)) * inv12h;
  return [gx, gy];
}

export function hessiana2D(
  fn: (x: number, y: number) => number,
  x: number,
  y: number,
  h = 1e-3
): { fxx: number; fyy: number; fxy: number; det: number } {
  const f0 = fn(x, y);
  const fxx = (fn(x + h, y) - 2 * f0 + fn(x - h, y)) / (h * h);
  const fyy = (fn(x, y + h) - 2 * f0 + fn(x, y - h)) / (h * h);
  const fxy =
    (fn(x + h, y + h) - fn(x + h, y - h) - fn(x - h, y + h) + fn(x - h, y - h)) / (4 * h * h);
  return { fxx, fyy, fxy, det: fxx * fyy - fxy * fxy };
}

function goldenSection1D(
  phi: (t: number) => number,
  a: number,
  b: number,
  buscarMaximo: boolean,
  iters = 48
): number {
  const invPhi = (Math.sqrt(5) - 1) / 2;
  let x1 = b - invPhi * (b - a);
  let x2 = a + invPhi * (b - a);
  let f1 = phi(x1);
  let f2 = phi(x2);

  for (let i = 0; i < iters; i++) {
    const cond = buscarMaximo ? f1 > f2 : f1 < f2;
    if (cond) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - invPhi * (b - a);
      f1 = phi(x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + invPhi * (b - a);
      f2 = phi(x2);
    }
  }
  return 0.5 * (a + b);
}

export function calcularMultiplicadorLagrange(
  problema: DefinicionProblemaLagrange,
  x: number,
  y: number
): {
  gradF: [number, number];
  gradG: [number, number];
  lambda: number;
  residuo: number;
} {
  const gradF = gradiente2D(problema.f, x, y);
  const gradG = gradiente2D(problema.g, x, y);
  const gNorm2 = gradG[0] * gradG[0] + gradG[1] * gradG[1];

  if (gNorm2 < 1e-10) {
    return {
      gradF,
      gradG,
      lambda: Number.NaN,
      residuo: Math.hypot(gradF[0], gradF[1])
    };
  }

  const dot = gradF[0] * gradG[0] + gradF[1] * gradG[1];
  const lambda = dot / gNorm2;
  const rx = gradF[0] - lambda * gradG[0];
  const ry = gradF[1] - lambda * gradG[1];
  const residuo = Math.hypot(rx, ry);

  return { gradF, gradG, lambda, residuo };
}

export function resolverProblemaOptimizacion(
  problema: DefinicionProblemaLagrange
): ResultadoOptimizacionCompleto {
  const candidatos: PuntoCriticoOptimizacion[] = [];
  const L = problema.boxXY;

  const yaExisteCerca = (x: number, y: number, tol = 2.5e-2): boolean =>
    candidatos.some((c) => Math.hypot(c.x - x, c.y - y) < tol);

  if (problema.tipo === 'compacta_2d') {
    const gridN = 9;
    for (let iy = 0; iy <= gridN; iy++) {
      const y0 = -L + (2 * L * iy) / gridN;
      for (let ix = 0; ix <= gridN; ix++) {
        const x0 = -L + (2 * L * ix) / gridN;
        if (problema.g(x0, y0) >= -1e-3) continue;

        let x = x0;
        let y = y0;
        let convergio = false;

        for (let iter = 0; iter < 25; iter++) {
          const [gx, gy] = gradiente2D(problema.f, x, y);
          if (Math.hypot(gx, gy) < 1e-9) {
            convergio = true;
            break;
          }
          const { fxx, fyy, fxy, det } = hessiana2D(problema.f, x, y);
          if (Math.abs(det) < 1e-10) break;

          const dx = -(fyy * gx - fxy * gy) / det;
          const dy = -(-fxy * gx + fxx * gy) / det;
          x += dx;
          y += dy;

          if (Math.abs(x) > L * 1.2 || Math.abs(y) > L * 1.2) break;
        }

        if (convergio && problema.g(x, y) < -1e-4 && !yaExisteCerca(x, y)) {
          const rx = Math.abs(x) < 1e-7 ? 0 : x;
          const ry = Math.abs(y) < 1e-7 ? 0 : y;
          const zVal = problema.f(rx, ry);
          const { fxx, det } = hessiana2D(problema.f, rx, ry);

          let hessianaInfo = 'Degenerado (det H ≈ 0)';
          let rol: RolExtremo = 'LOCAL_INT';
          if (det > 1e-5 && fxx > 0) {
            hessianaInfo = 'Mínimo local (det H > 0, fxx > 0)';
          } else if (det > 1e-5 && fxx < 0) {
            hessianaInfo = 'Máximo local (det H > 0, fxx < 0)';
          } else if (det < -1e-5) {
            hessianaInfo = 'Punto de silla (det H < 0)';
            rol = 'SILLA_INT';
          }

          candidatos.push({
            id: `int_${candidatos.length + 1}`,
            x: rx,
            y: ry,
            z: zVal,
            origen: 'interior',
            rol,
            etiqueta: `Interior (${rx.toFixed(2)}, ${ry.toFixed(2)})`,
            hessianaInfo
          });
        }
      }
    }
  }

  const tInterSet = problema.tIntersecciones ?? [];
  const esTInterseccion = (t: number): boolean =>
    tInterSet.some((ti) => Math.abs(ti - t) < 1e-3);

  for (const tEsp of problema.tEspeciales) {
    const [vx, vy] = problema.gamma(tEsp);
    const rx = Math.abs(vx) < 1e-7 ? 0 : vx;
    const ry = Math.abs(vy) < 1e-7 ? 0 : vy;
    if (!yaExisteCerca(rx, ry)) {
      const esInter = esTInterseccion(tEsp);
      const esVertice = problema.tipo === 'compacta_2d' && !esInter;
      const origen: OrigenCandidato = esInter
        ? 'interseccion_fronteras'
        : esVertice
          ? 'vertice'
          : 'extremo_intervalo';
      const etiqueta = esInter
        ? `Cruce fronteras (${rx.toFixed(2)}, ${ry.toFixed(2)})`
        : esVertice
          ? `Vértice (${rx.toFixed(2)}, ${ry.toFixed(2)})`
          : `Borde tramo (${rx.toFixed(2)}, ${ry.toFixed(2)})`;

      candidatos.push({
        id: `esp_${candidatos.length + 1}`,
        x: rx,
        y: ry,
        z: problema.f(rx, ry),
        origen,
        rol: 'CANDIDATO',
        etiqueta,
        tParam: tEsp
      });
    }
  }

  const samples = 480;
  const ts: number[] = [];
  const vals: number[] = [];
  const phi = (t: number): number => {
    const [x, y] = problema.gamma(t);
    return problema.f(x, y);
  };

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    ts.push(t);
    vals.push(phi(t));
  }

  const esPeriodica = problema.tEspeciales.length === 0;
  const iStart = esPeriodica ? 0 : 1;
  const iEnd = samples - 1;

  for (let i = iStart; i <= iEnd; i++) {
    const tCurr = ts[i];
    // Evitar duplicar puntos angulosos / intersecciones ya añadidos
    if (problema.tEspeciales.some((te) => Math.abs(te - tCurr) < 1.8 / samples)) {
      continue;
    }

    const iPrev = i === 0 ? samples - 1 : i - 1;
    const iNext = i === samples ? 1 : i + 1;
    const vPrev = vals[iPrev];
    const vCurr = vals[i];
    const vNext = vals[iNext];

    const esMaxLocal = vCurr >= vPrev && vCurr >= vNext && (vCurr > vPrev || vCurr > vNext);
    const esMinLocal = vCurr <= vPrev && vCurr <= vNext && (vCurr < vPrev || vCurr < vNext);

    if (esMaxLocal || esMinLocal) {
      const a = Math.max(0, ts[i] - 1.5 / samples);
      const b = Math.min(1, ts[i] + 1.5 / samples);
      const tOpt = goldenSection1D(phi, a, b, esMaxLocal);
      const [bx, by] = problema.gamma(tOpt);
      const rx = Math.abs(bx) < 1e-7 ? 0 : bx;
      const ry = Math.abs(by) < 1e-7 ? 0 : by;

      if (!yaExisteCerca(rx, ry, 2e-2)) {
        const { lambda, residuo } = calcularMultiplicadorLagrange(problema, rx, ry);
        candidatos.push({
          id: `lag_${candidatos.length + 1}`,
          x: rx,
          y: ry,
          z: problema.f(rx, ry),
          origen: 'frontera_lagrange',
          rol: 'CANDIDATO',
          etiqueta: `Frontera (${rx.toFixed(2)}, ${ry.toFixed(2)})`,
          tParam: tOpt,
          lambda,
          residuoLagrange: residuo
        });
      }
    }
  }

  const elegibles = candidatos.filter((c) => c.rol !== 'SILLA_INT');
  let maxAbsoluto: PuntoCriticoOptimizacion | null = null;
  let minAbsoluto: PuntoCriticoOptimizacion | null = null;

  if (elegibles.length > 0) {
    const maxVal = Math.max(...elegibles.map((c) => c.z));
    const minVal = Math.min(...elegibles.map((c) => c.z));

    for (const c of elegibles) {
      if (Math.abs(c.z - maxVal) < 1e-4) {
        c.rol = 'MAX_ABS';
        if (!maxAbsoluto) maxAbsoluto = c;
      } else if (Math.abs(c.z - minVal) < 1e-4) {
        c.rol = 'MIN_ABS';
        if (!minAbsoluto) minAbsoluto = c;
      }
    }
  }

  candidatos.sort((a, b) => b.z - a.z);

  const zMinSuperficie = Math.min(...vals, minAbsoluto?.z ?? 0);
  const zMaxSuperficie = Math.max(...vals, maxAbsoluto?.z ?? 0);

  return {
    problema,
    candidatos,
    maxAbsoluto,
    minAbsoluto,
    zMinSuperficie,
    zMaxSuperficie
  };
}

export function evaluarEstadoEnParametroT(
  problema: DefinicionProblemaLagrange,
  t: number,
  yFloor: number
): EstadoParametroFrontera {
  const tClamped = THREE.MathUtils.clamp(t, 0, 1);
  const [x, y] = problema.gamma(tClamped);
  const z = problema.f(x, y);

  const { gradF, gradG, lambda, residuo } = calcularMultiplicadorLagrange(problema, x, y);

  const dt = 1e-4;
  const tA = Math.max(0, tClamped - dt);
  const tB = Math.min(1, tClamped + dt);
  const [xA, yA] = problema.gamma(tA);
  const [xB, yB] = problema.gamma(tB);
  const denom = tB - tA || 1;
  const tangenteGamma: [number, number] = [(xB - xA) / denom, (yB - yA) / denom];

  const [tx, ty, tz] = toThree([x, y, THREE.MathUtils.clamp(z, -DOMAIN_MAX, DOMAIN_MAX)]);

  return {
    t: tClamped,
    x,
    y,
    z,
    gradF,
    gradG,
    tangenteGamma,
    lambdaProyectado: lambda,
    residuoColinealidad: residuo,
    esTangente: Number.isFinite(lambda) && residuo < 0.08,
    punto3DThree: new THREE.Vector3(tx, ty + 0.01, tz),
    puntoFloorThree: new THREE.Vector3(tx, yFloor, tz)
  };
}