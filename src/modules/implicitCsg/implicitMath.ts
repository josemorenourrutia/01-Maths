import type { CsgInfoUI, ImplicitEvaluator, Module9State, PrimitivaImplicita, Pt3 } from './types';

function describirPrimitivaLatex(
  tipo: PrimitivaImplicita,
  r: number,
  tx = 0,
  ty = 0,
  tz = 0
): string {
  const fmt = (n: number) => (Math.abs(n) < 1e-2 ? '0' : n.toFixed(2));
  const sq = (v: string, d: number) => {
    if (Math.abs(d) < 1e-2) return `${v}^2`;
    return `(${v} ${d > 0 ? '-' : '+'} ${fmt(Math.abs(d))})^2`;
  };
  const lin = (v: string, d: number) => {
    if (Math.abs(d) < 1e-2) return v;
    return `(${v} ${d > 0 ? '-' : '+'} ${fmt(Math.abs(d))})`;
  };

  switch (tipo) {
    case 'esfera':
      return `${sq('x', tx)} + ${sq('y', ty)} + ${sq('z', tz)} - ${fmt(r)}^2`;
    case 'cilindro_z':
      return `${sq('x', tx)} + ${sq('y', ty)} - ${fmt(r)}^2`;
    case 'cilindro_x':
      return `${sq('y', ty)} + ${sq('z', tz)} - ${fmt(r)}^2`;
    case 'cubo_suave':
      return `${lin('x', tx)}^4 + ${lin('y', ty)}^4 + ${lin('z', tz)}^4 - ${fmt(r)}^4`;
    case 'toro': {
      const tube = r * 0.38;
      return `\\left(\\sqrt{${sq('x', tx)} + ${sq('y', ty)}} - ${fmt(r)}\\right)^2 + ${sq('z', tz)} - ${fmt(tube)}^2`;
    }
    case 'paraboloide':
      return `${sq('x', tx)} + ${sq('y', ty)} - ${lin('z', tz - r * 0.6)}`;
  }
}

export function obtenerInfoCSG(st: Module9State): CsgInfoUI {
  const f1 = describirPrimitivaLatex(st.s1Tipo, st.r1, 0, 0, 0);
  const f2 = describirPrimitivaLatex(st.s2Tipo, st.r2, st.tx, st.ty, st.tz);

  if (st.operacion === 'union') {
    return {
      titulo: 'Unión Booleana (S₁ ∪ S₂)',
      detalle: 'Conjunto de puntos donde F₁ ≤ 0 o F₂ ≤ 0. Combina ambos volúmenes.',
      latexOp: `F_{\\cup}(x,y,z) = \\min\\big(F_1,\\, F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#38bdf8'
    };
  }
  if (st.operacion === 'interseccion') {
    return {
      titulo: 'Intersección Booleana (S₁ ∩ S₂)',
      detalle: 'Conjunto común donde simultáneamente F₁ ≤ 0 y F₂ ≤ 0.',
      latexOp: `F_{\\cap}(x,y,z) = \\max\\big(F_1,\\, F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#10b981'
    };
  }
  if (st.operacion === 'diferencia') {
    return {
      titulo: 'Diferencia Booleana (S₁ \\ S₂)',
      detalle: 'Resta el interior de S₂ al sólido S₁ mediante F₁ ≤ 0 y -F₂ ≤ 0.',
      latexOp: `F_{\\setminus}(x,y,z) = \\max\\big(F_1,\\, -F_2\\big) \\le 0`,
      latexF1: `F_1 = ${f1}`,
      latexF2: `F_2 = ${f2}`,
      color: '#f43f5e'
    };
  }
  return {
    titulo: 'Unión Suave / Smooth Blend (C¹)',
    detalle: 'Transición polinómica cuadrática de radio k que elimina aristas vivas.',
    latexOp: `F_k = \\min(F_1, F_2) - \\frac{\\max(${st.smoothK.toFixed(2)} - |F_1 - F_2|, 0)^2}{4(${st.smoothK.toFixed(2)})}`,
    latexF1: `F_1 = ${f1}`,
    latexF2: `F_2 = ${f2}`,
    color: '#a855f7'
  };
}

export function evalPrimitiva(
  tipo: PrimitivaImplicita,
  r: number,
  x: number,
  y: number,
  z: number
): number {
  switch (tipo) {
    case 'esfera':
      return Math.hypot(x, y, z) - r;
    case 'cilindro_z':
      return Math.hypot(x, y) - r;
    case 'cilindro_x':
      return Math.hypot(y, z) - r;
    case 'cubo_suave': {
      const x2 = x * x, y2 = y * y, z2 = z * z;
      const f = x2 * x2 + y2 * y2 + z2 * z2 - Math.pow(r, 4);
      const g = Math.hypot(4 * x * x2, 4 * y * y2, 4 * z * z2) || 1;
      return f / g;
    }
    case 'toro': {
      const tube = r * 0.38;
      const q = Math.hypot(x, y) - r;
      return Math.hypot(q, z) - tube;
    }
    case 'paraboloide': {
      const zShift = z + r * 0.6;
      const f = x * x + y * y - zShift;
      const g = Math.hypot(2 * x, 2 * y, -1);
      return f / g;
    }
  }
}

export function createImplicitEvaluator(state: Module9State): ImplicitEvaluator {
  const evalF1 = (x: number, y: number, z: number): number =>
    evalPrimitiva(state.s1Tipo, state.r1, x, y, z);

  const evalF2 = (x: number, y: number, z: number): number =>
    evalPrimitiva(state.s2Tipo, state.r2, x - state.tx, y - state.ty, z - state.tz);

  const combinarCSG = (f1: number, f2: number): number => {
    if (state.operacion === 'union') return Math.min(f1, f2);
    if (state.operacion === 'interseccion') return Math.max(f1, f2);
    if (state.operacion === 'diferencia') return Math.max(f1, -f2);
    const k = Math.max(0.01, state.smoothK);
    const h = Math.max(k - Math.abs(f1 - f2), 0) / k;
    return Math.min(f1, f2) - h * h * k * 0.25;
  };

  const evalNormalSuperficie = (
    x: number,
    y: number,
    z: number,
    surfId: 0 | 1 | 2,
    eps: number,
    boxLimit: number
  ): Pt3 => {
    const inv2Eps = 0.5 / eps;

    if (surfId === 1) {
      const gx = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const gy = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const gz = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;
      const len = Math.hypot(gx, gy, gz) || 1;
      return [gx / len, gy / len, gz / len];
    }

    if (surfId === 2) {
      const sign2 = state.operacion === 'diferencia' ? -1 : 1;
      const gx = sign2 * (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const gy = sign2 * (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const gz = sign2 * (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;
      const len = Math.hypot(gx, gy, gz) || 1;
      return [gx / len, gy / len, gz / len];
    }

    const f1 = evalF1(x, y, z);
    const f2 = evalF2(x, y, z);
    const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
    if (box > combinarCSG(f1, f2) - eps * 0.4) {
      const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
      if (ax >= ay && ax >= az) return [Math.sign(x), 0, 0];
      if (ay >= ax && ay >= az) return [0, Math.sign(y), 0];
      return [0, 0, Math.sign(z)];
    }

    const evalS = (px: number, py: number, pz: number) =>
      Math.max(
        combinarCSG(evalF1(px, py, pz), evalF2(px, py, pz)),
        Math.max(Math.abs(px), Math.abs(py), Math.abs(pz)) - boxLimit
      );
    const gx = (evalS(x + eps, y, z) - evalS(x - eps, y, z)) * inv2Eps;
    const gy = (evalS(x, y + eps, z) - evalS(x, y - eps, z)) * inv2Eps;
    const gz = (evalS(x, y, z + eps) - evalS(x, y, z - eps)) * inv2Eps;
    const len = Math.hypot(gx, gy, gz) || 1;
    return [gx / len, gy / len, gz / len];
  };

  const proyectarSobreInterseccion = (p: Pt3, eps: number, maxStep: number): Pt3 => {
    let x = p[0], y = p[1], z = p[2];
    const inv2Eps = 0.5 / eps;

    for (let it = 0; it < 3; it++) {
      const f1 = evalF1(x, y, z);
      const f2 = evalF2(x, y, z);
      if (Math.abs(f1) + Math.abs(f2) < 1e-6) break;

      const g1x = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const g1y = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const g1z = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;

      const g2x = (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const g2y = (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const g2z = (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;

      const a11 = g1x * g1x + g1y * g1y + g1z * g1z + 0.025;
      const a12 = g1x * g2x + g1y * g2y + g1z * g2z;
      const a22 = g2x * g2x + g2y * g2y + g2z * g2z + 0.025;
      const det = a11 * a22 - a12 * a12;
      if (det < 1e-8) break;

      const l1 = (f1 * a22 - f2 * a12) / det;
      const l2 = (a11 * f2 - a12 * f1) / det;

      let dx = l1 * g1x + l2 * g2x;
      let dy = l1 * g1y + l2 * g2y;
      let dz = l1 * g1z + l2 * g2z;

      const step = Math.hypot(dx, dy, dz);
      if (step > maxStep) {
        const s = maxStep / step;
        dx *= s; dy *= s; dz *= s;
      }

      x -= dx; y -= dy; z -= dz;
    }

    return [x, y, z];
  };

  const proyectarSobrePuntoCritico = (p: Pt3, eps: number, maxStep: number): Pt3 => {
    let [x, y, z] = proyectarSobreInterseccion(p, eps, maxStep);
    const inv2Eps = 0.5 / eps;

    const crossNormSq = (px: number, py: number, pz: number) => {
      const g1x = (evalF1(px + eps, py, pz) - evalF1(px - eps, py, pz)) * inv2Eps;
      const g1y = (evalF1(px, py + eps, pz) - evalF1(px, py - eps, pz)) * inv2Eps;
      const g1z = (evalF1(px, py, pz + eps) - evalF1(px, py, pz - eps)) * inv2Eps;

      const g2x = (evalF2(px + eps, py, pz) - evalF2(px - eps, py, pz)) * inv2Eps;
      const g2y = (evalF2(px, py + eps, pz) - evalF2(px, py - eps, pz)) * inv2Eps;
      const g2z = (evalF2(px, py, pz + eps) - evalF2(px, py, pz - eps)) * inv2Eps;

      const cx = g1y * g2z - g1z * g2y;
      const cy = g1z * g2x - g1x * g2z;
      const cz = g1x * g2y - g1y * g2x;
      return cx * cx + cy * cy + cz * cz;
    };

    let bestX = x, bestY = y, bestZ = z;
    let bestE = crossNormSq(x, y, z);

    for (let it = 0; it < 4; it++) {
      const e0 = crossNormSq(x, y, z);
      if (e0 < 1e-6) break;

      const dEx = (crossNormSq(x + eps, y, z) - crossNormSq(x - eps, y, z)) * inv2Eps;
      const dEy = (crossNormSq(x, y + eps, z) - crossNormSq(x, y - eps, z)) * inv2Eps;
      const dEz = (crossNormSq(x, y, z + eps) - crossNormSq(x, y, z - eps)) * inv2Eps;

      const g1x = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const g1y = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const g1z = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;

      const g2x = (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const g2y = (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const g2z = (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;

      let tx = g1y * g2z - g1z * g2y;
      let ty = g1z * g2x - g1x * g2z;
      let tz = g1x * g2y - g1y * g2x;
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen < 1e-6) break;
      tx /= tLen; ty /= tLen; tz /= tLen;

      const projGrad = dEx * tx + dEy * ty + dEz * tz;
      const step = Math.max(-maxStep * 0.35, Math.min(maxStep * 0.35, -0.25 * projGrad));

      const cand = proyectarSobreInterseccion(
        [x + step * tx, y + step * ty, z + step * tz],
        eps,
        maxStep * 0.5
      );
      const candE = crossNormSq(cand[0], cand[1], cand[2]);
      if (candE < bestE) {
        bestE = candE;
        [bestX, bestY, bestZ] = cand;
        [x, y, z] = cand;
      } else {
        break;
      }
    }

    return [bestX, bestY, bestZ];
  };

  const proyectarSobreRamaPropia = (
    p: Pt3,
    eps: number,
    boxLimit: number,
    maxStep: number
  ): Pt3 => {
    let x = p[0], y = p[1], z = p[2];
    const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
    if (box > -eps * 0.5) return p;

    const f1 = evalF1(x, y, z);
    const f2 = evalF2(x, y, z);
    const inv2Eps = 0.5 / eps;

    if (state.operacion === 'smooth') {
      const f = combinarCSG(f1, f2);
      const gx = (combinarCSG(evalF1(x + eps, y, z), evalF2(x + eps, y, z)) - combinarCSG(evalF1(x - eps, y, z), evalF2(x - eps, y, z))) * inv2Eps;
      const gy = (combinarCSG(evalF1(x, y + eps, z), evalF2(x, y + eps, z)) - combinarCSG(evalF1(x, y - eps, z), evalF2(x, y - eps, z))) * inv2Eps;
      const gz = (combinarCSG(evalF1(x, y, z + eps), evalF2(x, y, z + eps)) - combinarCSG(evalF1(x, y, z - eps), evalF2(x, y, z - eps))) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
      return [x, y, z];
    }

    if (Math.abs(f1) <= Math.abs(f2)) {
      const gx = (evalF1(x + eps, y, z) - evalF1(x - eps, y, z)) * inv2Eps;
      const gy = (evalF1(x, y + eps, z) - evalF1(x, y - eps, z)) * inv2Eps;
      const gz = (evalF1(x, y, z + eps) - evalF1(x, y, z - eps)) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f1 / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
    } else {
      const gx = (evalF2(x + eps, y, z) - evalF2(x - eps, y, z)) * inv2Eps;
      const gy = (evalF2(x, y + eps, z) - evalF2(x, y - eps, z)) * inv2Eps;
      const gz = (evalF2(x, y, z + eps) - evalF2(x, y, z - eps)) * inv2Eps;
      const g2 = gx * gx + gy * gy + gz * gz;
      if (g2 > 1e-8) {
        const s = Math.max(-maxStep, Math.min(maxStep, f2 / g2));
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
    }

    return [x, y, z];
  };

  return {
    evalF1,
    evalF2,
    combinarCSG,
    evalNormalSuperficie,
    proyectarSobreInterseccion,
    proyectarSobreRamaPropia,
    proyectarSobrePuntoCritico
  };
}