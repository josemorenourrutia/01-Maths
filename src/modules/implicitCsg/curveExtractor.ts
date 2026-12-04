import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, fromThreePt, type ImplicitEvaluator, type Pt3, toThree } from './types';

const CORNER_OFFSETS: [number, number, number][] = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]
];

const KUHN_TETS: [number, number, number, number][] = [
  [0, 1, 3, 7], [0, 1, 5, 7], [0, 4, 5, 7],
  [0, 4, 6, 7], [0, 2, 6, 7], [0, 2, 3, 7]
];

interface PolylineChain {
  pts: Pt3[];
  closed: boolean;
  junctions: Pt3[];
}

function construirCadenasPolilineas(
  segA: Pt3[],
  segB: Pt3[],
  tol: number,
  bridgeDist: number,
  refineJunction: (p: Pt3) => Pt3
): PolylineChain[] {
  const nSegs = segA.length;
  if (nSegs === 0) return [];

  const cellSize = Math.max(tol * 2, 1e-4);
  const invCell = 1 / cellSize;
  const buckets = new Map<string, number[]>();
  const verts: Pt3[] = [];
  const adj: number[][] = [];

  const getOrAddVertex = (p: Pt3): number => {
    const ix = Math.round(p[0] * invCell);
    const iy = Math.round(p[1] * invCell);
    const iz = Math.round(p[2] * invCell);

    let bestIdx = -1;
    let bestD2 = tol * tol;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const key = `${ix + dx},${iy + dy},${iz + dz}`;
          const list = buckets.get(key);
          if (!list) continue;
          for (const vi of list) {
            const q = verts[vi];
            const d2 = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestIdx = vi;
            }
          }
        }
      }
    }

    if (bestIdx !== -1) return bestIdx;

    const idx = verts.length;
    verts.push(p);
    adj.push([]);
    const key = `${ix},${iy},${iz}`;
    const list = buckets.get(key);
    if (list) list.push(idx);
    else buckets.set(key, [idx]);
    return idx;
  };

  const edgeSet = new Set<string>();
  const addEdge = (u: number, v: number) => {
    if (u === v) return;
    const eKey = u < v ? `${u}_${v}` : `${v}_${u}`;
    if (edgeSet.has(eKey)) return;
    edgeSet.add(eKey);
    adj[u].push(v);
    adj[v].push(u);
  };

  for (let i = 0; i < nSegs; i++) {
    addEdge(getOrAddVertex(segA[i]), getOrAddVertex(segB[i]));
  }

  const maxBridgeD2 = bridgeDist * bridgeDist;
  for (let u = 0; u < verts.length; u++) {
    if (adj[u].length !== 1) continue;
    const pu = verts[u];
    const pPrev = verts[adj[u][0]];
    let dirUx = pu[0] - pPrev[0];
    let dirUy = pu[1] - pPrev[1];
    let dirUz = pu[2] - pPrev[2];
    const lenU = Math.hypot(dirUx, dirUy, dirUz) || 1;
    dirUx /= lenU; dirUy /= lenU; dirUz /= lenU;

    let bestV = -1;
    let bestD2 = maxBridgeD2;

    for (let v = 0; v < verts.length; v++) {
      if (v === u || v === adj[u][0]) continue;
      if (adj[v].length !== 1 && adj[v].length < 3) continue;
      const pv = verts[v];
      const vx = pv[0] - pu[0];
      const vy = pv[1] - pu[1];
      const vz = pv[2] - pu[2];
      const d2 = vx * vx + vy * vy + vz * vz;
      if (d2 >= bestD2 || d2 < 1e-10) continue;

      const d = Math.sqrt(d2);
      const align = (dirUx * vx + dirUy * vy + dirUz * vz) / d;
      if (align > 0.35) {
        bestD2 = d2;
        bestV = v;
      }
    }
    if (bestV !== -1) addEdge(u, bestV);
  }

  const junctions: Pt3[] = [];
  for (let v = 0; v < verts.length; v++) {
    if (adj[v].length >= 3) {
      const oldPt = verts[v];
      const newPt = refineJunction(oldPt);
      verts[v] = newPt;
      junctions.push(newPt);

      // Propagar suavemente el desplazamiento del nodo crítico a los 3 primeros vecinos de cada brazo
      const shiftX = newPt[0] - oldPt[0];
      const shiftY = newPt[1] - oldPt[1];
      const shiftZ = newPt[2] - oldPt[2];

      for (const nb of adj[v]) {
        let prev = v;
        let curr = nb;
        for (let step = 1; step <= 3; step++) {
          if (adj[curr].length !== 2) break;
          const w = (4 - step) / 4;
          verts[curr] = [
            verts[curr][0] + w * shiftX,
            verts[curr][1] + w * shiftY,
            verts[curr][2] + w * shiftZ
          ];
          const next = adj[curr][0] === prev ? adj[curr][1] : adj[curr][0];
          prev = curr;
          curr = next;
        }
      }
    }
  }

  const visitedEdges = new Set<string>();
  const markEdge = (u: number, v: number) => visitedEdges.add(u < v ? `${u}_${v}` : `${v}_${u}`);
  const isEdgeVisited = (u: number, v: number) => visitedEdges.has(u < v ? `${u}_${v}` : `${v}_${u}`);

  const chains: PolylineChain[] = [];

  const walkFrom = (start: number, next: number) => {
    markEdge(start, next);
    const chainIdx: number[] = [start, next];
    let prev = start;
    let curr = next;

    while (true) {
      if (adj[curr].length >= 3) break;

      const neighbors = adj[curr];
      let bestNext = -1;
      let bestScore = -2;

      const pPrev = verts[prev];
      const pCurr = verts[curr];
      let dirX = pCurr[0] - pPrev[0];
      let dirY = pCurr[1] - pPrev[1];
      let dirZ = pCurr[2] - pPrev[2];
      const dLen = Math.hypot(dirX, dirY, dirZ) || 1;
      dirX /= dLen; dirY /= dLen; dirZ /= dLen;

      for (const cand of neighbors) {
        if (cand === prev || isEdgeVisited(curr, cand)) continue;
        const pCand = verts[cand];
        let cx = pCand[0] - pCurr[0];
        let cy = pCand[1] - pCurr[1];
        let cz = pCand[2] - pCurr[2];
        const cLen = Math.hypot(cx, cy, cz) || 1;
        cx /= cLen; cy /= cLen; cz /= cLen;

        const cosAngle = dirX * cx + dirY * cy + dirZ * cz;
        if (cosAngle > bestScore) {
          bestScore = cosAngle;
          bestNext = cand;
        }
      }

      if (bestNext === -1 || bestScore < -0.92) break;

      markEdge(curr, bestNext);
      chainIdx.push(bestNext);
      if (bestNext === start) break;
      prev = curr;
      curr = bestNext;
    }

    if (chainIdx.length >= 2) {
      const closed = chainIdx.length >= 3 && chainIdx[0] === chainIdx[chainIdx.length - 1];
      const rawPts = (closed ? chainIdx.slice(0, -1) : chainIdx).map((vi) => verts[vi]);

      let pts = rawPts;
      if (pts.length >= 4) {
        for (let pass = 0; pass < 2; pass++) {
          const nextPts: Pt3[] = new Array(pts.length);
          for (let k = 0; k < pts.length; k++) {
            if (!closed && (k === 0 || k === pts.length - 1)) {
              nextPts[k] = pts[k];
              continue;
            }
            const pPrev = pts[(k - 1 + pts.length) % pts.length];
            const pCurr = pts[k];
            const pNext = pts[(k + 1) % pts.length];
            nextPts[k] = [
              0.25 * pPrev[0] + 0.5 * pCurr[0] + 0.25 * pNext[0],
              0.25 * pPrev[1] + 0.5 * pCurr[1] + 0.25 * pNext[1],
              0.25 * pPrev[2] + 0.5 * pCurr[2] + 0.25 * pNext[2]
            ];
          }
          pts = nextPts;
        }
      }
      chains.push({ pts, closed, junctions });
    }
  };

  for (let v = 0; v < verts.length; v++) {
    if (adj[v].length !== 2) {
      for (const nb of adj[v]) {
        if (!isEdgeVisited(v, nb)) walkFrom(v, nb);
      }
    }
  }

  for (let v = 0; v < verts.length; v++) {
    for (const nb of adj[v]) {
      if (!isEdgeVisited(v, nb)) walkFrom(v, nb);
    }
  }

  return chains;
}

export function reconstruirCurvaInterseccion(
  N: number,
  gridS1: Float32Array,
  evaluator: ImplicitEvaluator,
  tubeGroup: THREE.Group,
  tubeMat: THREE.Material
): void {
  const L = DOMAIN_MAX;
  const strideY = N + 1;
  const strideX = (N + 1) * (N + 1);
  const h = (2 * L) / N;
  const boxLimit = L - 1.2 * h;
  const eps = h * 0.35;

  const segA: Pt3[] = [];
  const segB: Pt3[] = [];

  const interpAristaS1 = (
    ax: number, ay: number, az: number, va: number,
    bx: number, by: number, bz: number, vb: number
  ): Pt3 => {
    if (ax > bx || (ax === bx && (ay > by || (ay === by && az > bz)))) {
      const tx = ax; ax = bx; bx = tx;
      const ty = ay; ay = by; by = ty;
      const tz = az; az = bz; bz = tz;
      const tv = va; va = vb; vb = tv;
    }
    const denom = va - vb;
    const t = Math.max(0.015, Math.min(0.985, Math.abs(denom) < 1e-14 ? 0.5 : va / denom));
    return [ax + t * (bx - ax), ay + t * (by - ay), az + t * (bz - az)];
  };

  const evalF2Perturbado = (p: Pt3): number => {
    const v = evaluator.evalF2(p[0], p[1], p[2]);
    return Math.abs(v) < 1e-7 ? (v >= 0 ? 1e-7 : -1e-7) : v;
  };

  const interpCeroF2 = (p: Pt3, vp: number, q: Pt3, vq: number): Pt3 => {
    if (p[0] > q[0] || (p[0] === q[0] && (p[1] > q[1] || (p[1] === q[1] && p[2] > q[2])))) {
      const tp = p; p = q; q = tp;
      const tv = vp; vp = vq; vq = tv;
    }
    const t = vp / (vp - vq);
    const raw: Pt3 = [
      p[0] + t * (q[0] - p[0]),
      p[1] + t * (q[1] - p[1]),
      p[2] + t * (q[2] - p[2])
    ];
    return evaluator.proyectarSobreInterseccion(raw, eps, h * 0.25);
  };

  const cortarTrianguloS1ConF2 = (a: Pt3, b: Pt3, c: Pt3) => {
    const va = evalF2Perturbado(a);
    const vb = evalF2Perturbado(b);
    const vc = evalF2Perturbado(c);

    const inA = va <= 0;
    const inB = vb <= 0;
    const inC = vc <= 0;
    if (inA === inB && inB === inC) return;

    let v0: Pt3, v1: Pt3, v2: Pt3;
    let f0: number, f1: number, f2: number;
    if (inA !== inB && inA !== inC) {
      v0 = a; f0 = va; v1 = b; f1 = vb; v2 = c; f2 = vc;
    } else if (inB !== inA && inB !== inC) {
      v0 = b; f0 = vb; v1 = c; f1 = vc; v2 = a; f2 = va;
    } else {
      v0 = c; f0 = vc; v1 = a; f1 = va; v2 = b; f2 = vb;
    }

    const p1 = interpCeroF2(v0, f0, v1, f1);
    const p2 = interpCeroF2(v0, f0, v2, f2);

    const mx = (p1[0] + p2[0]) * 0.5;
    const my = (p1[1] + p2[1]) * 0.5;
    const mz = (p1[2] + p2[2]) * 0.5;
    if (Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz)) >= boxLimit - eps * 0.5) return;

    segA.push(toThree(p1));
    segB.push(toThree(p2));
  };

  const scx = new Float32Array(8);
  const scy = new Float32Array(8);
  const scz = new Float32Array(8);
  const scv = new Float32Array(8);
  const sIn = new Int32Array(4);
  const sOut = new Int32Array(4);

  for (let ix = 0; ix < N; ix++) {
    const x0 = -L + ix * h;
    for (let iy = 0; iy < N; iy++) {
      const y0 = -L + iy * h;
      for (let iz = 0; iz < N; iz++) {
        const z0 = -L + iz * h;

        let anyIn = false;
        let anyOut = false;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNER_OFFSETS[c];
          const val = gridS1[(ix + dx) * strideX + (iy + dy) * strideY + (iz + dz)];
          scv[c] = val;
          if (val <= 0) anyIn = true;
          else anyOut = true;
          scx[c] = x0 + dx * h;
          scy[c] = y0 + dy * h;
          scz[c] = z0 + dz * h;
        }
        if (!anyIn || !anyOut) continue;

        for (let t = 0; t < 6; t++) {
          const tet = KUHN_TETS[t];
          let nIn = 0;
          let nOut = 0;
          for (let k = 0; k < 4; k++) {
            const vi = tet[k];
            if (scv[vi] <= 0) sIn[nIn++] = vi;
            else sOut[nOut++] = vi;
          }
          if (nIn === 0 || nIn === 4) continue;

          if (nIn === 1) {
            const i0 = sIn[0];
            const o0 = sOut[0], o1 = sOut[1], o2 = sOut[2];
            cortarTrianguloS1ConF2(
              interpAristaS1(scx[i0], scy[i0], scz[i0], scv[i0], scx[o0], scy[o0], scz[o0], scv[o0]),
              interpAristaS1(scx[i0], scy[i0], scz[i0], scv[i0], scx[o1], scy[o1], scz[o1], scv[o1]),
              interpAristaS1(scx[i0], scy[i0], scz[i0], scv[i0], scx[o2], scy[o2], scz[o2], scv[o2])
            );
          } else if (nIn === 3) {
            const o0 = sOut[0];
            const i0 = sIn[0], i1 = sIn[1], i2 = sIn[2];
            cortarTrianguloS1ConF2(
              interpAristaS1(scx[o0], scy[o0], scz[o0], scv[o0], scx[i0], scy[i0], scz[i0], scv[i0]),
              interpAristaS1(scx[o0], scy[o0], scz[o0], scv[o0], scx[i1], scy[i1], scz[i1], scv[i1]),
              interpAristaS1(scx[o0], scy[o0], scz[o0], scv[o0], scx[i2], scy[i2], scz[i2], scv[i2])
            );
          } else {
            const i0 = sIn[0], i1 = sIn[1];
            const o0 = sOut[0], o1 = sOut[1];
            const p00 = interpAristaS1(scx[i0], scy[i0], scz[i0], scv[i0], scx[o0], scy[o0], scz[o0], scv[o0]);
            const p01 = interpAristaS1(scx[i0], scy[i0], scz[i0], scv[i0], scx[o1], scy[o1], scz[o1], scv[o1]);
            const p11 = interpAristaS1(scx[i1], scy[i1], scz[i1], scv[i1], scx[o1], scy[o1], scz[o1], scv[o1]);
            const p10 = interpAristaS1(scx[i1], scy[i1], scz[i1], scv[i1], scx[o0], scy[o0], scz[o0], scv[o0]);
            cortarTrianguloS1ConF2(p00, p01, p11);
            cortarTrianguloS1ConF2(p00, p11, p10);
          }
        }
      }
    }
  }

  const refineJunctionThree = (pThree: Pt3): Pt3 => {
    const mathPt = fromThreePt(pThree);
    const refined = evaluator.proyectarSobrePuntoCritico(mathPt, eps * 0.6, h * 0.65);
    return toThree(refined);
  };

  const chains = construirCadenasPolilineas(segA, segB, h * 0.05, h * 0.75, refineJunctionThree);
  const tubeRadius = 0.021;
  const junctionSphereGeo = new THREE.SphereGeometry(tubeRadius * 1.06, 12, 10);

  if (chains.length > 0) {
    for (const jPt of chains[0].junctions) {
      const jMesh = new THREE.Mesh(junctionSphereGeo, tubeMat);
      jMesh.position.set(jPt[0], jPt[1], jPt[2]);
      tubeGroup.add(jMesh);
    }
  }

  for (const chain of chains) {
    const vecs = chain.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve =
      vecs.length === 2
        ? new THREE.LineCurve3(vecs[0], vecs[1])
        : new THREE.CatmullRomCurve3(vecs, chain.closed, 'centripetal', 0.15);
    const tubularSegs = Math.min(360, Math.max(8, vecs.length * 3));
    const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, tubeRadius, 8, chain.closed);
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.frustumCulled = false;
    tubeGroup.add(tubeMesh);
  }
}

export function generarTubosDesdeSegmentos(
  segA: Pt3[],
  segB: Pt3[],
  tol: number,
  bridgeDist: number,
  tubeGroup: THREE.Group,
  tubeMat: THREE.Material,
  refineJunction?: (p: Pt3) => Pt3
): void {
  const identity = (p: Pt3): Pt3 => p;
  const chains = construirCadenasPolilineas(
    segA,
    segB,
    tol,
    bridgeDist,
    refineJunction ?? identity
  );

  const tubeRadius = 0.014;
  const junctionSphereGeo = new THREE.SphereGeometry(tubeRadius * 1.06, 12, 10);

  if (chains.length > 0) {
    for (const jPt of chains[0].junctions) {
      const jMesh = new THREE.Mesh(junctionSphereGeo, tubeMat);
      jMesh.position.set(jPt[0], jPt[1], jPt[2]);
      tubeGroup.add(jMesh);
    }
  }

  for (const chain of chains) {
    // Filtrar puntos consecutivos demasiado cercanos para evitar singularidades en CatmullRomCurve3
    const filtered: THREE.Vector3[] = [];
    for (const p of chain.pts) {
      const v = new THREE.Vector3(p[0], p[1], p[2]);
      if (filtered.length === 0 || filtered[filtered.length - 1].distanceToSquared(v) > 1e-5) {
        filtered.push(v);
      }
    }
    if (chain.closed && filtered.length > 2 && filtered[0].distanceToSquared(filtered[filtered.length - 1]) <= 1e-5) {
      filtered.pop();
    }
    if (filtered.length < 2) continue;

    const curve =
      filtered.length === 2
        ? new THREE.LineCurve3(filtered[0], filtered[1])
        : new THREE.CatmullRomCurve3(filtered, chain.closed, 'centripetal', 0.15);
    // const tubularSegs = Math.min(480, Math.max(8, filtered.length * 3));
    // const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, tubeRadius, 8, chain.closed);
    const tubularSegs = Math.min(220, Math.max(8, filtered.length * 2));
    const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, tubeRadius, 6, chain.closed);
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.frustumCulled = false;
    tubeGroup.add(tubeMesh);
  }
}