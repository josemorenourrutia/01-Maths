import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';
import { AdaptiveCsgMesher } from './implicitCsg/adaptiveMarchingTets';
import { reconstruirCurvaInterseccion } from './implicitCsg/curveExtractor';
import { actualizarGhostLayer, crearGhostLayer } from './implicitCsg/ghostPreview';
import { createImplicitEvaluator, obtenerInfoCSG } from './implicitCsg/implicitMath';
import {
  DOMAIN_MAX,
  MAX_N,
  MAX_TRIS,
  type Module9State,
  type OperacionCSG,
  type PrimitivaImplicita,
  type Pt3,
  toThree
} from './implicitCsg/types';

export async function mountImplicitCsgModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<() => void> {
  hudLegend.innerHTML = `
    <strong>9. CSG Implícito (F(x,y,z) ≤ 0):</strong> Unión, Intersección, Diferencia y Smooth Blend<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>9. CSG mediante Ecuaciones Implícitas</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Álgebra booleana de campos escalares y extracción hermética
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Operación Booleana y Primitivas</div>
      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Operación CSG:</div>
      <select id="m9OpSelect" style="margin-bottom:8px;">
        <option value="diferencia">Diferencia (S₁ \\ S₂ — Perforación / Vaciado)</option>
        <option value="interseccion">Intersección (S₁ ∩ S₂ — Volumen Común)</option>
        <option value="union">Unión (S₁ ∪ S₂ — Fusión)</option>
        <option value="smooth">Unión Suave (Smooth Blend C¹)</option>
      </select>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <div>
          <div style="font-size:11px; color:#38bdf8; margin-bottom:3px;">Sólido base S₁:</div>
          <select id="m9S1Select">
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Supercuádrica (Cubo)</option>
            <option value="toro">Toroide</option>
            <option value="cilindro_z">Cilindro Z</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
        <div>
          <div style="font-size:11px; color:#c084fc; margin-bottom:3px;">Sólido operador S₂:</div>
          <select id="m9S2Select">
            <option value="cilindro_z">Cilindro Z</option>
            <option value="cilindro_x">Cilindro X</option>
            <option value="esfera">Esfera</option>
            <option value="cubo_suave">Supercuádrica (Cubo)</option>
            <option value="toro">Toroide</option>
            <option value="paraboloide">Paraboloide</option>
          </select>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Formulación Implícita</div>
      <div class="math-out" id="m9OpRender" style="margin-bottom:6px;"></div>
      <div class="math-out" id="m9F1Render" style="margin-bottom:4px; font-size:11px;"></div>
      <div class="math-out" id="m9F2Render" style="margin-bottom:8px; font-size:11px;"></div>
      <div class="clasif-banner" id="m9Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m9TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m9TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Dimensiones y Mezcla</div>
      <div id="m9SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <div class="card-title" style="margin-bottom:0;">4. Posición de S₂ (Gizmo 3D + Sliders)</div>
        <button type="button" id="m9BtnReset" style="padding:3px 8px; font-size:11px; background:#272730;">Centrar</button>
      </div>
      <div id="m9TransBox" style="display:flex; flex-direction:column; gap:7px; font-size:12px;"></div>
    </div>

    <div class="card">
      <div class="card-title">5. Visualización</div>
      <div style="display:flex; flex-direction:column; gap:4px;">
        <label class="check-row"><input type="checkbox" id="m9ChkSolido" checked /> Mostrar superficie CSG resultante</label>
        <label class="check-row"><input type="checkbox" id="m9ChkArista" checked /> Resaltar arista de corte tubular (F₁ = 0 ∧ F₂ = 0)</label>
        <label class="check-row"><input type="checkbox" id="m9ChkGhostS2" checked /> Mostrar contorno de referencia S₂ (violeta)</label>
        <label class="check-row"><input type="checkbox" id="m9ChkGhostS1" /> Mostrar contorno de referencia S₁ (cian)</label>
        <label class="check-row"><input type="checkbox" id="m9ChkWire" /> Mostrar malla de extracción (triangulación)</label>
        <label class="check-row"><input type="checkbox" id="m9ChkGizmo" checked /> Mostrar gizmo 3D en S₂</label>
      </div>
    </div>
  `;

  const opSelect = panel.querySelector('#m9OpSelect') as HTMLSelectElement;
  const s1Select = panel.querySelector('#m9S1Select') as HTMLSelectElement;
  const s2Select = panel.querySelector('#m9S2Select') as HTMLSelectElement;
  const opRender = panel.querySelector('#m9OpRender') as HTMLElement;
  const f1Render = panel.querySelector('#m9F1Render') as HTMLElement;
  const f2Render = panel.querySelector('#m9F2Render') as HTMLElement;
  const banner = panel.querySelector('#m9Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m9TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m9TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m9SlidersBox') as HTMLElement;
  const transBox = panel.querySelector('#m9TransBox') as HTMLElement;
  const btnReset = panel.querySelector('#m9BtnReset') as HTMLButtonElement;

  const chkSolido = panel.querySelector('#m9ChkSolido') as HTMLInputElement;
  const chkArista = panel.querySelector('#m9ChkArista') as HTMLInputElement;
  const chkGhostS2 = panel.querySelector('#m9ChkGhostS2') as HTMLInputElement;
  const chkGhostS1 = panel.querySelector('#m9ChkGhostS1') as HTMLInputElement;
  const chkWire = panel.querySelector('#m9ChkWire') as HTMLInputElement;
  const chkGizmo = panel.querySelector('#m9ChkGizmo') as HTMLInputElement;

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

  const evaluator = createImplicitEvaluator(state);
  const mesher = new AdaptiveCsgMesher();

  lab.limpiarEscena(DOMAIN_MAX);
  const prevNear = lab.camera.near;
  lab.camera.near = 0.04;
  lab.camera.updateProjectionMatrix();

  const triPos = new Float32Array(MAX_TRIS * 9);
  const triNorm = new Float32Array(MAX_TRIS * 9);

  const csgGeo = new THREE.BufferGeometry();
  csgGeo.setAttribute('position', new THREE.BufferAttribute(triPos, 3));
  csgGeo.setAttribute('normal', new THREE.BufferAttribute(triNorm, 3));

  const csgMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0x3b0a14,
    emissiveIntensity: 0.55,
    side: THREE.DoubleSide,
    roughness: 0.38,
    metalness: 0.06
  });
  const csgMesh = new THREE.Mesh(csgGeo, csgMat);
  csgMesh.frustumCulled = false;
  csgMesh.renderOrder = 1;
  lab.grupoEscena.add(csgMesh);

  const ghostS1 = crearGhostLayer(lab.grupoEscena, 0x38bdf8, 0.13, 3);
  const ghostS2 = crearGhostLayer(lab.grupoEscena, 0xc084fc, 0.16, 4);

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    wireframe: true,
    transparent: true,
    opacity: 0.22
  });
  const wireMesh = new THREE.Mesh(csgGeo, wireMat);
  wireMesh.frustumCulled = false;
  wireMesh.renderOrder = 5;
  wireMesh.visible = false;
  lab.grupoEscena.add(wireMesh);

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

  const reconstruirCSG = (N = MAX_N, highQuality = true) => {
    mesher.sampleGrid(N, evaluator);

    limpiarTubos();
    if (state.operacion !== 'smooth' && state.mostrarAristaCorte) {
      reconstruirCurvaInterseccion(N, mesher.gridS1, evaluator, tubeGroup, tubeMat);
    }
    tubeGroup.visible = state.mostrarAristaCorte && state.operacion !== 'smooth';

    const triCount = mesher.buildMesh(N, highQuality, state.operacion, evaluator, triPos, triNorm);
    csgGeo.setDrawRange(0, triCount * 3);
    csgGeo.attributes.position.needsUpdate = true;
    csgGeo.attributes.normal.needsUpdate = true;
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
  let lastTitulo = '';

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
    if (info.titulo !== lastTitulo) {
      tipoNombre.textContent = info.titulo;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      csgMat.color.set(info.color);
      csgMat.emissive.set(info.color).multiplyScalar(0.18);
      lastTitulo = info.titulo;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>CSG:</strong> ${info.titulo}`;
    }
    tipoDetalle.textContent = info.detalle;

    if (syncAnchor) sincronizarAnchor();
    actualizarGhostLayer(ghostS1, state.s1Tipo, state.r1, 0, 0, 0);
    actualizarGhostLayer(ghostS2, state.s2Tipo, state.r2, state.tx, state.ty, state.tz);
    ghostS1.mesh.visible = state.mostrarGhostS1;
    ghostS2.mesh.visible = state.mostrarGhostS2;

    reconstruirCSG(gridRes, highQuality);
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
    construirSlidersForma();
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
    csgMesh.visible = state.mostrarSolido;
  };
  chkArista.onchange = () => {
    state.mostrarAristaCorte = chkArista.checked;
    if (state.mostrarAristaCorte && state.operacion !== 'smooth') reconstruirCSG(MAX_N, true);
    else tubeGroup.visible = false;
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
    wireMesh.visible = state.mostrarWireframe;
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
    transformControls.detach();
    transformControls.dispose();
    lab.controls.enabled = true;
    lab.camera.near = prevNear;
    lab.camera.updateProjectionMatrix();
  };
}