import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, fromThreePt, toThree, type Pt3 } from '../implicitCsg/types';

export type DiffGeomMode = 'curvas_nivel' | 'plano_tangente' | 'frenet_interseccion';

export type SuperficieAnalisisTipo =
  | 'paraboloide_exp'
  | 'silla_montar'
  | 'gaussiana'
  | 'ondas_sin_cos'
  | 'esfera_imp'
  | 'toro_imp'
  | 'hiperboloide_imp'
  | 'custom_imp';

export interface DiffGeomState {
  modo: DiffGeomMode;
  superficie: SuperficieAnalisisTipo;
  parametro: number;
  numNiveles: number;
  mostrarProyeccionSuelo: boolean;
  mostrarPlanoCorte: boolean;
  mostrarGradienteSuelo: boolean;
  mostrarLineaDescenso: boolean;
  frenetPlay: boolean;
  frenetU: number;
  frenetVelocidad: number;
  frenetRama: number;
  mostrarPlanoOsculador: boolean;
}

export interface LocalSurfaceFrame {
  pMath: Pt3;
  pThree: THREE.Vector3;
  normalMath: Pt3;
  normalThree: THREE.Vector3;
  tangent1Three: THREE.Vector3;
  tangent2Three: THREE.Vector3;
  grad2DMath: [number, number];
  grad2DNorm: number;
}

export type CustomImplicitFn = (x: number, y: number, z: number, a: number) => number;

let activeCustomFn: CustomImplicitFn = (x, y, z, a) =>
  x * x + y * y - z * z - 0.35 * a;

export function setCustomImplicitFn(fn: CustomImplicitFn): void {
  activeCustomFn = fn;
}

/**
 * Compila una ecuación implícita escrita por el usuario, por ejemplo:
 * "x^2 + y^2 + z^2 = 1.4*a"  o  "x^2 + y^2 - z^2 - 0.3*a"
 * Soporta operadores habituales (^, sin, cos, tan, exp, sqrt, abs, log, pi, e)
 * y multiplicación implícita básica (2x -> 2*x, )( -> )*().
 */
export function compilarEcuacionImplicita(rawInput: string): {
  ok: boolean;
  fn?: CustomImplicitFn;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Introduce una ecuación F(x, y, z) = 0.' };
  }

  const parts = trimmed.split('=');
  if (parts.length > 2) {
    return { ok: false, error: 'La ecuación solo puede contener un signo "=".' };
  }
  const exprRaw = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : trimmed;

  const jsExpr = exprRaw
    .replace(/\^/g, '**')
    .replace(/(\d)([a-zA-Z(])/g, '$1*$2')
    .replace(/\)(\d|[a-zA-Z(])/g, ')*$1')
    .replace(/\b(x|y|z|a)\s+(x|y|z|a)\b/g, '$1*$2');

  const allowedIds = new Set([
    'x', 'y', 'z', 'a',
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
        error: `Símbolo no reconocido: "${tok}". Usa variables x, y, z y parámetro a.`
      };
    }
  }

  try {
    const compiled = new Function(
      'x',
      'y',
      'z',
      'a',
      `
      const { sin, cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh, exp, log, sqrt, cbrt, abs, pow, min, max, PI, E } = Math;
      const pi = PI, e = E;
      return (${jsExpr});
      `
    ) as CustomImplicitFn;

    const testVal = compiled(0.25, -0.35, 0.45, 1.0);
    if (typeof testVal !== 'number' || Number.isNaN(testVal)) {
      return { ok: false, error: 'La expresión no devuelve un número real válido.' };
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
 * Evalúa F(x, y, z) = 0 en coordenadas matemáticas (Z vertical).
 * Para superficies explícitas z = f(x, y), devuelve f(x, y) - z.
 */
export function evalSuperficieF(
  tipo: SuperficieAnalisisTipo,
  param: number,
  x: number,
  y: number,
  z: number
): number {
  switch (tipo) {
    case 'paraboloide_exp': {
      const f = 0.45 * param * (x * x + y * y) - 1.1;
      return f - z;
    }
    case 'silla_montar': {
      const f = 0.45 * param * (x * x - y * y);
      return f - z;
    }
    case 'gaussiana': {
      const r2 = x * x + y * y;
      const f = 1.6 * param * Math.exp(-0.85 * r2) - 0.65;
      return f - z;
    }
    case 'ondas_sin_cos': {
      const f = 0.65 * param * Math.sin(1.4 * x) * Math.cos(1.4 * y);
      return f - z;
    }
    case 'esfera_imp': {
      const R = 1.15 * param;
      return x * x + y * y + z * z - R * R;
    }
    case 'toro_imp': {
      const R = 1.05 * param;
      const r = 0.42 * param;
      const q = Math.hypot(x, y) - R;
      return q * q + z * z - r * r;
    }
    case 'hiperboloide_imp': {
      const a = 0.65 * param;
      return (x * x + y * y) / (a * a) - (z * z) / (1.1 * a * a) - 1.0;
    }
    case 'custom_imp': {
      return activeCustomFn(x, y, z, param);
    }
  }
}

/**
 * Gradiente ∇F(x, y, z) por diferencias centrales de 4º orden (error O(h^4)).
 */
export function evalGradienteF(
  tipo: SuperficieAnalisisTipo,
  param: number,
  x: number,
  y: number,
  z: number
): Pt3 {
  const h = 1e-3;
  const inv12h = 1 / (12 * h);

  const fx =
    (-evalSuperficieF(tipo, param, x + 2 * h, y, z) +
      8 * evalSuperficieF(tipo, param, x + h, y, z) -
      8 * evalSuperficieF(tipo, param, x - h, y, z) +
      evalSuperficieF(tipo, param, x - 2 * h, y, z)) *
    inv12h;

  const fy =
    (-evalSuperficieF(tipo, param, x, y + 2 * h, z) +
      8 * evalSuperficieF(tipo, param, x, y + h, z) -
      8 * evalSuperficieF(tipo, param, x, y - h, z) +
      evalSuperficieF(tipo, param, x, y - 2 * h, z)) *
    inv12h;

  const fz =
    (-evalSuperficieF(tipo, param, x, y, z + 2 * h) +
      8 * evalSuperficieF(tipo, param, x, y, z + h) -
      8 * evalSuperficieF(tipo, param, x, y, z - h) +
      evalSuperficieF(tipo, param, x, y, z - 2 * h)) *
    inv12h;

  if (
    tipo === 'paraboloide_exp' ||
    tipo === 'silla_montar' ||
    tipo === 'gaussiana' ||
    tipo === 'ondas_sin_cos'
  ) {
    return [-fx, -fy, -fz];
  }
  return [fx, fy, fz];
}

/**
 * Proyecta un punto sobre F(x, y, z) = 0 mediante 4 pasos de Newton-Raphson
 * y devuelve el marco diferencial local (punto, normal y base del plano tangente).
 */
export function calcularMarcoLocalSuperficie(
  tipo: SuperficieAnalisisTipo,
  param: number,
  hitThree: THREE.Vector3
): LocalSurfaceFrame {
  let [x, y, z] = fromThreePt([hitThree.x, hitThree.y, hitThree.z]);

  for (let iter = 0; iter < 4; iter++) {
    const val = evalSuperficieF(tipo, param, x, y, z);
    const [gx, gy, gz] = evalGradienteF(tipo, param, x, y, z);
    const sign =
      tipo === 'paraboloide_exp' ||
        tipo === 'silla_montar' ||
        tipo === 'gaussiana' ||
        tipo === 'ondas_sin_cos'
        ? -1
        : 1;
    const g2 = gx * gx + gy * gy + gz * gz;
    if (g2 < 1e-10) break;
    const step = (val * sign) / g2;
    x -= step * gx;
    y -= step * gy;
    z -= step * gz;
  }

  const [gx, gy, gz] = evalGradienteF(tipo, param, x, y, z);
  const len = Math.hypot(gx, gy, gz) || 1;
  const nx = gx / len;
  const ny = gy / len;
  const nz = gz / len;

  const pThreeArr = toThree([x, y, z]);
  const nThreeArr = toThree([nx, ny, nz]);

  const pThree = new THREE.Vector3(...pThreeArr);
  const normalThree = new THREE.Vector3(...nThreeArr).normalize();

  const refAxis =
    Math.abs(normalThree.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangent1Three = new THREE.Vector3().crossVectors(refAxis, normalThree).normalize();
  const tangent2Three = new THREE.Vector3().crossVectors(normalThree, tangent1Three).normalize();

  const grad2DNorm = Math.hypot(gx, gy);

  return {
    pMath: [x, y, z],
    pThree,
    normalMath: [nx, ny, nz],
    normalThree,
    tangent1Three,
    tangent2Three,
    grad2DMath: [gx, gy],
    grad2DNorm
  };
}

/**
 * Extrae los segmentos de intersección de una malla Three.js con un plano horizontal yThree = levelY.
 * Devuelve pares de puntos [A, B] tanto en 3D como proyectados en el suelo yFloor.
 */
export function extraerCurvaNivelEnPlano(
  geo: THREE.BufferGeometry,
  levelY: number,
  yFloor: number
): {
  seg3D: Float32Array;
  segFloor: Float32Array;
} {
  const pos = geo.attributes.position;
  const index = geo.index;
  if (!pos) return { seg3D: new Float32Array(0), segFloor: new Float32Array(0) };

  const triCount = index ? index.count / 3 : pos.count / 3;
  const pts3D: number[] = [];
  const ptsFloor: number[] = [];

  const interp = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    da: number,
    db: number
  ): [number, number] => {
    const denom = da - db;
    const t = Math.abs(denom) > 1e-12 ? da / denom : 0.5;
    return [ax + t * (bx - ax), az + t * (bz - az)];
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
    const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

    const d0 = y0 - levelY;
    const d1 = y1 - levelY;
    const d2 = y2 - levelY;

    const s0 = d0 >= 0;
    const s1 = d1 >= 0;
    const s2 = d2 >= 0;

    if (s0 === s1 && s1 === s2) continue;

    const hits: [number, number][] = [];
    if (s0 !== s1) hits.push(interp(x0, z0, x1, z1, d0, d1));
    if (s1 !== s2) hits.push(interp(x1, z1, x2, z2, d1, d2));
    if (s2 !== s0 && hits.length < 2) hits.push(interp(x2, z2, x0, z0, d2, d0));

    if (hits.length === 2) {
      const dx = hits[1][0] - hits[0][0];
      const dz = hits[1][1] - hits[0][1];
      if (dx * dx + dz * dz > 1e-8) {
        pts3D.push(hits[0][0], levelY, hits[0][1], hits[1][0], levelY, hits[1][1]);
        ptsFloor.push(hits[0][0], yFloor, hits[0][1], hits[1][0], yFloor, hits[1][1]);
      }
    }
  }

  return {
    seg3D: new Float32Array(pts3D),
    segFloor: new Float32Array(ptsFloor)
  };
}

/**
 * Integra mediante RK4 las trayectorias de máximo descenso (-∇z) y máximo ascenso (+∇z)
 * sobre la superficie F(x, y, z) = 0 desde el punto del cursor, devolviendo
 * los puntos en coordenadas Three.js tanto en 3D como proyectados en el suelo.
 */
// export function calcularLineasMaximoDescenso(
//   tipo: SuperficieAnalisisTipo,
//   param: number,
//   pMathSeed: Pt3,
//   yFloor: number
// ): {
//   descenso3D: THREE.Vector3[];
//   descensoFloor: THREE.Vector3[];
//   ascenso3D: THREE.Vector3[];
//   ascensoFloor: THREE.Vector3[];
// } {
//   const D = DOMAIN_MAX * 0.92;
//   const h = 0.025;
//   const maxSteps = 130;

//   const isExplicit =
//     tipo === 'paraboloide_exp' ||
//     tipo === 'silla_montar' ||
//     tipo === 'gaussiana' ||
//     tipo === 'ondas_sin_cos';

//   const campoDescensoUnitario = (x: number, y: number, z: number): Pt3 | null => {
//     const [gx, gy, gz] = evalGradienteF(tipo, param, x, y, z);
//     const gLen = Math.hypot(gx, gy, gz);
//     if (gLen < 1e-6) return null;

//     if (isExplicit) {
//       const g2D = Math.hypot(gx, gy);
//       if (g2D < 1e-4) return null;
//       const dx = gx / g2D;
//       const dy = gy / g2D;
//       const dz = -g2D / (Math.abs(gz) > 1e-5 ? gz : 1);
//       const norm = Math.hypot(dx, dy, dz) || 1;
//       return [dx / norm, dy / norm, dz / norm];
//     }

//     const nx = gx / gLen;
//     const ny = gy / gLen;
//     const nz = gz / gLen;
//     const tx = nz * nx;
//     const ty = nz * ny;
//     const tz = nz * nz - 1;
//     const tLen = Math.hypot(tx, ty, tz);
//     if (tLen < 1e-4) return null;
//     return [tx / tLen, ty / tLen, tz / tLen];
//   };

//   const proyectarSobreSuperficie = (x: number, y: number, z: number): Pt3 => {
//     if (isExplicit) {
//       const zExact = THREE.MathUtils.clamp(
//         evalSuperficieF(tipo, param, x, y, 0),
//         -DOMAIN_MAX,
//         DOMAIN_MAX
//       );
//       return [x, y, zExact];
//     }
//     let px = x;
//     let py = y;
//     let pz = z;
//     for (let it = 0; it < 2; it++) {
//       const val = evalSuperficieF(tipo, param, px, py, pz);
//       const [gx, gy, gz] = evalGradienteF(tipo, param, px, py, pz);
//       const g2 = gx * gx + gy * gy + gz * gz;
//       if (g2 < 1e-10) break;
//       const s = val / g2;
//       px -= s * gx;
//       py -= s * gy;
//       pz -= s * gz;
//     }
//     return [px, py, pz];
//   };

//   const integrarRama = (signo: 1 | -1): { pts3D: THREE.Vector3[]; ptsFloor: THREE.Vector3[] } => {
//     const pts3D: THREE.Vector3[] = [];
//     const ptsFloor: THREE.Vector3[] = [];

//     let [x, y, z] = pMathSeed;
//     const pushPt = (px: number, py: number, pz: number) => {
//       const [tx, ty, tz] = toThree([px, py, pz]);
//       pts3D.push(new THREE.Vector3(tx, ty + 0.004, tz));
//       ptsFloor.push(new THREE.Vector3(tx, yFloor, tz));
//     };

//     pushPt(x, y, z);

//     for (let step = 0; step < maxSteps; step++) {
//       const k1 = campoDescensoUnitario(x, y, z);
//       if (!k1) break;

//       const k2 = campoDescensoUnitario(
//         x + 0.5 * h * signo * k1[0],
//         y + 0.5 * h * signo * k1[1],
//         z + 0.5 * h * signo * k1[2]
//       );
//       if (!k2) break;

//       const k3 = campoDescensoUnitario(
//         x + 0.5 * h * signo * k2[0],
//         y + 0.5 * h * signo * k2[1],
//         z + 0.5 * h * signo * k2[2]
//       );
//       if (!k3) break;

//       const k4 = campoDescensoUnitario(
//         x + h * signo * k3[0],
//         y + h * signo * k3[1],
//         z + h * signo * k3[2]
//       );
//       if (!k4) break;

//       const nx = x + (h / 6) * signo * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
//       const ny = y + (h / 6) * signo * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
//       const nz = z + (h / 6) * signo * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);

//       if (Math.abs(nx) > D || Math.abs(ny) > D || Math.abs(nz) > D) break;

//       const [px, py, pz] = proyectarSobreSuperficie(nx, ny, nz);
//       if (Math.hypot(px - x, py - y, pz - z) < 1e-4) break;

//       x = px;
//       y = py;
//       z = pz;
//       pushPt(x, y, z);
//     }

//     return { pts3D, ptsFloor };
//   };

//   const desc = integrarRama(1);
//   const asc = integrarRama(-1);

//   return {
//     descenso3D: desc.pts3D,
//     descensoFloor: desc.ptsFloor,
//     ascenso3D: asc.pts3D,
//     ascensoFloor: asc.ptsFloor
//   };
// }
/**
 * Integra mediante RK4 las trayectorias de máximo descenso (-∇z) y máximo ascenso (+∇z)
 * sobre la superficie F(x, y, z) = 0 desde el punto del cursor, devolviendo
 * los puntos en coordenadas Three.js tanto en 3D como proyectados en el suelo.
 */
export function calcularLineasMaximoDescenso(
  tipo: SuperficieAnalisisTipo,
  param: number,
  pMathSeed: Pt3,
  yFloor: number
): {
  descenso3D: THREE.Vector3[];
  descensoFloor: THREE.Vector3[];
  ascenso3D: THREE.Vector3[];
  ascensoFloor: THREE.Vector3[];
} {
  const D = DOMAIN_MAX * 0.92;
  const h = 0.03;
  const maxSteps = 420;

  const isExplicit =
    tipo === 'paraboloide_exp' ||
    tipo === 'silla_montar' ||
    tipo === 'gaussiana' ||
    tipo === 'ondas_sin_cos';

  // Campo unitario tangente en dirección de MÁXIMO DESCENSO (z decreciente)
  const campoDescensoUnitario = (x: number, y: number, z: number): Pt3 | null => {
    const [gx, gy, gz] = evalGradienteF(tipo, param, x, y, z);
    const gLen = Math.hypot(gx, gy, gz);
    if (gLen < 1e-7) return null;

    if (isExplicit) {
      // evalGradienteF devuelve [∂f/∂x, ∂f/∂y, 1] para superficies explícitas
      const g2D = Math.hypot(gx, gy);
      if (g2D < 1e-6) return null;
      const dx = -gx / g2D;
      const dy = -gy / g2D;
      const dz = -g2D;
      const norm = Math.hypot(dx, dy, dz) || 1;
      return [dx / norm, dy / norm, dz / norm];
    }

    // Proyección de -e_z sobre el plano tangente a F(x,y,z)=0
    const nx = gx / gLen;
    const ny = gy / gLen;
    const nz = gz / gLen;
    const tx = nz * nx;
    const ty = nz * ny;
    const tz = nz * nz - 1;
    const tLen = Math.hypot(tx, ty, tz);
    if (tLen < 1e-6) return null;
    return [tx / tLen, ty / tLen, tz / tLen];
  };

  const proyectarSobreSuperficie = (x: number, y: number, z: number): Pt3 => {
    if (isExplicit) {
      const zExact = THREE.MathUtils.clamp(
        evalSuperficieF(tipo, param, x, y, 0),
        -DOMAIN_MAX,
        DOMAIN_MAX
      );
      return [x, y, zExact];
    }
    let px = x;
    let py = y;
    let pz = z;
    for (let it = 0; it < 3; it++) {
      const val = evalSuperficieF(tipo, param, px, py, pz);
      const [gx, gy, gz] = evalGradienteF(tipo, param, px, py, pz);
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 < 1e-10) break;
      const s = val / g2;
      px -= s * gx;
      py -= s * gy;
      pz -= s * gz;
    }
    return [px, py, pz];
  };

  // Recorta el segmento (x0,y0,z0) -> (x1,y1,z1) contra el cubo [-lim, lim]^3
  const recortarAlDominio = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    lim: number
  ): Pt3 => {
    let tMin = 1.0;
    const checkAxis = (a0: number, a1: number) => {
      const da = a1 - a0;
      if (Math.abs(da) < 1e-12) return;
      if (a1 > lim) tMin = Math.min(tMin, (lim - a0) / da);
      else if (a1 < -lim) tMin = Math.min(tMin, (-lim - a0) / da);
    };
    checkAxis(x0, x1);
    checkAxis(y0, y1);
    checkAxis(z0, z1);
    tMin = THREE.MathUtils.clamp(tMin, 0, 1);
    return [x0 + tMin * (x1 - x0), y0 + tMin * (y1 - y0), z0 + tMin * (z1 - z0)];
  };

  const integrarRama = (signo: 1 | -1): { pts3D: THREE.Vector3[]; ptsFloor: THREE.Vector3[] } => {
    const pts3D: THREE.Vector3[] = [];
    const ptsFloor: THREE.Vector3[] = [];

    let [x, y, z] = proyectarSobreSuperficie(pMathSeed[0], pMathSeed[1], pMathSeed[2]);
    const pushPt = (px: number, py: number, pz: number) => {
      const [tx, ty, tz] = toThree([px, py, pz]);
      pts3D.push(new THREE.Vector3(tx, ty + 0.006, tz));
      ptsFloor.push(new THREE.Vector3(tx, yFloor, tz));
    };

    pushPt(x, y, z);

    for (let step = 0; step < maxSteps; step++) {
      const k1 = campoDescensoUnitario(x, y, z);
      if (!k1) break;

      const k2 = campoDescensoUnitario(
        x + 0.5 * h * signo * k1[0],
        y + 0.5 * h * signo * k1[1],
        z + 0.5 * h * signo * k1[2]
      );
      if (!k2) break;

      const k3 = campoDescensoUnitario(
        x + 0.5 * h * signo * k2[0],
        y + 0.5 * h * signo * k2[1],
        z + 0.5 * h * signo * k2[2]
      );
      if (!k3) break;

      const k4 = campoDescensoUnitario(
        x + h * signo * k3[0],
        y + h * signo * k3[1],
        z + h * signo * k3[2]
      );
      if (!k4) break;

      const nx = x + (h / 6) * signo * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      const ny = y + (h / 6) * signo * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
      const nz = z + (h / 6) * signo * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);

      // Si sale del dominio [-D, D]^3, proyecta exactamente hasta el borde antes de terminar
      if (Math.abs(nx) > D || Math.abs(ny) > D || Math.abs(nz) > D) {
        const [bx, by, bz] = recortarAlDominio(x, y, z, nx, ny, nz, D);
        const [px, py, pz] = proyectarSobreSuperficie(bx, by, bz);
        pushPt(px, py, pz);
        break;
      }

      // En superficies explícitas recortadas en altura (±DOMAIN_MAX), detener al tocar el techo/suelo de recorte
      if (isExplicit) {
        const zRaw = evalSuperficieF(tipo, param, nx, ny, 0);
        if (Math.abs(zRaw) > DOMAIN_MAX) {
          const [px, py, pz] = proyectarSobreSuperficie(nx, ny, nz);
          pushPt(px, py, pz);
          break;
        }
      }

      const [px, py, pz] = proyectarSobreSuperficie(nx, ny, nz);
      if (Math.hypot(px - x, py - y, pz - z) < 1e-5) break;

      x = px;
      y = py;
      z = pz;
      pushPt(x, y, z);
    }

    return { pts3D, ptsFloor };
  };

  const desc = integrarRama(1);
  const asc = integrarRama(-1);

  return {
    descenso3D: desc.pts3D,
    descensoFloor: desc.ptsFloor,
    ascenso3D: asc.pts3D,
    ascensoFloor: asc.ptsFloor
  };
}

/**
 * Genera la malla de alta resolución de la superficie seleccionada (explícita o implícita).
 */
export function construirMallaSuperficieAnalisis(
  tipo: SuperficieAnalisisTipo,
  param: number
): THREE.BufferGeometry {
  if (
    tipo === 'paraboloide_exp' ||
    tipo === 'silla_montar' ||
    tipo === 'gaussiana' ||
    tipo === 'ondas_sin_cos'
  ) {
    const segs = 110;
    const D = DOMAIN_MAX * 0.92;
    const vertCount = (segs + 1) * (segs + 1);
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const cLow = new THREE.Color('#1d4ed8');
    const cMid = new THREE.Color('#06b6d4');
    const cHigh = new THREE.Color('#f59e0b');
    const cTmp = new THREE.Color();

    let ptr = 0;
    for (let iy = 0; iy <= segs; iy++) {
      const yMath = -D + (2 * D * iy) / segs;
      for (let ix = 0; ix <= segs; ix++) {
        const xMath = -D + (2 * D * ix) / segs;
        const zMath = THREE.MathUtils.clamp(
          evalSuperficieF(tipo, param, xMath, yMath, 0),
          -DOMAIN_MAX,
          DOMAIN_MAX
        );
        const [tx, ty, tz] = toThree([xMath, yMath, zMath]);
        positions[ptr] = tx;
        positions[ptr + 1] = ty;
        positions[ptr + 2] = tz;

        const tNorm = THREE.MathUtils.clamp((zMath + D) / (2 * D), 0, 1);
        if (tNorm < 0.5) {
          cTmp.lerpColors(cLow, cMid, tNorm * 2);
        } else {
          cTmp.lerpColors(cMid, cHigh, (tNorm - 0.5) * 2);
        }
        colors[ptr] = cTmp.r;
        colors[ptr + 1] = cTmp.g;
        colors[ptr + 2] = cTmp.b;
        ptr += 3;
      }
    }

    for (let iy = 0; iy < segs; iy++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = iy * (segs + 1) + ix;
        const b = a + 1;
        const c = a + (segs + 1);
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  return triangularImplicitaRapida(tipo, param, 58);
}

/**
 * Triangulador Marching Tetrahedra autocontenido para superficies implícitas en [-D, D]^3.
 */
function triangularImplicitaRapida(
  tipo: SuperficieAnalisisTipo,
  param: number,
  N: number
): THREE.BufferGeometry {
  const D = DOMAIN_MAX * 0.95;
  const step = (2 * D) / N;
  const strideY = N + 1;
  const strideZ = (N + 1) * (N + 1);
  const grid = new Float32Array((N + 1) * strideZ);

  for (let iz = 0; iz <= N; iz++) {
    const z = -D + iz * step;
    for (let iy = 0; iy <= N; iy++) {
      const y = -D + iy * step;
      const base = iz * strideZ + iy * strideY;
      for (let ix = 0; ix <= N; ix++) {
        const x = -D + ix * step;
        grid[base + ix] = evalSuperficieF(tipo, param, x, y, z);
      }
    }
  }

  const pts: number[] = [];
  const cols: number[] = [];
  const cLow = new THREE.Color('#1d4ed8');
  const cMid = new THREE.Color('#10b981');
  const cHigh = new THREE.Color('#f59e0b');
  const cTmp = new THREE.Color();

  const tets: [number, number, number, number][] = [
    [0, 5, 1, 6],
    [0, 1, 2, 6],
    [0, 2, 3, 6],
    [0, 3, 7, 6],
    [0, 7, 4, 6],
    [0, 4, 5, 6]
  ];

  const cx = new Float32Array(8);
  const cy = new Float32Array(8);
  const cz = new Float32Array(8);
  const cv = new Float32Array(8);

  const emitVertex = (
    x1: number, y1: number, z1: number, v1: number,
    x2: number, y2: number, z2: number, v2: number
  ) => {
    const t = v1 / (v1 - v2);
    const xm = x1 + t * (x2 - x1);
    const ym = y1 + t * (y2 - y1);
    const zm = z1 + t * (z2 - z1);
    const [tx, ty, tz] = toThree([xm, ym, zm]);
    pts.push(tx, ty, tz);

    const tNorm = THREE.MathUtils.clamp((zm + D) / (2 * D), 0, 1);
    if (tNorm < 0.5) cTmp.lerpColors(cLow, cMid, tNorm * 2);
    else cTmp.lerpColors(cMid, cHigh, (tNorm - 0.5) * 2);
    cols.push(cTmp.r, cTmp.g, cTmp.b);
  };

  for (let iz = 0; iz < N; iz++) {
    const z0 = -D + iz * step;
    const z1 = z0 + step;
    for (let iy = 0; iy < N; iy++) {
      const y0 = -D + iy * step;
      const y1 = y0 + step;
      for (let ix = 0; ix < N; ix++) {
        const x0 = -D + ix * step;
        const x1 = x0 + step;

        const i000 = iz * strideZ + iy * strideY + ix;
        const i100 = i000 + 1;
        const i010 = i000 + strideY;
        const i110 = i010 + 1;
        const i001 = i000 + strideZ;
        const i101 = i001 + 1;
        const i011 = i001 + strideY;
        const i111 = i011 + 1;

        cv[0] = grid[i000]; cv[1] = grid[i100]; cv[2] = grid[i110]; cv[3] = grid[i010];
        cv[4] = grid[i001]; cv[5] = grid[i101]; cv[6] = grid[i111]; cv[7] = grid[i011];

        let mask = 0;
        for (let k = 0; k < 8; k++) if (cv[k] < 0) mask |= 1 << k;
        if (mask === 0 || mask === 255) continue;

        cx[0] = x0; cy[0] = y0; cz[0] = z0;
        cx[1] = x1; cy[1] = y0; cz[1] = z0;
        cx[2] = x1; cy[2] = y1; cz[2] = z0;
        cx[3] = x0; cy[3] = y1; cz[3] = z0;
        cx[4] = x0; cy[4] = y0; cz[4] = z1;
        cx[5] = x1; cy[5] = y0; cz[5] = z1;
        cx[6] = x1; cy[6] = y1; cz[6] = z1;
        cx[7] = x0; cy[7] = y1; cz[7] = z1;

        for (let t = 0; t < 6; t++) {
          const [a, b, c, d] = tets[t];
          const tMask =
            (cv[a] < 0 ? 1 : 0) |
            (cv[b] < 0 ? 2 : 0) |
            (cv[c] < 0 ? 4 : 0) |
            (cv[d] < 0 ? 8 : 0);
          if (tMask === 0 || tMask === 15) continue;

          const neg: number[] = [];
          const pos: number[] = [];
          for (const idx of [a, b, c, d]) {
            if (cv[idx] < 0) neg.push(idx);
            else pos.push(idx);
          }

          if (neg.length === 1) {
            const n0 = neg[0];
            const [p0, p1, p2] = pos;
            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p0], cy[p0], cz[p0], cv[p0]);
            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p1], cy[p1], cz[p1], cv[p1]);
            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p2], cy[p2], cz[p2], cv[p2]);
          } else if (neg.length === 3) {
            const p0 = pos[0];
            const [n0, n1, n2] = neg;
            emitVertex(cx[p0], cy[p0], cz[p0], cv[p0], cx[n0], cy[n0], cz[n0], cv[n0]);
            emitVertex(cx[p0], cy[p0], cz[p0], cv[p0], cx[n2], cy[n2], cz[n2], cv[n2]);
            emitVertex(cx[p0], cy[p0], cz[p0], cv[p0], cx[n1], cy[n1], cz[n1], cv[n1]);
          } else {
            const [n0, n1] = neg;
            const [p0, p1] = pos;
            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p0], cy[p0], cz[p0], cv[p0]);
            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p1], cy[p1], cz[p1], cv[p1]);
            emitVertex(cx[n1], cy[n1], cz[n1], cv[n1], cx[p1], cy[p1], cz[p1], cv[p1]);

            emitVertex(cx[n0], cy[n0], cz[n0], cv[n0], cx[p0], cy[p0], cz[p0], cv[p0]);
            emitVertex(cx[n1], cy[n1], cz[n1], cv[n1], cx[p1], cy[p1], cz[p1], cv[p1]);
            emitVertex(cx[n1], cy[n1], cz[n1], cv[n1], cx[p0], cy[p0], cz[p0], cv[p0]);
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3));
  geo.computeVertexNormals();
  return geo;
}