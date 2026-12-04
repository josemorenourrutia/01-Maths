import {
  DOMAIN_MAX,
  type ImplicitEvaluator,
  MAX_N,
  MAX_TRIS,
  type OperacionCSG,
  type Pt3,
  toThree
} from './types';

const CORNER_OFFSETS: [number, number, number][] = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]
];

const KUHN_TETS: [number, number, number, number][] = [
  [0, 1, 3, 7], [0, 1, 5, 7], [0, 4, 5, 7],
  [0, 4, 6, 7], [0, 2, 6, 7], [0, 2, 3, 7]
];

export class AdaptiveCsgMesher {
  private readonly gridF = new Float32Array((MAX_N + 1) ** 3);
  private readonly gridF1 = new Float32Array((MAX_N + 1) ** 3);
  private readonly gridF2 = new Float32Array((MAX_N + 1) ** 3);
  public readonly gridS1 = new Float32Array((MAX_N + 1) ** 3);

  private readonly subGrid4 = new Float32Array(5 ** 3);
  private readonly subGrid2 = new Float32Array(3 ** 3);
  private readonly edgeCache: (Pt3 | null)[] = new Array(64).fill(null);

  private interpArista(
    ax: number, ay: number, az: number, va: number,
    bx: number, by: number, bz: number, vb: number
  ): Pt3 {
    if (ax > bx || (ax === bx && (ay > by || (ay === by && az > bz)))) {
      const tx = ax; ax = bx; bx = tx;
      const ty = ay; ay = by; by = ty;
      const tz = az; az = bz; bz = tz;
      const tv = va; va = vb; vb = tv;
    }
    const denom = va - vb;
    const t = Math.max(0.015, Math.min(0.985, Math.abs(denom) < 1e-14 ? 0.5 : va / denom));
    return [ax + t * (bx - ax), ay + t * (by - ay), az + t * (bz - az)];
  }

  public sampleGrid(N: number, evaluator: ImplicitEvaluator): void {
    const L = DOMAIN_MAX;
    const strideY = N + 1;
    const strideX = (N + 1) * (N + 1);
    const h = (2 * L) / N;
    const boxLimit = L - 1.2 * h;

    for (let ix = 0; ix <= N; ix++) {
      const x = -L + ix * h;
      for (let iy = 0; iy <= N; iy++) {
        const y = -L + iy * h;
        const base = ix * strideX + iy * strideY;
        for (let iz = 0; iz <= N; iz++) {
          const z = -L + iz * h;
          const idx = base + iz;
          const v1 = evaluator.evalF1(x, y, z);
          const v2 = evaluator.evalF2(x, y, z);
          this.gridF1[idx] = v1;
          this.gridF2[idx] = v2;
          const box = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) - boxLimit;
          const rawF = Math.max(evaluator.combinarCSG(v1, v2), box);
          this.gridF[idx] = Math.abs(rawF) < 1e-6 ? (rawF >= 0 ? 1e-6 : -1e-6) : rawF;
          const rawS1 = Math.max(v1, box);
          this.gridS1[idx] = Math.abs(rawS1) < 1e-7 ? (rawS1 >= 0 ? 1e-7 : -1e-7) : rawS1;
        }
      }
    }
  }

  public buildMesh(
    N: number,
    highQuality: boolean,
    operacion: OperacionCSG,
    evaluator: ImplicitEvaluator,
    triPos: Float32Array,
    triNorm: Float32Array
  ): number {
    const L = DOMAIN_MAX;
    const strideY = N + 1;
    const strideX = (N + 1) * (N + 1);
    const h = (2 * L) / N;
    const boxLimit = L - 1.2 * h;
    const eps = h * 0.35;

    let triCount = 0;

    const pushFinalTri = (a: Pt3, b: Pt3, c: Pt3) => {
      if (triCount >= MAX_TRIS) return;

      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const fnx = uy * vz - uz * vy;
      const fny = uz * vx - ux * vz;
      const fnz = ux * vy - uy * vx;

      if (Math.hypot(fnx, fny, fnz) < 1e-12) return;

      const mx = (a[0] + b[0] + c[0]) / 3;
      const my = (a[1] + b[1] + c[1]) / 3;
      const mz = (a[2] + b[2] + c[2]) / 3;

      let surfId: 0 | 1 | 2 = 0;
      const box = Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz)) - boxLimit;
      const f1m = evaluator.evalF1(mx, my, mz);
      const f2m = evaluator.evalF2(mx, my, mz);
      const csgm = evaluator.combinarCSG(f1m, f2m);

      if (operacion !== 'smooth' && box < csgm - eps * 0.25) {
        if (operacion === 'union') surfId = f1m <= f2m ? 1 : 2;
        else if (operacion === 'interseccion') surfId = f1m >= f2m ? 1 : 2;
        else surfId = f1m >= -f2m ? 1 : 2;
      }

      const nAm = evaluator.evalNormalSuperficie(a[0], a[1], a[2], surfId, eps, boxLimit);
      const nBm = evaluator.evalNormalSuperficie(b[0], b[1], b[2], surfId, eps, boxLimit);
      const nCm = evaluator.evalNormalSuperficie(c[0], c[1], c[2], surfId, eps, boxLimit);

      const refX = nAm[0] + nBm[0] + nCm[0];
      const refY = nAm[1] + nBm[1] + nCm[1];
      const refZ = nAm[2] + nBm[2] + nCm[2];

      let p1 = b, p2 = c;
      let n1m = nBm, n2m = nCm;
      if (fnx * refX + fny * refY + fnz * refZ < 0) {
        p1 = c; p2 = b;
        n1m = nCm; n2m = nBm;
      }

      const tA = toThree(a);
      const tB = toThree(p1);
      const tC = toThree(p2);

      const nA = toThree(nAm);
      const nB = toThree(n1m);
      const nC = toThree(n2m);

      const base = triCount * 9;
      triPos[base] = tA[0]; triPos[base + 1] = tA[1]; triPos[base + 2] = tA[2];
      triPos[base + 3] = tB[0]; triPos[base + 4] = tB[1]; triPos[base + 5] = tB[2];
      triPos[base + 6] = tC[0]; triPos[base + 7] = tC[1]; triPos[base + 8] = tC[2];

      triNorm[base] = nA[0]; triNorm[base + 1] = nA[1]; triNorm[base + 2] = nA[2];
      triNorm[base + 3] = nB[0]; triNorm[base + 4] = nB[1]; triNorm[base + 5] = nB[2];
      triNorm[base + 6] = nC[0]; triNorm[base + 7] = nC[1]; triNorm[base + 8] = nC[2];

      triCount++;
    };

    const evalCambioSuperficie = (p: Pt3): number => {
      const f1 = evaluator.evalF1(p[0], p[1], p[2]);
      const f2 = evaluator.evalF2(p[0], p[1], p[2]);
      return operacion === 'diferencia' ? f1 + f2 : f1 - f2;
    };

    const emitTriConCorteExacto = (a: Pt3, b: Pt3, c: Pt3, cellH: number) => {
      if (operacion === 'smooth') {
        pushFinalTri(a, b, c);
        return;
      }

      const ga = evalCambioSuperficie(a);
      const gb = evalCambioSuperficie(b);
      const gc = evalCambioSuperficie(c);

      const posA = ga >= 0;
      const posB = gb >= 0;
      const posC = gc >= 0;
      if (posA === posB && posB === posC) {
        pushFinalTri(a, b, c);
        return;
      }

      let v0: Pt3, v1: Pt3, v2: Pt3;
      let g0: number, g1: number, g2: number;
      if (posA !== posB && posA !== posC) {
        v0 = a; g0 = ga; v1 = b; g1 = gb; v2 = c; g2 = gc;
      } else if (posB !== posA && posB !== posC) {
        v0 = b; g0 = gb; v1 = c; g1 = gc; v2 = a; g2 = ga;
      } else {
        v0 = c; g0 = gc; v1 = a; g1 = ga; v2 = b; g2 = gb;
      }

      const t01 = Math.max(0.01, Math.min(0.99, g0 / (g0 - g1)));
      const t02 = Math.max(0.01, Math.min(0.99, g0 / (g0 - g2)));

      const m01 = evaluator.proyectarSobreInterseccion(
        [v0[0] + t01 * (v1[0] - v0[0]), v0[1] + t01 * (v1[1] - v0[1]), v0[2] + t01 * (v1[2] - v0[2])],
        eps,
        cellH * 0.45
      );
      const m02 = evaluator.proyectarSobreInterseccion(
        [v0[0] + t02 * (v2[0] - v0[0]), v0[1] + t02 * (v2[1] - v0[1]), v0[2] + t02 * (v2[2] - v0[2])],
        eps,
        cellH * 0.45
      );

      pushFinalTri(v0, m01, m02);
      pushFinalTri(m01, v1, v2);
      pushFinalTri(m01, v2, m02);
    };

    const cx = new Float32Array(8);
    const cy = new Float32Array(8);
    const cz = new Float32Array(8);
    const insideIdx = new Int32Array(4);
    const outsideIdx = new Int32Array(4);

    const extraerCelda = (
      x0: number,
      y0: number,
      z0: number,
      cellH: number,
      cornersVal: Float32Array
    ) => {
      for (let c = 0; c < 8; c++) {
        const [dx, dy, dz] = CORNER_OFFSETS[c];
        cx[c] = x0 + dx * cellH;
        cy[c] = y0 + dy * cellH;
        cz[c] = z0 + dz * cellH;
      }
      this.edgeCache.fill(null);

      const getEdgeVert = (u: number, v: number): Pt3 => {
        const key = u < v ? (u << 3) | v : (v << 3) | u;
        let pt = this.edgeCache[key];
        if (!pt) {
          const raw = this.interpArista(
            cx[u], cy[u], cz[u], cornersVal[u],
            cx[v], cy[v], cz[v], cornersVal[v]
          );
          pt = evaluator.proyectarSobreRamaPropia(raw, eps * 0.4, boxLimit, cellH * 0.25);
          this.edgeCache[key] = pt;
        }
        return pt;
      };

      for (let t = 0; t < 6; t++) {
        const tet = KUHN_TETS[t];
        let nIn = 0;
        let nOut = 0;
        for (let k = 0; k < 4; k++) {
          const vi = tet[k];
          if (cornersVal[vi] <= 0) insideIdx[nIn++] = vi;
          else outsideIdx[nOut++] = vi;
        }
        if (nIn === 0 || nIn === 4) continue;

        if (nIn === 1) {
          const i0 = insideIdx[0];
          const o0 = outsideIdx[0], o1 = outsideIdx[1], o2 = outsideIdx[2];
          emitTriConCorteExacto(getEdgeVert(i0, o0), getEdgeVert(i0, o1), getEdgeVert(i0, o2), cellH);
        } else if (nIn === 3) {
          const o0 = outsideIdx[0];
          const i0 = insideIdx[0], i1 = insideIdx[1], i2 = insideIdx[2];
          emitTriConCorteExacto(getEdgeVert(o0, i0), getEdgeVert(o0, i1), getEdgeVert(o0, i2), cellH);
        } else {
          const i0 = insideIdx[0], i1 = insideIdx[1];
          const o0 = outsideIdx[0], o1 = outsideIdx[1];
          const p00 = getEdgeVert(i0, o0);
          const p01 = getEdgeVert(i0, o1);
          const p11 = getEdgeVert(i1, o1);
          const p10 = getEdgeVert(i1, o0);
          emitTriConCorteExacto(p00, p01, p11, cellH);
          emitTriConCorteExacto(p00, p11, p10, cellH);
        }
      }
    };

    const subCv = new Float32Array(8);
    const subdividirCelda = (x0: number, y0: number, z0: number, sub: 2 | 4) => {
      const subP1 = sub + 1;
      const subH = h / sub;
      const buf = sub === 4 ? this.subGrid4 : this.subGrid2;

      for (let sx = 0; sx <= sub; sx++) {
        const px = x0 + sx * subH;
        for (let sy = 0; sy <= sub; sy++) {
          const py = y0 + sy * subH;
          for (let sz = 0; sz <= sub; sz++) {
            const pz = z0 + sz * subH;
            const box = Math.max(Math.abs(px), Math.abs(py), Math.abs(pz)) - boxLimit;
            const raw = Math.max(
              evaluator.combinarCSG(evaluator.evalF1(px, py, pz), evaluator.evalF2(px, py, pz)),
              box
            );
            buf[(sx * subP1 + sy) * subP1 + sz] =
              Math.abs(raw) < 1e-6 ? (raw >= 0 ? 1e-6 : -1e-6) : raw;
          }
        }
      }

      for (let sx = 0; sx < sub; sx++) {
        for (let sy = 0; sy < sub; sy++) {
          for (let sz = 0; sz < sub; sz++) {
            let sIn = false;
            let sOut = false;
            for (let c = 0; c < 8; c++) {
              const [dx, dy, dz] = CORNER_OFFSETS[c];
              const v = buf[((sx + dx) * subP1 + (sy + dy)) * subP1 + (sz + dz)];
              subCv[c] = v;
              if (v <= 0) sIn = true;
              else sOut = true;
            }
            if (sIn && sOut) {
              extraerCelda(x0 + sx * subH, y0 + sy * subH, z0 + sz * subH, subH, subCv);
            }
          }
        }
      }
    };

    const cv = new Float32Array(8);
    const coreBand = h * 1.25;
    const haloBand = h * 2.1;

    for (let ix = 0; ix < N; ix++) {
      const x0 = -L + ix * h;
      for (let iy = 0; iy < N; iy++) {
        const y0 = -L + iy * h;
        for (let iz = 0; iz < N; iz++) {
          const z0 = -L + iz * h;

          let anyIn = false;
          let anyOut = false;
          let minAbsF1 = Infinity;
          let minAbsF2 = Infinity;

          for (let c = 0; c < 8; c++) {
            const [dx, dy, dz] = CORNER_OFFSETS[c];
            const gIdx = (ix + dx) * strideX + (iy + dy) * strideY + (iz + dz);
            const val = this.gridF[gIdx];
            cv[c] = val;
            if (val <= 0) anyIn = true;
            else anyOut = true;

            const a1 = Math.abs(this.gridF1[gIdx]);
            const a2 = Math.abs(this.gridF2[gIdx]);
            if (a1 < minAbsF1) minAbsF1 = a1;
            if (a2 < minAbsF2) minAbsF2 = a2;
          }

          const inCore = minAbsF1 < coreBand && minAbsF2 < coreBand;
          const inHalo = !inCore && minAbsF1 < haloBand && minAbsF2 < haloBand;

          if (!anyIn && !inCore && !inHalo) continue;
          if (!anyOut && !inCore && !inHalo) continue;

          if (inCore) {
            subdividirCelda(x0, y0, z0, highQuality ? 4 : 2);
          } else if (inHalo && highQuality) {
            subdividirCelda(x0, y0, z0, 2);
          } else {
            extraerCelda(x0, y0, z0, h, cv);
          }
        }
      }
    }

    return triCount;
  }
}