import * as THREE from 'three/webgpu';
import { renderLatex } from '../core/symbolic';
import { extraerIsosuperficie } from '../core/marchingTetrahedra';
import type { LabSceneContext } from '../core/webgpuScene';
import type { ScalarField3D, VectorField3D } from '../core/types';

type FamiliaCanonica = 'central' | 'paraboloide';

interface ExplorerState {
  familia: FamiliaCanonica;
  alpha: number;
  beta: number;
  gamma: number;
  a: number;
  b: number;
  c: number;
  d: number;
  p: number;
  mostrarTrazas: boolean;
}

const DOMAIN_MAX = 3.2;

function clasificarEstado(st: ExplorerState): {
  nombre: string;
  detalle: string;
  latex: string;
  color: string;
} {
  const fmt = (n: number) => (Math.abs(n) < 1e-4 ? '0' : n.toFixed(2));
  const term = (coef: number, varName: string, denom: number, primero = false) => {
    if (Math.abs(coef) < 1e-4) return '';
    const sgn = coef >= 0 ? (primero ? '' : ' + ') : ' - ';
    const absC = Math.abs(coef);
    const pref = Math.abs(absC - 1) < 1e-3 ? '' : `${fmt(absC)}\\,`;
    return `${sgn}${pref}\\frac{${varName}^2}{${fmt(denom)}^2}`;
  };

  if (st.familia === 'central') {
    const t1 = term(st.alpha, 'x', st.a, true);
    const t2 = term(st.beta, 'y', st.b, t1 === '');
    const t3 = term(st.gamma, 'z', st.c, t1 === '' && t2 === '');
    const lhs = `${t1}${t2}${t3}` || '0';
    const latex = `${lhs} = ${fmt(st.d)}`;

    const activos = [st.alpha, st.beta, st.gamma].filter((v) => Math.abs(v) > 0.05);
    const pos = activos.filter((v) => v > 0).length;
    const neg = activos.filter((v) => v < 0).length;
    const dZero = Math.abs(st.d) < 0.04;

    if (activos.length === 3) {
      if (dZero) {
        return pos === 3 || neg === 3
          ? { nombre: 'Cono Imaginario (Punto)', detalle: 'Única solución real: el origen (0,0,0).', latex, color: '#eab308' }
          : { nombre: 'Cono Cuádrico Real', detalle: 'Transición crítica d = 0 entre 1 y 2 hojas.', latex, color: '#38bdf8' };
      }
      if (pos === 3) {
        return st.d > 0
          ? { nombre: 'Elipsoide Real', detalle: `Superficie cerrada con semiejes (${fmt(st.a * Math.sqrt(st.d))}, ${fmt(st.b * Math.sqrt(st.d))}, ${fmt(st.c * Math.sqrt(st.d))}).`, latex, color: '#10b981' }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Suma de cuadrados igual a número negativo (vacío).', latex, color: '#f43f5e' };
      }
      if (neg === 3) {
        return st.d < 0
          ? { nombre: 'Elipsoide Real', detalle: 'Todos los términos negativos con d < 0.', latex, color: '#10b981' }
          : { nombre: 'Elipsoide Imaginario', detalle: 'Conjunto vacío en R³.', latex, color: '#f43f5e' };
      }
      // Mixtos (2 positivos y 1 negativo, o 1 positivo y 2 negativos)
      const signosEfectivos = [st.alpha / st.d, st.beta / st.d, st.gamma / st.d];
      const posEf = signosEfectivos.filter((v) => v > 0).length;
      return posEf === 2
        ? { nombre: 'Hiperboloide de Una Hoja', detalle: 'Superficie conexa reglada (2 signos +, 1 signo -).', latex, color: '#38bdf8' }
        : { nombre: 'Hiperboloide de Dos Hojas', detalle: 'Dos componentes desconectadas (1 signo +, 2 signos -).', latex, color: '#a855f7' };
    }

    if (activos.length === 2) {
      if (dZero) {
        return pos === 2 || neg === 2
          ? { nombre: 'Recta (Eje degenerado)', detalle: 'Dos planos imaginarios que se cortan en un eje.', latex, color: '#eab308' }
          : { nombre: 'Dos Planos Secantes', detalle: 'Superficie degenerada en dos planos que se cruzan.', latex, color: '#eab308' };
      }
      if (pos === 2) {
        return st.d > 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981' }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
      }
      if (neg === 2) {
        return st.d < 0
          ? { nombre: 'Cilindro Elíptico', detalle: 'Generatrices paralelas al eje con coeficiente 0.', latex, color: '#10b981' }
          : { nombre: 'Cilindro Imaginario', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
      }
      return { nombre: 'Cilindro Hiperbólico', detalle: 'Dos hojas cilíndricas abiertas.', latex, color: '#a855f7' };
    }

    if (activos.length === 1) {
      if (dZero) {
        return { nombre: 'Plano Doble (Coincidente)', detalle: 'Un plano coordenado con multiplicidad 2.', latex, color: '#eab308' };
      }
      const prod = activos[0] * st.d;
      return prod > 0
        ? { nombre: 'Dos Planos Paralelos', detalle: 'Par de planos simétricos respecto al origen.', latex, color: '#38bdf8' }
        : { nombre: 'Planos Paralelos Imaginarios', detalle: 'Sin puntos reales.', latex, color: '#f43f5e' };
    }

    return { nombre: 'Todo R³ o Vacío', detalle: 'Todos los coeficientes cuadráticos son cero.', latex, color: '#a1a1aa' };
  }

  // Familia Paraboloide: alpha * x^2/a^2 + beta * y^2/b^2 = 2 p z
  const t1 = term(st.alpha, 'x', st.a, true);
  const t2 = term(st.beta, 'y', st.b, t1 === '');
  const lhs = `${t1}${t2}` || '0';
  const rhs = Math.abs(st.p) < 0.04 ? '0' : `${fmt(2 * st.p)}\\,z`;
  const latex = `${lhs} = ${rhs}`;

  const activos = [st.alpha, st.beta].filter((v) => Math.abs(v) > 0.05);
  const pos = activos.filter((v) => v > 0).length;
  const neg = activos.filter((v) => v < 0).length;

  if (Math.abs(st.p) < 0.04) {
    if (activos.length === 2 && pos === 1 && neg === 1) {
      return { nombre: 'Dos Planos Verticales Secantes', detalle: 'Con p = 0 el paraboloide hiperbólico degenera en 2 planos.', latex, color: '#eab308' };
    }
    return { nombre: 'Eje / Plano Degenerado', detalle: 'Término lineal z nulo (p = 0).', latex, color: '#eab308' };
  }

  if (activos.length === 2) {
    return pos === 2 || neg === 2
      ? { nombre: 'Paraboloide Elíptico', detalle: 'Taza o cúpula según el signo de α·p.', latex, color: '#10b981' }
      : { nombre: 'Paraboloide Hiperbólico', detalle: 'Silla de montar con curvaturas opuestas en X e Y.', latex, color: '#a855f7' };
  }

  if (activos.length === 1) {
    return { nombre: 'Cilindro Parabólico', detalle: 'Transición α o β = 0 entre paraboloide elíptico e hiperbólico.', latex, color: '#38bdf8' };
  }

  return { nombre: 'Plano Horizontal z = 0', detalle: 'Ambos coeficientes cuadráticos son cero.', latex, color: '#eab308' };
}

export async function mountCanonicalQuadricsExplorer(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Explorador Canónico:</strong> Ajusta los deslizadores para observar transiciones entre cuádricas<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>5. Explorador de Cuádricas Canónicas</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Manipulación interactiva de semiejes, signos y degeneraciones
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Familia Canónica y Atajos Didácticos</div>
      <select id="m5FamiliaSelect">
        <option value="central">Con Centro: α(x²/a²) + β(y²/b²) + γ(z²/c²) = d</option>
        <option value="paraboloide">Sin Centro: α(x²/a²) + β(y²/b²) = 2pz</option>
      </select>

      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:6px;">
        <button type="button" class="m5-preset-btn" data-p="elipsoide" style="padding:6px; font-size:11.5px; background:#272730;">Elipsoide</button>
        <button type="button" class="m5-preset-btn" data-p="hiper1" style="padding:6px; font-size:11.5px; background:#272730;">Hiperboloide 1 Hoja</button>
        <button type="button" class="m5-preset-btn" data-p="cono" style="padding:6px; font-size:11.5px; background:#272730;">Cono (d = 0)</button>
        <button type="button" class="m5-preset-btn" data-p="hiper2" style="padding:6px; font-size:11.5px; background:#272730;">Hiperboloide 2 Hojas</button>
        <button type="button" class="m5-preset-btn" data-p="parab_elip" style="padding:6px; font-size:11.5px; background:#272730;">Parab. Elíptico</button>
        <button type="button" class="m5-preset-btn" data-p="parab_hip" style="padding:6px; font-size:11.5px; background:#272730;">Parab. Hiperbólico</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Ecuación y Clasificación en Vivo</div>
      <div class="math-out" id="m5EqRender" style="margin-bottom:8px;"></div>
      <div class="clasif-banner" id="m5Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m5TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m5TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Deslizadores de Coeficientes y Semiejes</div>
      <div id="m5SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
      <label class="check-row" style="margin-top:10px;">
        <input type="checkbox" id="m5ChkTrazas" checked />
        Mostrar planos coordenados de corte (trazas x=0, y=0, z=0)
      </label>
    </div>
  `;

  const familiaSelect = panel.querySelector('#m5FamiliaSelect') as HTMLSelectElement;
  const eqRender = panel.querySelector('#m5EqRender') as HTMLElement;
  const banner = panel.querySelector('#m5Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m5TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m5TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m5SlidersBox') as HTMLElement;
  const chkTrazas = panel.querySelector('#m5ChkTrazas') as HTMLInputElement;

  const state: ExplorerState = {
    familia: 'central',
    alpha: 1,
    beta: 1,
    gamma: -1,
    a: 1.3,
    b: 1.3,
    c: 1.3,
    d: 1,
    p: 0.8,
    mostrarTrazas: true
  };

  let trazasGroup: THREE.Group | null = null;

  const evaluarCampo = (st: ExplorerState): { fn: ScalarField3D; grad: VectorField3D } => {
    const a2 = st.a * st.a;
    const b2 = st.b * st.b;
    const c2 = st.c * st.c;

    if (st.familia === 'central') {
      const fn: ScalarField3D = (x, y, z) =>
        (st.alpha * x * x) / a2 + (st.beta * y * y) / b2 + (st.gamma * z * z) / c2 - st.d;
      const grad: VectorField3D = (x, y, z) => [
        (2 * st.alpha * x) / a2,
        (2 * st.beta * y) / b2,
        (2 * st.gamma * z) / c2
      ];
      return { fn, grad };
    }

    const fn: ScalarField3D = (x, y, z) =>
      (st.alpha * x * x) / a2 + (st.beta * y * y) / b2 - 2 * st.p * z;
    const grad: VectorField3D = (x, y) => [
      (2 * st.alpha * x) / a2,
      (2 * st.beta * y) / b2,
      -2 * st.p
    ];
    return { fn, grad };
  };

  const actualizarEscena = () => {
    const info = clasificarEstado(state);
    renderLatex(info.latex, eqRender);
    tipoNombre.textContent = info.nombre;
    tipoNombre.style.color = info.color;
    banner.style.borderLeftColor = info.color;
    tipoDetalle.textContent = info.detalle;

    lab.limpiarEscena(DOMAIN_MAX);

    const { fn, grad } = evaluarCampo(state);
    const geo = extraerIsosuperficie(fn, grad, DOMAIN_MAX, 30);

    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(info.color),
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        depthWrite: true,
        roughness: 0.28,
        metalness: 0.08
      })
    );
    lab.grupoEscena.add(mesh);

    // Planos coordenados semitransparentes para visualizar las secciones cónicas (trazas)
    trazasGroup = new THREE.Group();
    const planeSize = DOMAIN_MAX * 1.9;
    const planeGeo = new THREE.PlaneGeometry(planeSize, planeSize);

    const planoXY = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false })
    );
    planoXY.rotation.x = -Math.PI / 2;

    const planoXZ = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.04, side: THREE.DoubleSide, depthWrite: false })
    );

    const planoYZ = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.04, side: THREE.DoubleSide, depthWrite: false })
    );
    planoYZ.rotation.y = Math.PI / 2;

    trazasGroup.add(planoXY, planoXZ, planoYZ);
    trazasGroup.visible = state.mostrarTrazas;
    lab.grupoEscena.add(trazasGroup);

    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Cuádrica:</strong> ${info.nombre}`;
  };

  const construirSliders = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: keyof ExplorerState,
      min: number,
      max: number,
      step: number
    ) => {
      const val = state[key] as number;
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong id="val_${key}" style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" id="rng_${key}" min="${min}" max="${max}" step="${step}" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const valSpan = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        const num = parseFloat(input.value);
        (state[key] as number) = num;
        valSpan.textContent = num.toFixed(2);
        actualizarEscena();
      };
      slidersBox.appendChild(row);
    };

    if (state.familia === 'central') {
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.25);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.25);
      addSlider('Coeficiente γ (eje Z²)', 'gamma', -1, 1, 0.25);
      addSlider('Término independiente d', 'd', -1, 1, 0.05);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.1);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.1);
      addSlider('Semieje c (Z)', 'c', 0.5, 2.6, 0.1);
    } else {
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.1);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.1);
      addSlider('Parámetro focal p (2pz)', 'p', -1.5, 1.5, 0.05);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.1);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.1);
    }
  };

  familiaSelect.onchange = () => {
    state.familia = familiaSelect.value as FamiliaCanonica;
    construirSliders();
    actualizarEscena();
  };

  chkTrazas.onchange = () => {
    state.mostrarTrazas = chkTrazas.checked;
    if (trazasGroup) trazasGroup.visible = state.mostrarTrazas;
  };

  panel.querySelectorAll<HTMLButtonElement>('.m5-preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const p = btn.dataset.p;
      if (p === 'elipsoide') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: 1, a: 1.8, b: 1.3, c: 1.0, d: 1 });
      } else if (p === 'hiper1') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: 1 });
      } else if (p === 'cono') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: 0 });
      } else if (p === 'hiper2') {
        Object.assign(state, { familia: 'central', alpha: 1, beta: 1, gamma: -1, a: 1.2, b: 1.2, c: 1.2, d: -1 });
      } else if (p === 'parab_elip') {
        Object.assign(state, { familia: 'paraboloide', alpha: 1, beta: 1, a: 1.2, b: 1.2, p: 0.75 });
      } else if (p === 'parab_hip') {
        Object.assign(state, { familia: 'paraboloide', alpha: 1, beta: -1, a: 1.2, b: 1.2, p: 0.75 });
      }
      familiaSelect.value = state.familia;
      construirSliders();
      actualizarEscena();
    };
  });

  construirSliders();
  actualizarEscena();
}