import * as THREE from 'three/webgpu';
import type { LabSceneContext } from '../core/webgpuScene';
import { HybridBvhCsgEngine } from './hybridCsg/bvhCsgEngine';
import { evalPrimitiva } from './implicitCsg/implicitMath';
import {
  DOMAIN_MAX,
  fromThreePt,
  type Module9State,
  type PrimitivaImplicita,
  type Pt3
} from './implicitCsg/types';
import {
  calcularMarcoLocalSuperficie,
  compilarEcuacionImplicita,
  construirMallaSuperficieAnalisis,
  setCustomImplicitFn,
  type DiffGeomMode,
  type DiffGeomState,
  type LocalSurfaceFrame,
  type SuperficieAnalisisTipo
} from './diffGeom/diffGeomMath';
import { DiffGeomVisualRig } from './diffGeom/diffGeomScene';

interface FrenetBranchData {
  curve: THREE.CatmullRomCurve3;
  closed: boolean;
  arcLength: number;
  positions: THREE.Vector3[];
  tangents: THREE.Vector3[];
  normals: THREE.Vector3[];
  binormals: THREE.Vector3[];
  bishopNormals: THREE.Vector3[];
  bishopBinormals: THREE.Vector3[];
  curvatures: number[];
  tubeMesh: THREE.Mesh;
}

const FRAME_SAMPLES = 360;

function proyectarEnInterseccionExacta(
  pThree: THREE.Vector3,
  s1Tipo: PrimitivaImplicita,
  r1: number,
  s2Tipo: PrimitivaImplicita,
  r2: number,
  tx: number,
  ty: number,
  tz: number
): THREE.Vector3 {
  let [x, y, z] = fromThreePt([pThree.x, pThree.y, pThree.z]);
  const h = 1e-4;
  const inv2h = 1 / (2 * h);

  const grad = (
    fn: (px: number, py: number, pz: number) => number,
    px: number,
    py: number,
    pz: number
  ): Pt3 => [
      (fn(px + h, py, pz) - fn(px - h, py, pz)) * inv2h,
      (fn(px, py + h, pz) - fn(px, py - h, pz)) * inv2h,
      (fn(px, py, pz + h) - fn(px, py, pz - h)) * inv2h
    ];

  const f1 = (px: number, py: number, pz: number) => evalPrimitiva(s1Tipo, r1, px, py, pz);
  const f2 = (px: number, py: number, pz: number) =>
    evalPrimitiva(s2Tipo, r2, px - tx, py - ty, pz - tz);

  for (let iter = 0; iter < 4; iter++) {
    const v1 = f1(x, y, z);
    const v2 = f2(x, y, z);
    if (Math.abs(v1) < 1e-6 && Math.abs(v2) < 1e-6) break;

    const g1 = grad(f1, x, y, z);
    const g2 = grad(f2, x, y, z);

    const a11 = g1[0] * g1[0] + g1[1] * g1[1] + g1[2] * g1[2];
    const a12 = g1[0] * g2[0] + g1[1] * g2[1] + g1[2] * g2[2];
    const a22 = g2[0] * g2[0] + g2[1] * g2[1] + g2[2] * g2[2];
    const det = a11 * a22 - a12 * a12;
    if (det < 1e-10) break;

    const l1 = (v1 * a22 - v2 * a12) / det;
    const l2 = (a11 * v2 - a12 * v1) / det;

    x -= l1 * g1[0] + l2 * g2[0];
    y -= l1 * g1[1] + l2 * g2[1];
    z -= l1 * g1[2] + l2 * g2[2];
  }

  return new THREE.Vector3(x, z, -y);
}

function construirRamasFrenet(
  segA: Pt3[],
  segB: Pt3[],
  s1Tipo: PrimitivaImplicita,
  r1: number,
  s2Tipo: PrimitivaImplicita,
  r2: number,
  tx: number,
  ty: number,
  tz: number
): FrenetBranchData[] {
  const n = segA.length;
  if (n === 0) return [];

  const qKey = (p: Pt3) =>
    `${Math.round(p[0] * 60)}_${Math.round(p[1] * 60)}_${Math.round(p[2] * 60)}`;

  const cellToSegs = new Map<string, number[]>();
  const addCell = (k: string, idx: number) => {
    const arr = cellToSegs.get(k);
    if (arr) arr.push(idx);
    else cellToSegs.set(k, [idx]);
  };

  for (let i = 0; i < n; i++) {
    addCell(qKey(segA[i]), i);
    addCell(qKey(segB[i]), i);
  }

  const visitedSeg = new Uint8Array(n);
  const branches: FrenetBranchData[] = [];
  const tubeMat = new THREE.MeshStandardMaterial({
    color: '#f43f5e',
    emissive: '#be123c',
    emissiveIntensity: 0.35,
    roughness: 0.3
  });

  for (let seedSeg = 0; seedSeg < n; seedSeg++) {
    if (visitedSeg[seedSeg]) continue;

    const queue: number[] = [seedSeg];
    visitedSeg[seedSeg] = 1;
    const rawPts: THREE.Vector3[] = [];

    while (queue.length > 0) {
      const sIdx = queue.pop()!;
      const a = segA[sIdx];
      const b = segB[sIdx];
      rawPts.push(new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2]));

      for (const k of [qKey(a), qKey(b)]) {
        const neighbors = cellToSegs.get(k);
        if (!neighbors) continue;
        for (const nb of neighbors) {
          if (!visitedSeg[nb]) {
            visitedSeg[nb] = 1;
            queue.push(nb);
          }
        }
      }
    }

    if (rawPts.length < 10) continue;

    const uniqueExact: THREE.Vector3[] = [];
    const minDist = 0.045;

    for (const rp of rawPts) {
      const ep = proyectarEnInterseccionExacta(rp, s1Tipo, r1, s2Tipo, r2, tx, ty, tz);
      let isDup = false;
      for (let j = 0; j < uniqueExact.length; j++) {
        if (uniqueExact[j].distanceToSquared(ep) < minDist * minDist) {
          isDup = true;
          break;
        }
      }
      if (!isDup) uniqueExact.push(ep);
    }

    if (uniqueExact.length < 6) continue;

    let startIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < uniqueExact.length; i++) {
      let closeNeighbors = 0;
      for (let j = 0; j < uniqueExact.length; j++) {
        if (i !== j && uniqueExact[i].distanceTo(uniqueExact[j]) < 0.16) {
          closeNeighbors++;
        }
      }
      if (closeNeighbors < bestScore) {
        bestScore = closeNeighbors;
        startIdx = i;
      }
    }

    const used = new Uint8Array(uniqueExact.length);
    const ordered: THREE.Vector3[] = [uniqueExact[startIdx]];
    used[startIdx] = 1;
    let prevDir: THREE.Vector3 | null = null;

    while (ordered.length < uniqueExact.length) {
      const curr = ordered[ordered.length - 1];
      let bestIdx = -1;
      let bestCost = Infinity;

      for (let i = 0; i < uniqueExact.length; i++) {
        if (used[i]) continue;
        const stepVec = new THREE.Vector3().subVectors(uniqueExact[i], curr);
        const dist = stepVec.length();
        if (dist > 0.28) continue;

        let cost = dist;
        if (prevDir && dist > 1e-5) {
          const cosAngle = prevDir.dot(stepVec.clone().divideScalar(dist));
          if (cosAngle < -0.15) continue;
          cost = dist * (1.4 - 0.4 * cosAngle);
        }

        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = i;
        }
      }

      if (bestIdx === -1) break;
      const nextPt = uniqueExact[bestIdx];
      prevDir = new THREE.Vector3().subVectors(nextPt, curr).normalize();
      ordered.push(nextPt);
      used[bestIdx] = 1;
    }

    if (ordered.length < 6) continue;

    const gapClose = ordered[0].distanceTo(ordered[ordered.length - 1]);
    const closed = gapClose < 0.24 && ordered.length >= 10;

    const smoothedPts = ordered.map((pt, idx) => {
      const m = ordered.length;
      if (!closed && (idx === 0 || idx === m - 1)) return pt.clone();
      const prev = ordered[(idx - 1 + m) % m];
      const next = ordered[(idx + 1) % m];
      return new THREE.Vector3()
        .addScaledVector(prev, 0.2)
        .addScaledVector(pt, 0.6)
        .addScaledVector(next, 0.2);
    });

    const curve = new THREE.CatmullRomCurve3(smoothedPts, closed, 'centripetal', 0.5);
    const arcLength = curve.getLength();

    const positions: THREE.Vector3[] = [];
    const tangents: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    const binormals: THREE.Vector3[] = [];
    const curvatures: number[] = [];

    const du = 0.022;
    const sampleAt = (uVal: number): THREE.Vector3 => {
      const uWrapped = closed
        ? ((uVal % 1) + 1) % 1
        : THREE.MathUtils.clamp(uVal, 0, 1);
      return curve.getPointAt(uWrapped);
    };

    let prevB = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i <= FRAME_SAMPLES; i++) {
      const u = i / FRAME_SAMPLES;
      const p0 = sampleAt(u);
      const pPlus = sampleAt(u + du);
      const pMinus = sampleAt(u - du);

      const d1 = new THREE.Vector3().subVectors(pPlus, pMinus).multiplyScalar(1 / (2 * du));
      const d2 = new THREE.Vector3()
        .addVectors(pPlus, pMinus)
        .addScaledVector(p0, -2)
        .multiplyScalar(1 / (du * du));

      const T = d1.clone().normalize();
      const cross12 = new THREE.Vector3().crossVectors(d1, d2);
      const d1Len = d1.length();
      const kappa = d1Len > 1e-6 ? cross12.length() / (d1Len * d1Len * d1Len) : 0;

      let B: THREE.Vector3;
      if (cross12.length() > 1e-4) {
        B = cross12.normalize();
      } else {
        B = prevB.clone().addScaledVector(T, -prevB.dot(T)).normalize();
      }
      prevB = B.clone();

      const N = new THREE.Vector3().crossVectors(B, T).normalize();

      positions.push(p0);
      tangents.push(T);
      normals.push(N);
      binormals.push(B);
      curvatures.push(kappa);
    }

    const bishopNormals: THREE.Vector3[] = [];
    const bishopBinormals: THREE.Vector3[] = [];

    const t0 = tangents[0];
    const refUp = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    let bN = new THREE.Vector3().crossVectors(refUp, t0).normalize();
    let bB = new THREE.Vector3().crossVectors(t0, bN).normalize();

    bishopNormals.push(bN.clone());
    bishopBinormals.push(bB.clone());

    for (let i = 1; i <= FRAME_SAMPLES; i++) {
      const prevT = tangents[i - 1];
      const currT = tangents[i];
      const rotAxis = new THREE.Vector3().crossVectors(prevT, currT);
      const sinAngle = rotAxis.length();

      if (sinAngle > 1e-6) {
        rotAxis.divideScalar(sinAngle);
        const angle = Math.atan2(sinAngle, THREE.MathUtils.clamp(prevT.dot(currT), -1, 1));
        const q = new THREE.Quaternion().setFromAxisAngle(rotAxis, angle);
        bN.applyQuaternion(q);
      }

      bN.addScaledVector(currT, -bN.dot(currT)).normalize();
      bB = new THREE.Vector3().crossVectors(currT, bN).normalize();

      bishopNormals.push(bN.clone());
      bishopBinormals.push(bB.clone());
    }

    const tubeGeo = new THREE.TubeGeometry(
      curve,
      Math.min(280, smoothedPts.length * 4),
      0.015,
      12,
      closed
    );
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);

    branches.push({
      curve,
      closed,
      arcLength,
      positions,
      tangents,
      normals,
      binormals,
      bishopNormals,
      bishopBinormals,
      curvatures,
      tubeMesh
    });
  }

  branches.sort((a, b) => b.arcLength - a.arcLength);
  return branches;
}

export async function mountDiffGeomModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<() => void> {
  const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
  backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} · Análisis Diferencial`;

  lab.limpiarEscena(DOMAIN_MAX);

  // Bajar el GridHelper global de la escena a la cota del suelo topográfico (-DOMAIN_MAX * 1.45)
  const globalGrid =
    (lab.scene.getObjectByProperty('type', 'GridHelper') as THREE.Object3D | undefined) ??
    (lab.grupoEscena.getObjectByProperty('type', 'GridHelper') as THREE.Object3D | undefined);
  const originalGridY = globalGrid ? globalGrid.position.y : -DOMAIN_MAX;
  if (globalGrid) {
    globalGrid.position.y = -DOMAIN_MAX * 1.45 + 0.005;
  }

  const state: DiffGeomState = {
    modo: 'curvas_nivel',
    superficie: 'paraboloide_exp',
    parametro: 1.0,
    numNiveles: 11,
    mostrarProyeccionSuelo: true,
    mostrarPlanoCorte: true,
    mostrarGradienteSuelo: true,
    mostrarLineaDescenso: true,
    frenetPlay: true,
    frenetU: 0.0,
    frenetVelocidad: 0.14,
    frenetRama: 0,
    mostrarPlanoOsculador: true
  };

  let s1Frenet: PrimitivaImplicita = 'esfera';
  let s2Frenet: PrimitivaImplicita = 'cilindro_z';
  let txFrenet = 0.42;

  const moduleRoot = new THREE.Group();
  lab.grupoEscena.add(moduleRoot);

  const rig = new DiffGeomVisualRig();
  moduleRoot.add(rig.root);

  const surfaceMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    metalness: 0.08,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
  const surfaceMesh = new THREE.Mesh(new THREE.BufferGeometry(), surfaceMat);
  moduleRoot.add(surfaceMesh);

  const csgEngine = new HybridBvhCsgEngine();
  const intersectionGroup = new THREE.Group();
  const csgMeshMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    roughness: 0.4,
    metalness: 0.1,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const csgSolidMesh = new THREE.Mesh(new THREE.BufferGeometry(), csgMeshMat);
  intersectionGroup.add(csgSolidMesh);
  moduleRoot.add(intersectionGroup);

  let frenetBranches: FrenetBranchData[] = [];
  let lastCursorHit = new THREE.Vector3(0.45, 0.2, 0.35);
  let lastLocalFrame: LocalSurfaceFrame | null = null;

  panel.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;font-size:13px;">
      <h3 style="margin:0;font-size:15px;">11. Geometría Diferencial y Curvas de Nivel</h3>

      <label style="display:flex;flex-direction:column;gap:4px;">
        <strong>Modo de análisis:</strong>
        <select id="dgModo">
          <option value="curvas_nivel" selected>1. Curvas de nivel (3D + Suelo + Ratón)</option>
          <option value="plano_tangente">2. Punto, Normal y Plano Tangente</option>
          <option value="frenet_interseccion">3. Triedro de Frenet en Curva S₁ ∩ S₂</option>
        </select>
      </label>

      <div id="dgSingleSurfaceControls" style="display:flex;flex-direction:column;gap:8px;">
        <label style="display:flex;flex-direction:column;gap:4px;">
          <strong>Superficie (Explícita o Implícita):</strong>
          <select id="dgSuperficie">
            <optgroup label="Explícitas z = f(x, y)">
              <option value="paraboloide_exp" selected>Paraboloide elíptico z = a(x² + y²) - c</option>
              <option value="silla_montar">Paraboloide hiperbólico (Silla) z = a(x² - y²)</option>
              <option value="gaussiana">Campana Gaussiana z = A·exp(-k(x² + y²))</option>
              <option value="ondas_sin_cos">Superficie ondulatoria z = A·sin(1.4x)cos(1.4y)</option>
            </optgroup>
            <optgroup label="Implícitas F(x, y, z) = 0">
              <option value="esfera_imp">Esfera implícita x² + y² + z² = R²</option>
              <option value="toro_imp">Toro implícito (√(x²+y²) - R)² + z² = r²</option>
              <option value="hiperboloide_imp">Hiperboloide de una hoja</option>
              <option value="custom_imp">✏️ Ecuación implícita personalizada F(x,y,z)=0</option>
            </optgroup>
          </select>
        </label>

        <div id="dgCustomImpBox" style="display:none;flex-direction:column;gap:6px;padding:8px;border-radius:6px;background:rgba(30,41,59,0.7);border:1px solid #475569;">
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span style="font-size:12px;color:#cbd5e1;">Ecuación <strong>F(x, y, z) = 0</strong> (usa <code>x, y, z</code> y parámetro <code>a</code>):</span>
            <input id="dgCustomInput" type="text" value="x^2 + y^2 - z^2 = 0.35*a"
              style="background:#0f172a;border:1px solid #38bdf8;color:#f8fafc;padding:6px 8px;border-radius:5px;font-family:monospace;font-size:12.5px;" />
          </label>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="dgPresetBtn" data-eq="x^2 + y^2 - z^2 = 0.35*a" style="flex:1;padding:3px 6px;font-size:11px;">Hiperboloide</button>
            <button type="button" class="dgPresetBtn" data-eq="x^2 + y^2 - z^2 = -0.35*a" style="flex:1;padding:3px 6px;font-size:11px;">2 Hojas</button>
            <button type="button" class="dgPresetBtn" data-eq="x^4 + y^4 + z^4 = 1.2*a" style="flex:1;padding:3px 6px;font-size:11px;">Superelipsoide</button>
            <button type="button" class="dgPresetBtn" data-eq="sin(2*x) + cos(2*y) + sin(2*z) = 0.4*a" style="flex:1;padding:3px 6px;font-size:11px;">Giroide</button>
          </div>
          <button id="dgCustomApplyBtn" type="button" style="padding:5px 10px;background:#0284c7;color:#fff;border:none;border-radius:5px;cursor:pointer;font-weight:600;">
            Aplicar ecuación implícita
          </button>
          <div id="dgCustomErr" style="color:#f87171;font-size:11.5px;font-family:monospace;display:none;"></div>
        </div>

        <label style="display:flex;flex-direction:column;gap:2px;">
          <span>Parámetro de forma (a): <strong id="dgParamVal">1.00</strong></span>
          <input id="dgParam" type="range" min="0.55" max="1.45" step="0.02" value="1.00" />
        </label>

        <div id="dgContourOnlyControls" style="display:flex;flex-direction:column;gap:6px;">
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>Número de curvas de nivel fijas: <strong id="dgNivelesVal">11</strong></span>
            <input id="dgNiveles" type="range" min="3" max="21" step="2" value="11" />
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input id="dgShowFloor" type="checkbox" checked />
            <span>Proyectar mapa topográfico en el suelo</span>
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input id="dgShowSlice" type="checkbox" checked />
            <span>Mostrar plano horizontal z = z_cursor</span>
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input id="dgShowGrad" type="checkbox" checked />
            <span>Vector gradiente ∇f en el suelo (⊥ nivel)</span>
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input id="dgShowDescent" type="checkbox" checked />
            <span>Trayectoria de máximo descenso / ascenso (±∇f)</span>
          </label>
        </div>
      </div>

      <div id="dgFrenetControls" style="display:none;flex-direction:column;gap:8px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>Sólido S₁:</span>
            <select id="dgFrenetS1">
              <option value="esfera" selected>Esfera</option>
              <option value="toro">Toro</option>
              <option value="paraboloide">Paraboloide</option>
              <option value="cilindro_x">Cilindro X</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:2px;">
            <span>Sólido S₂:</span>
            <select id="dgFrenetS2">
              <option value="cilindro_z" selected>Cilindro Z</option>
              <option value="esfera">Esfera</option>
              <option value="cubo_suave">Cubo</option>
              <option value="paraboloide">Paraboloide</option>
            </select>
          </label>
        </div>

        <label style="display:flex;flex-direction:column;gap:2px;">
          <span>Desplazamiento X de S₂: <strong id="dgFrenetTxVal">0.42</strong></span>
          <input id="dgFrenetTx" type="range" min="-0.85" max="0.85" step="0.02" value="0.42" />
        </label>

        <div style="display:flex;gap:8px;align-items:center;">
          <button id="dgFrenetPlayBtn" type="button" style="padding:4px 10px;cursor:pointer;">
            ⏸ Pausar
          </button>
          <label style="flex:1;display:flex;flex-direction:column;gap:2px;">
            <span>Parámetro arco u: <strong id="dgFrenetUVal">0.00</strong></span>
            <input id="dgFrenetU" type="range" min="0" max="1" step="0.002" value="0" />
          </label>
        </div>

        <label style="display:flex;flex-direction:column;gap:2px;">
          <span>Marco móvil:</span>
          <select id="dgFrameType">
            <option value="bishop" selected>Bishop / Transporte Paralelo (sin saltos 180°)</option>
            <option value="frenet">Frenet-Serret clásico (gira 180° en inflexiones)</option>
          </select>
        </label>

        <label style="display:flex;align-items:center;gap:6px;">
          <input id="dgFrenetOsc" type="checkbox" checked />
          <span>Mostrar plano osculador (T, N)</span>
        </label>
      </div>

      <div id="dgReadout" style="padding:8px;border-radius:6px;background:rgba(15,23,42,0.75);border:1px solid #334155;font-family:monospace;font-size:11.5px;line-height:1.45;">
        Mueve el puntero sobre la superficie para inspeccionar...
      </div>
    </div>
  `;

  const elModo = panel.querySelector('#dgModo') as HTMLSelectElement;
  const elSuperficie = panel.querySelector('#dgSuperficie') as HTMLSelectElement;
  const elCustomBox = panel.querySelector('#dgCustomImpBox') as HTMLElement;
  const elCustomInput = panel.querySelector('#dgCustomInput') as HTMLInputElement;
  const elCustomApplyBtn = panel.querySelector('#dgCustomApplyBtn') as HTMLButtonElement;
  const elCustomErr = panel.querySelector('#dgCustomErr') as HTMLElement;
  const elParam = panel.querySelector('#dgParam') as HTMLInputElement;
  const elParamVal = panel.querySelector('#dgParamVal') as HTMLElement;
  const elNiveles = panel.querySelector('#dgNiveles') as HTMLInputElement;
  const elNivelesVal = panel.querySelector('#dgNivelesVal') as HTMLElement;
  const elShowFloor = panel.querySelector('#dgShowFloor') as HTMLInputElement;
  const elShowSlice = panel.querySelector('#dgShowSlice') as HTMLInputElement;
  const elShowGrad = panel.querySelector('#dgShowGrad') as HTMLInputElement;
  const elShowDescent = panel.querySelector('#dgShowDescent') as HTMLInputElement;
  const elSingleControls = panel.querySelector('#dgSingleSurfaceControls') as HTMLElement;
  const elContourOnly = panel.querySelector('#dgContourOnlyControls') as HTMLElement;
  const elFrenetControls = panel.querySelector('#dgFrenetControls') as HTMLElement;
  const elFrenetS1 = panel.querySelector('#dgFrenetS1') as HTMLSelectElement;
  const elFrenetS2 = panel.querySelector('#dgFrenetS2') as HTMLSelectElement;
  const elFrenetTx = panel.querySelector('#dgFrenetTx') as HTMLInputElement;
  const elFrenetTxVal = panel.querySelector('#dgFrenetTxVal') as HTMLElement;
  const elFrenetPlayBtn = panel.querySelector('#dgFrenetPlayBtn') as HTMLButtonElement;
  const elFrenetU = panel.querySelector('#dgFrenetU') as HTMLInputElement;
  const elFrenetUVal = panel.querySelector('#dgFrenetUVal') as HTMLElement;
  const elFrameType = panel.querySelector('#dgFrameType') as HTMLSelectElement;
  const elFrenetOsc = panel.querySelector('#dgFrenetOsc') as HTMLInputElement;
  const elReadout = panel.querySelector('#dgReadout') as HTMLElement;

  // const actualizarLeyenda = () => {
  //   if (state.modo === 'curvas_nivel') {
  //     hudLegend.innerHTML = `
  //       <strong>Curvas de nivel:</strong> Familia estática en 3D y proyectada en el suelo ·
  //       <span style="color:#fde047;">Amarillo:</span> cota z bajo el ratón ·
  //       <span style="color:#f97316;">Naranja:</span> descenso (-∇f) ·
  //       <span style="color:#fb7185;">Coral:</span> ascenso (+∇f)
  //     `;
  //   } else if (state.modo === 'plano_tangente') {
  //     hudLegend.innerHTML = `
  //       <strong>Geometría local:</strong> Mueve el ratón sobre la superficie ·
  //       <span style="color:#38bdf8;">Flecha azul:</span> Normal unitaria N = ∇F/‖∇F‖ ·
  //       <span style="color:#7dd3fc;">Plano:</span> Espacio tangente TₚS
  //     `;
  //   } else {
  //     hudLegend.innerHTML = `
  //       <strong>Triedro móvil en S₁ ∩ S₂:</strong>
  //       <span style="color:#ef4444;">T (Tangente)</span> ·
  //       <span style="color:#22c55e;">N (Normal)</span> ·
  //       <span style="color:#06b6d4;">B (Binormal = T × N)</span>
  //     `;
  //   }
  // };

  const actualizarLeyenda = () => {
    if (state.modo === 'curvas_nivel') {
      hudLegend.innerHTML = `
        <strong>Curvas de nivel:</strong> Familia estática en 3D y proyectada en el suelo ·
        <span style="color:#fde047;">Amarillo:</span> cota z bajo el ratón ·
        <span style="color:#ef4444;">Rojo:</span> descenso (-∇f) ·
        <span style="color:#34d399;">Verde:</span> ascenso (+∇f)
      `;
    } else if (state.modo === 'plano_tangente') {
      hudLegend.innerHTML = `
        <strong>Geometría local:</strong> Mueve el ratón sobre la superficie ·
        <span style="color:#38bdf8;">Flecha azul:</span> Normal unitaria N = ∇F/‖∇F‖ ·
        <span style="color:#7dd3fc;">Plano:</span> Espacio tangente TₚS
      `;
    } else {
      hudLegend.innerHTML = `
        <strong>Triedro móvil en S₁ ∩ S₂:</strong>
        <span style="color:#ef4444;">T (Tangente)</span> ·
        <span style="color:#22c55e;">N (Normal)</span> ·
        <span style="color:#06b6d4;">B (Binormal = T × N)</span>
      `;
    }
  };

  const actualizarTelemetria = () => {
    if (state.modo === 'frenet_interseccion') {
      const branch = frenetBranches[state.frenetRama];
      if (!branch) {
        elReadout.innerHTML = 'Sin intersección entre S₁ y S₂ para estos parámetros.';
        return;
      }
      const idx = Math.min(
        FRAME_SAMPLES,
        Math.max(0, Math.round(state.frenetU * FRAME_SAMPLES))
      );
      const useBishop = elFrameType.value === 'bishop';
      const nVec = useBishop ? branch.bishopNormals[idx] : branch.normals[idx];
      const bVec = useBishop ? branch.bishopBinormals[idx] : branch.binormals[idx];

      const pThree = branch.positions[idx];
      const [px, py, pz] = fromThreePt([pThree.x, pThree.y, pThree.z]);
      const T = fromThreePt([
        branch.tangents[idx].x,
        branch.tangents[idx].y,
        branch.tangents[idx].z
      ]);
      const N = fromThreePt([nVec.x, nVec.y, nVec.z]);
      const B = fromThreePt([bVec.x, bVec.y, bVec.z]);
      const kappa = branch.curvatures[idx];

      elReadout.innerHTML = `
        <div><strong>γ(u=${state.frenetU.toFixed(2)}):</strong> (${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)}) · <strong>κ:</strong> ${kappa.toFixed(2)}</div>
        <div style="color:#fca5a5;"><strong>T:</strong> (${T[0].toFixed(2)}, ${T[1].toFixed(2)}, ${T[2].toFixed(2)})</div>
        <div style="color:#86efac;"><strong>N:</strong> (${N[0].toFixed(2)}, ${N[1].toFixed(2)}, ${N[2].toFixed(2)})</div>
        <div style="color:#67e8f9;"><strong>B:</strong> (${B[0].toFixed(2)}, ${B[1].toFixed(2)}, ${B[2].toFixed(2)})</div>
      `;
      return;
    }

    if (!lastLocalFrame) return;
    const [px, py, pz] = lastLocalFrame.pMath;
    const [nx, ny, nz] = lastLocalFrame.normalMath;

    if (state.modo === 'curvas_nivel') {
      const [gx, gy] = lastLocalFrame.grad2DMath;
      elReadout.innerHTML = `
        <div><strong>Punto p:</strong> (${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)})</div>
        <div style="color:#fde047;"><strong>Cota activa:</strong> z = ${pz.toFixed(3)}</div>
        <div style="color:#fdba74;"><strong>∇ₓᵧF:</strong> (${gx.toFixed(2)}, ${gy.toFixed(2)}) · ‖∇‖ = ${lastLocalFrame.grad2DNorm.toFixed(2)}</div>
      `;
    } else {
      elReadout.innerHTML = `
        <div><strong>Punto p:</strong> (${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)})</div>
        <div style="color:#7dd3fc;"><strong>Normal N:</strong> (${nx.toFixed(3)}, ${ny.toFixed(3)}, ${nz.toFixed(3)})</div>
        <div><strong>Plano TₚS:</strong> ${nx.toFixed(2)}(x${px >= 0 ? '-' : '+'}${Math.abs(px).toFixed(2)}) + ${ny.toFixed(2)}(y${py >= 0 ? '-' : '+'}${Math.abs(py).toFixed(2)}) + ${nz.toFixed(2)}(z${pz >= 0 ? '-' : '+'}${Math.abs(pz).toFixed(2)}) = 0</div>
      `;
    }
  };

  const reconstruirSuperficieUnica = () => {
    surfaceMesh.geometry.dispose();
    surfaceMesh.geometry = construirMallaSuperficieAnalisis(state.superficie, state.parametro);
    rig.rebuildStaticContours(surfaceMesh.geometry, state.numNiveles);

    const ray = new THREE.Raycaster(
      new THREE.Vector3(lastCursorHit.x, DOMAIN_MAX * 2, lastCursorHit.z),
      new THREE.Vector3(0, -1, 0)
    );
    const hits = ray.intersectObject(surfaceMesh, false);
    const seed = hits.length > 0 ? hits[0].point : new THREE.Vector3(0.35, 0, 0.35);
    lastCursorHit.copy(seed);
    lastLocalFrame = calcularMarcoLocalSuperficie(state.superficie, state.parametro, seed);
    rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
    actualizarTelemetria();
  };

  const aplicarEcuacionPersonalizada = () => {
    const res = compilarEcuacionImplicita(elCustomInput.value);
    if (!res.ok || !res.fn) {
      elCustomErr.textContent = res.error ?? 'Ecuación no válida.';
      elCustomErr.style.display = 'block';
      return;
    }
    elCustomErr.style.display = 'none';
    setCustomImplicitFn(res.fn);
    reconstruirSuperficieUnica();
  };

  const actualizarFrenetEnU = () => {
    const branch = frenetBranches[state.frenetRama];
    if (!branch) {
      rig.frenetGroup.visible = false;
      actualizarTelemetria();
      return;
    }
    rig.frenetGroup.visible = state.modo === 'frenet_interseccion';
    const u = THREE.MathUtils.clamp(state.frenetU, 0, 1);
    const idx = Math.min(FRAME_SAMPLES, Math.max(0, Math.round(u * FRAME_SAMPLES)));

    const useBishop = elFrameType.value === 'bishop';
    const nVec = useBishop ? branch.bishopNormals[idx] : branch.normals[idx];
    const bVec = useBishop ? branch.bishopBinormals[idx] : branch.binormals[idx];

    rig.updateFrenetFrame(
      branch.positions[idx],
      branch.tangents[idx],
      nVec,
      bVec,
      state.mostrarPlanoOsculador
    );
    actualizarTelemetria();
  };

  const reconstruirInterseccionFrenet = () => {
    for (const b of frenetBranches) {
      intersectionGroup.remove(b.tubeMesh);
      b.tubeMesh.geometry.dispose();
    }
    frenetBranches = [];

    const csgState: Module9State = {
      operacion: 'interseccion',
      s1Tipo: s1Frenet,
      s2Tipo: s2Frenet,
      r1: 1.05,
      r2: 0.72,
      tx: txFrenet,
      ty: 0.25,
      tz: 0.15,
      smoothK: 0,
      mostrarSolido: true,
      mostrarWireframe: false,
      mostrarAristaCorte: true,
      mostrarGhostS1: false,
      mostrarGhostS2: false,
      mostrarGizmo: false
    };

    const res = csgEngine.evaluate(csgState, true);
    csgSolidMesh.geometry.dispose();
    csgSolidMesh.geometry = res.geometry;

    frenetBranches = construirRamasFrenet(
      res.segA,
      res.segB,
      s1Frenet,
      1.05,
      s2Frenet,
      0.72,
      txFrenet,
      0.25,
      0.15
    );
    for (const b of frenetBranches) {
      intersectionGroup.add(b.tubeMesh);
    }
    state.frenetRama = 0;
    actualizarFrenetEnU();
  };

  const sincronizarModoUI = () => {
    const isFrenet = state.modo === 'frenet_interseccion';
    elSingleControls.style.display = isFrenet ? 'none' : 'flex';
    elContourOnly.style.display = state.modo === 'curvas_nivel' ? 'flex' : 'none';
    elFrenetControls.style.display = isFrenet ? 'flex' : 'none';

    surfaceMesh.visible = !isFrenet;
    intersectionGroup.visible = isFrenet;

    if (isFrenet) {
      reconstruirInterseccionFrenet();
    } else if (lastLocalFrame) {
      rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
    }
    rig.syncVisibility(state);
    actualizarLeyenda();
    actualizarTelemetria();
  };

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const domElement = lab.renderer.domElement;

  const onPointerMove = (ev: PointerEvent) => {
    if (state.modo === 'frenet_interseccion') return;
    if (ev.buttons !== 0) return;

    const rect = domElement.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, lab.camera);
    const hits = raycaster.intersectObject(surfaceMesh, false);
    if (hits.length > 0) {
      lastCursorHit.copy(hits[0].point);
      lastLocalFrame = calcularMarcoLocalSuperficie(
        state.superficie,
        state.parametro,
        hits[0].point
      );
      rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
      actualizarTelemetria();
    }
  };

  domElement.addEventListener('pointermove', onPointerMove);

  elModo.addEventListener('change', () => {
    state.modo = elModo.value as DiffGeomMode;
    sincronizarModoUI();
  });

  elSuperficie.addEventListener('change', () => {
    state.superficie = elSuperficie.value as SuperficieAnalisisTipo;
    const isCustom = state.superficie === 'custom_imp';
    elCustomBox.style.display = isCustom ? 'flex' : 'none';
    if (isCustom) {
      aplicarEcuacionPersonalizada();
    } else {
      reconstruirSuperficieUnica();
    }
  });

  elCustomApplyBtn.addEventListener('click', aplicarEcuacionPersonalizada);
  elCustomInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') aplicarEcuacionPersonalizada();
  });

  panel.querySelectorAll('.dgPresetBtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eq = (btn as HTMLElement).dataset.eq;
      if (eq) {
        elCustomInput.value = eq;
        aplicarEcuacionPersonalizada();
      }
    });
  });

  elParam.addEventListener('input', () => {
    state.parametro = parseFloat(elParam.value);
    elParamVal.textContent = state.parametro.toFixed(2);
    reconstruirSuperficieUnica();
  });

  elNiveles.addEventListener('input', () => {
    state.numNiveles = parseInt(elNiveles.value, 10);
    elNivelesVal.textContent = String(state.numNiveles);
    rig.rebuildStaticContours(surfaceMesh.geometry, state.numNiveles);
  });

  elShowFloor.addEventListener('change', () => {
    state.mostrarProyeccionSuelo = elShowFloor.checked;
    if (lastLocalFrame) rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
  });

  elShowSlice.addEventListener('change', () => {
    state.mostrarPlanoCorte = elShowSlice.checked;
    rig.syncVisibility(state);
  });

  elShowGrad.addEventListener('change', () => {
    state.mostrarGradienteSuelo = elShowGrad.checked;
    if (lastLocalFrame) rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
  });

  elShowDescent.addEventListener('change', () => {
    state.mostrarLineaDescenso = elShowDescent.checked;
    if (lastLocalFrame) rig.updateCursorFrame(surfaceMesh.geometry, lastLocalFrame, state);
  });

  elFrenetS1.addEventListener('change', () => {
    s1Frenet = elFrenetS1.value as PrimitivaImplicita;
    reconstruirInterseccionFrenet();
  });

  elFrenetS2.addEventListener('change', () => {
    s2Frenet = elFrenetS2.value as PrimitivaImplicita;
    reconstruirInterseccionFrenet();
  });

  elFrenetTx.addEventListener('input', () => {
    txFrenet = parseFloat(elFrenetTx.value);
    elFrenetTxVal.textContent = txFrenet.toFixed(2);
    reconstruirInterseccionFrenet();
  });

  elFrenetPlayBtn.addEventListener('click', () => {
    state.frenetPlay = !state.frenetPlay;
    elFrenetPlayBtn.textContent = state.frenetPlay ? '⏸ Pausar' : '▶ Recorrer';
  });

  elFrenetU.addEventListener('input', () => {
    state.frenetU = parseFloat(elFrenetU.value);
    elFrenetUVal.textContent = state.frenetU.toFixed(2);
    actualizarFrenetEnU();
  });

  elFrameType.addEventListener('change', actualizarFrenetEnU);

  elFrenetOsc.addEventListener('change', () => {
    state.mostrarPlanoOsculador = elFrenetOsc.checked;
    actualizarFrenetEnU();
  });

  let rafId = 0;
  let lastTime = performance.now();
  const animateFrenet = (now: number) => {
    const dt = Math.min(0.05, (now - lastTime) * 0.001);
    lastTime = now;

    if (
      state.modo === 'frenet_interseccion' &&
      state.frenetPlay &&
      frenetBranches.length > 0
    ) {
      state.frenetU = (state.frenetU + dt * state.frenetVelocidad) % 1;
      elFrenetU.value = state.frenetU.toFixed(3);
      elFrenetUVal.textContent = state.frenetU.toFixed(2);
      actualizarFrenetEnU();
    }
    rafId = requestAnimationFrame(animateFrenet);
  };
  rafId = requestAnimationFrame(animateFrenet);

  reconstruirSuperficieUnica();
  sincronizarModoUI();

  return () => {
    if (globalGrid) {
      globalGrid.position.y = originalGridY;
    }
    cancelAnimationFrame(rafId);
    domElement.removeEventListener('pointermove', onPointerMove);
    lab.grupoEscena.remove(moduleRoot);
    surfaceMesh.geometry.dispose();
    surfaceMat.dispose();
    csgSolidMesh.geometry.dispose();
    csgMeshMat.dispose();
    for (const b of frenetBranches) {
      b.tubeMesh.geometry.dispose();
    }
    rig.dispose();
    csgEngine.dispose();
  };
}