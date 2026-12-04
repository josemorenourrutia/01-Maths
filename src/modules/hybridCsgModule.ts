import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';
import { HybridBvhCsgEngine } from './hybridCsg/bvhCsgEngine';
import { AdaptiveCsgMesher } from './implicitCsg/adaptiveMarchingTets';
import {
  generarTubosDesdeSegmentos,
  reconstruirCurvaInterseccion
} from './implicitCsg/curveExtractor';
import { actualizarGhostLayer, crearGhostLayer } from './implicitCsg/ghostPreview';
import { createImplicitEvaluator, obtenerInfoCSG } from './implicitCsg/implicitMath';
import {
  DOMAIN_MAX,
  fromThreePt,
  MAX_N,
  MAX_TRIS,
  type Module9State,
  type OperacionCSG,
  type PrimitivaImplicita,
  type Pt3,
  toThree
} from './implicitCsg/types';

type ModoMotorHibrido = 'auto' | 'bvh' | 'implicito';

export async function mountHybridCsgModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<() => void> {
  hudLegend.innerHTML = `
    <strong>10. CSG Híbrido (BVH Poligonal + Campo Implícito):</strong> Aristas exactas C⁰ y Smooth Blend C¹<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>10. CSG Híbrido (Poligonal + Implícito)</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        BVH-CSG exacto para booleanas vivas y Marching Tetrahedra para mezcla C¹
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Operación Booleana y Motor</div>
      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Operación CSG:</div>
      <select id="m10OpSelect" style="margin-bottom:8px;">
        <option value="diferencia">Diferencia (S₁ \\ S₂ — Corte Exacto C⁰)</option>
        <option value="interseccion">Intersección (S₁ ∩ S₂ — Volumen Común C⁰)</option>
        <option value="union">Unión (S₁ ∪ S₂ — Fusión C⁰)</option>
        <option value="smooth">Unión Suave (Smooth Blend C¹ — Implícito)</option>
      </select>

      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Selector de Motor:</div>
      <select id="m10EngineSelect" style="margin-bottom:8px;">
        <option value="auto">Híbrido Automático (BVH en C⁰ / Implícito en C¹)</option>
        <option value="bvh">Forzar Poligonal BVH-CSG (solo C⁰)</option>
        <option value="implicito">Forzar Campo Implícito (F(x,y,z) ≤ 0)</option>
      </select>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <div>
          <div style="font-size:11px; color:#38bdf8; margin-bottom:3px;">Sólido base S₁:</div>
          <select id="m10S1Select">
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Cubo / Supercuádrica</option>
            <option value="toro">Toroide</option>
            <option value="cilindro_z">Cilindro Z</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
        <div>
          <div style="font-size:11px; color:#c084fc; margin-bottom:3px;">Sólido operador S₂:</div>
          <select id="m10S2Select">
            <option value="cilindro_z">Cilindro Z</option>
            <option value="cilindro_x">Cilindro X</option>
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Cubo / Supercuádrica</option>
            <option value="toro">Toroide</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Formulación Matemática</div>
      <div class="math-out" id="m10OpRender" style="margin-bottom:6px;"></div>
      <div class="math-out" id="m10F1Render" style="margin-bottom:4px; font-size:11px;"></div>
      <div class="math-out" id="m10F2Render" style="margin-bottom:8px; font-size:11px;"></div>
      <div class="clasif-banner" id="m10Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m10TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m10TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Dimensiones y Mezcla</div>
      <div id="m10SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div class="card-title" style="margin-bottom:0;">4. Posición de S₂ (Gizmo 3D + Sliders)</div>
        <button type="button" id="m10BtnReset" style="padding:3px 8px; font-size:11px; background:#272730;">Centrar</button>
      </div>
      <div id="m10TransBox" style="display:flex; flex-direction:column; gap:7px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div class="card-title">5. Visualización</div>
      <div style="display:flex; flex-direction:column; gap:4px;">
        <label class="check-row"><input type="checkbox" id="m10ChkSolido" checked /> Mostrar sólido CSG resultante</label>
        <label class="check-row"><input type="checkbox" id="m10ChkArista" checked /> Resaltar arista exacta de intersección</label>
        <label class="check-row"><input type="checkbox" id="m10ChkGhostS2" checked /> Mostrar contorno de referencia S₂ (violeta)</label>
        <label class="check-row"><input type="checkbox" id="m10ChkGhostS1" /> Mostrar contorno de referencia S₁ (cian)</label>
        <label class="check-row"><input type="checkbox" id="m10ChkWire" /> Mostrar topología de triángulos (wireframe)</label>
        <label class="check-row"><input type="checkbox" id="m10ChkGizmo" checked /> Mostrar gizmo 3D en S₂</label>
      </div>
    </div>
  `;

  const opSelect = panel.querySelector('#m10OpSelect') as HTMLSelectElement;
  const engineSelect = panel.querySelector('#m10EngineSelect') as HTMLSelectElement;
  const s1Select = panel.querySelector('#m10S1Select') as HTMLSelectElement;
  const s2Select = panel.querySelector('#m10S2Select') as HTMLSelectElement;
  const opRender = panel.querySelector('#m10OpRender') as HTMLElement;
  const f1Render = panel.querySelector('#m10F1Render') as HTMLElement;
  const f2Render = panel.querySelector('#m10F2Render') as HTMLElement;
  const banner = panel.querySelector('#m10Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m10TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m10TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m10SlidersBox') as HTMLElement;
  const transBox = panel.querySelector('#m10TransBox') as HTMLElement;
  const btnReset = panel.querySelector('#m10BtnReset') as HTMLButtonElement;

  const chkSolido = panel.querySelector('#m10ChkSolido') as HTMLInputElement;
  const chkArista = panel.querySelector('#m10ChkArista') as HTMLInputElement;
  const chkGhostS2 = panel.querySelector('#m10ChkGhostS2') as HTMLInputElement;
  const chkGhostS1 = panel.querySelector('#m10ChkGhostS1') as HTMLInputElement;
  const chkWire = panel.querySelector('#m10ChkWire') as HTMLInputElement;
  const chkGizmo = panel.querySelector('#m10ChkGizmo') as HTMLInputElement;

  const state: Module9State = {
    operacion: 'diferencia',
    s1Tipo: 'esfera',
    s2Tipo: 'cilindro_z',
    r1: 2.3,
    r2: 1.15,
    smoothK: 0.45,
    tx: 0.75,
    ty: 0,
    tz: 0,
    mostrarSolido: true,
    mostrarGhostS1: false,
    mostrarGhostS2: true,
    mostrarWireframe: false,
    mostrarAristaCorte: true,
    mostrarGizmo: true
  };

  let modoMotor: ModoMotorHibrido = 'auto';

  const bvhEngine = new HybridBvhCsgEngine();
  const implicitEvaluator = createImplicitEvaluator(state);
  const implicitMesher = new AdaptiveCsgMesher();

  lab.limpiarEscena(DOMAIN_MAX);
  const prevNear = lab.camera.near;
  lab.camera.near = 0.04;
  lab.camera.updateProjectionMatrix();

  const csgMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0x3b0a14,
    emissiveIntensity: 0.55,
    side: THREE.DoubleSide,
    roughness: 0.35,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    wireframe: true,
    transparent: true,
    opacity: 0.22
  });

  // 1. Malla para el motor Poligonal BVH-CSG
  const bvhMesh = new THREE.Mesh(new THREE.BufferGeometry(), csgMat);
  bvhMesh.frustumCulled = false;
  bvhMesh.renderOrder = 1;
  lab.grupoEscena.add(bvhMesh);

  const bvhWireMesh = new THREE.Mesh(bvhMesh.geometry, wireMat);
  bvhWireMesh.frustumCulled = false;
  bvhWireMesh.renderOrder = 5;
  bvhWireMesh.visible = false;
  lab.grupoEscena.add(bvhWireMesh);

  // 2. Malla prealojada para el motor Implícito (Smooth Blend / comparación)
  const triPos = new Float32Array(MAX_TRIS * 9);
  const triNorm = new Float32Array(MAX_TRIS * 9);
  const impGeo = new THREE.BufferGeometry();
  impGeo.setAttribute('position', new THREE.BufferAttribute(triPos, 3));
  impGeo.setAttribute('normal', new THREE.BufferAttribute(triNorm, 3));

  const impMesh = new THREE.Mesh(impGeo, csgMat);
  impMesh.frustumCulled = false;
  impMesh.renderOrder = 1;
  impMesh.visible = false;
  lab.grupoEscena.add(impMesh);

  const impWireMesh = new THREE.Mesh(impGeo, wireMat);
  impWireMesh.frustumCulled = false;
  impWireMesh.renderOrder = 5;
  impWireMesh.visible = false;
  lab.grupoEscena.add(impWireMesh);

  // 3. Grupo de tubos continuos compartido por ambos motores para la arista de corte
  const tubeGroup = new THREE.Group();
  tubeGroup.renderOrder = 6;
  lab.grupoEscena.add(tubeGroup);

  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.1
  });

  const limpiarTubos = () => {
    while (tubeGroup.children.length > 0) {
      const child = tubeGroup.children[0] as THREE.Mesh;
      child.geometry.dispose();
      tubeGroup.remove(child);
    }
  };

  const ghostS1 = crearGhostLayer(lab.grupoEscena, 0x38bdf8, 0.13, 3);
  const ghostS2 = crearGhostLayer(lab.grupoEscena, 0xc084fc, 0.16, 4);

  const fromThree = (v: THREE.Vector3): Pt3 => [v.x, -v.z, v.y];
  const s2Anchor = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xc084fc })
  );
  s2Anchor.renderOrder = 8;
  lab.grupoEscena.add(s2Anchor);

  const transformControls = new TransformControls(lab.camera, lab.renderer.domElement);
  transformControls.setMode('translate');
  transformControls.setSize(0.75);
  transformControls.attach(s2Anchor);
  const gizmoHelper = transformControls.getHelper();
  lab.grupoEscena.add(gizmoHelper);

  let transInputs: Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }> | null = null;

  const sincronizarAnchor = () => {
    const [gx, gy, gz] = toThree([state.tx, state.ty, state.tz]);
    s2Anchor.position.set(gx, gy, gz);
  };

  const usarMotorBvh = (): boolean => {
    if (state.operacion === 'smooth') return false;
    if (modoMotor === 'bvh') return true;
    if (modoMotor === 'implicito') return false;
    return true;
  };

  const refineJunctionThree = (pThree: Pt3): Pt3 => {
    const mathPt = fromThreePt(pThree);
    const refined = implicitEvaluator.proyectarSobrePuntoCritico(mathPt, 0.03, 0.08);
    return toThree(refined);
  };

  const reconstruirCSG = (N = MAX_N, highQuality = true): string => {
    const esBvh = usarMotorBvh();
    limpiarTubos();

    if (esBvh) {
      impMesh.visible = false;
      impWireMesh.visible = false;

      const res = bvhEngine.evaluate(state);
      bvhMesh.geometry.dispose();
      bvhMesh.geometry = res.geometry;
      bvhWireMesh.geometry = res.geometry;

      if (state.mostrarAristaCorte && res.segA.length > 0) {
        generarTubosDesdeSegmentos(
          res.segA,
          res.segB,
          0.008,
          0.14,
          tubeGroup,
          tubeMat,
          refineJunctionThree
        );
      }

      bvhMesh.visible = state.mostrarSolido;
      bvhWireMesh.visible = state.mostrarWireframe;
      tubeGroup.visible = state.mostrarAristaCorte;

      return res.engineLabel;
    }

    bvhMesh.visible = false;
    bvhWireMesh.visible = false;

    implicitMesher.sampleGrid(N, implicitEvaluator);
    if (state.operacion !== 'smooth' && state.mostrarAristaCorte) {
      reconstruirCurvaInterseccion(N, implicitMesher.gridS1, implicitEvaluator, tubeGroup, tubeMat);
    }

    const triCount = implicitMesher.buildMesh(
      N,
      highQuality,
      state.operacion,
      implicitEvaluator,
      triPos,
      triNorm
    );
    impGeo.setDrawRange(0, triCount * 3);
    impGeo.attributes.position.needsUpdate = true;
    impGeo.attributes.normal.needsUpdate = true;

    impMesh.visible = state.mostrarSolido;
    impWireMesh.visible = state.mostrarWireframe;
    tubeGroup.visible = state.mostrarAristaCorte && state.operacion !== 'smooth';

    return 'Campo Implícito (Marching Tetrahedra)';
  };

  transformControls.addEventListener('dragging-changed', (ev) => {
    const dragging = Boolean(ev.value);
    lab.controls.enabled = !dragging;
    if (!dragging) reconstruirCSG(MAX_N, true);
  });

  transformControls.addEventListener('objectChange', () => {
    const [mx, my, mz] = fromThree(s2Anchor.position);
    const clamp = (v: number) => Math.max(-2.8, Math.min(2.8, v));
    state.tx = clamp(mx);
    state.ty = clamp(my);
    state.tz = clamp(mz);

    if (transInputs) {
      for (const k of ['tx', 'ty', 'tz'] as const) {
        transInputs[k].input.value = state[k].toFixed(2);
        transInputs[k].span.textContent = state[k].toFixed(2);
      }
    }
    actualizarEscena(false, 46, false);
  });

  let lastOp = '';
  let lastF1 = '';
  let lastF2 = '';

  const actualizarEscena = (syncAnchor = true, gridRes = MAX_N, highQuality = true) => {
    const info = obtenerInfoCSG(state);

    if (info.latexOp !== lastOp) {
      renderLatex(info.latexOp, opRender);
      lastOp = info.latexOp;
    }
    if (info.latexF1 !== lastF1) {
      renderLatex(info.latexF1, f1Render);
      lastF1 = info.latexF1;
    }
    if (info.latexF2 !== lastF2) {
      renderLatex(info.latexF2, f2Render);
      lastF2 = info.latexF2;
    }

    tipoNombre.textContent = info.titulo;
    tipoNombre.style.color = info.color;
    banner.style.borderLeftColor = info.color;
    csgMat.color.set(info.color);
    csgMat.emissive.set(info.color).multiplyScalar(0.18);
    tipoDetalle.textContent = info.detalle;

    if (syncAnchor) sincronizarAnchor();
    actualizarGhostLayer(ghostS1, state.s1Tipo, state.r1, 0, 0, 0);
    actualizarGhostLayer(ghostS2, state.s2Tipo, state.r2, state.tx, state.ty, state.tz);
    ghostS1.mesh.visible = state.mostrarGhostS1;
    ghostS2.mesh.visible = state.mostrarGhostS2;

    const motorActivo = reconstruirCSG(gridRes, highQuality);
    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Motor:</strong> ${motorActivo}`;
  };

  const construirSlidersForma = () => {
    slidersBox.innerHTML = '';
    const addSlider = (label: string, key: 'r1' | 'r2' | 'smoothK', min: number, max: number) => {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="0.02" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const span = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        state[key] = parseFloat(input.value);
        span.textContent = state[key].toFixed(2);
        actualizarEscena(false, 46, false);
      };
      input.onchange = () => actualizarEscena(false, MAX_N, true);
      slidersBox.appendChild(row);
    };

    addSlider('Dimensión / Radio de S₁ (r₁)', 'r1', 0.8, 3.0);
    addSlider('Dimensión / Radio de S₂ (r₂)', 'r2', 0.5, 2.8);
    if (state.operacion === 'smooth') addSlider('Factor de suavizado (k)', 'smoothK', 0.05, 1.4);
  };

  const construirSlidersTraslacion = () => {
    transBox.innerHTML = '';
    const map: Partial<Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }>> = {};
    const ejes: { key: 'tx' | 'ty' | 'tz'; label: string; color: string }[] = [
      { key: 'tx', label: 'Desplazamiento Δx', color: '#f43f5e' },
      { key: 'ty', label: 'Desplazamiento Δy', color: '#4ade80' },
      { key: 'tz', label: 'Desplazamiento Δz', color: '#38bdf8' }
    ];

    for (const { key, label, color } of ejes) {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:${color};">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="-2.6" max="2.6" step="0.02" value="${val}" style="width:100%; accent-color:${color}; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const span = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        let num = parseFloat(input.value);
        if (Math.abs(num) < 0.03) {
          num = 0;
          input.value = '0';
        }
        state[key] = num;
        span.textContent = num.toFixed(2);
        actualizarEscena(true, 46, false);
      };
      input.onchange = () => actualizarEscena(true, MAX_N, true);

      transBox.appendChild(row);
      map[key] = { input, span };
    }

    transInputs = map as Record<'tx' | 'ty' | 'tz', { input: HTMLInputElement; span: HTMLElement }>;
  };

  opSelect.onchange = () => {
    state.operacion = opSelect.value as OperacionCSG;
    if (state.operacion === 'smooth' && modoMotor === 'bvh') {
      modoMotor = 'auto';
      engineSelect.value = 'auto';
    }
    construirSlidersForma();
    actualizarEscena(false, MAX_N, true);
  };
  engineSelect.onchange = () => {
    modoMotor = engineSelect.value as ModoMotorHibrido;
    if (modoMotor === 'bvh' && state.operacion === 'smooth') {
      state.operacion = 'diferencia';
      opSelect.value = 'diferencia';
      construirSlidersForma();
    }
    actualizarEscena(false, MAX_N, true);
  };
  s1Select.onchange = () => {
    state.s1Tipo = s1Select.value as PrimitivaImplicita;
    actualizarEscena(false, MAX_N, true);
  };
  s2Select.onchange = () => {
    state.s2Tipo = s2Select.value as PrimitivaImplicita;
    actualizarEscena(false, MAX_N, true);
  };
  btnReset.onclick = () => {
    state.tx = 0;
    state.ty = 0;
    state.tz = 0;
    construirSlidersTraslacion();
    actualizarEscena(true, MAX_N, true);
  };

  chkSolido.onchange = () => {
    state.mostrarSolido = chkSolido.checked;
    const esBvh = usarMotorBvh();
    bvhMesh.visible = esBvh && state.mostrarSolido;
    impMesh.visible = !esBvh && state.mostrarSolido;
  };
  chkArista.onchange = () => {
    state.mostrarAristaCorte = chkArista.checked;
    actualizarEscena(false, MAX_N, true);
  };
  chkGhostS2.onchange = () => {
    state.mostrarGhostS2 = chkGhostS2.checked;
    ghostS2.mesh.visible = state.mostrarGhostS2;
  };
  chkGhostS1.onchange = () => {
    state.mostrarGhostS1 = chkGhostS1.checked;
    ghostS1.mesh.visible = state.mostrarGhostS1;
  };
  chkWire.onchange = () => {
    state.mostrarWireframe = chkWire.checked;
    const esBvh = usarMotorBvh();
    bvhWireMesh.visible = esBvh && state.mostrarWireframe;
    impWireMesh.visible = !esBvh && state.mostrarWireframe;
  };
  chkGizmo.onchange = () => {
    state.mostrarGizmo = chkGizmo.checked;
    transformControls.enabled = state.mostrarGizmo;
    gizmoHelper.visible = state.mostrarGizmo;
    s2Anchor.visible = state.mostrarGizmo;
  };

  construirSlidersForma();
  construirSlidersTraslacion();
  actualizarEscena(true, MAX_N, true);

  return () => {
    limpiarTubos();
    tubeMat.dispose();
    bvhMesh.geometry.dispose();
    impGeo.dispose();
    csgMat.dispose();
    wireMat.dispose();
    transformControls.detach();
    transformControls.dispose();
    bvhEngine.dispose()
    lab.controls.enabled = true;
    lab.camera.near = prevNear;
    lab.camera.updateProjectionMatrix();
  };
}