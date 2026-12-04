import * as THREE from 'three/webgpu';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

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
const U_SEG = 72;
const V_SEG = 48;
const VERTS_PER_SHEET = (U_SEG + 1) * (V_SEG + 1);
const TOTAL_VERTS = VERTS_PER_SHEET * 2;
const MAX_INDICES = TOTAL_VERTS * 6;
const EPS_ZERO = 0.015;

function clasificarEstado(st: ExplorerState): {
  nombre: string;
  detalle: string;
  latex: string;
  color: string;
} {
  const fmt = (n: number) => (Math.abs(n) < 1e-4 ? '0' : n.toFixed(2));
  const term = (coef: number, varName: string, denom: number, primero = false) => {
    if (Math.abs(coef) < EPS_ZERO) return '';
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

    const activos = [st.alpha, st.beta, st.gamma].filter((v) => Math.abs(v) >= EPS_ZERO);
    const pos = activos.filter((v) => v > 0).length;
    const neg = activos.filter((v) => v < 0).length;
    const dZero = Math.abs(st.d) < EPS_ZERO;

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

  const t1 = term(st.alpha, 'x', st.a, true);
  const t2 = term(st.beta, 'y', st.b, t1 === '');
  const lhs = `${t1}${t2}` || '0';
  const rhs = Math.abs(st.p) < EPS_ZERO ? '0' : `${fmt(2 * st.p)}\\,z`;
  const latex = `${lhs} = ${rhs}`;

  const activos = [st.alpha, st.beta].filter((v) => Math.abs(v) >= EPS_ZERO);
  const pos = activos.filter((v) => v > 0).length;
  const neg = activos.filter((v) => v < 0).length;

  if (Math.abs(st.p) < EPS_ZERO) {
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

/**
 * Actualiza in-place el Float32Array de vértices (coordenadas Three.js: X=x, Y=z, Z=-y)
 * y filtra en el Uint32Array de índices los triángulos contenidos dentro de [-L, L]^3,
 * evitando paredes planas artificiales al acercar coeficientes a cero.
 */
function actualizarGeometriaParametrica(
  st: ExplorerState,
  posArr: Float32Array,
  idxArr: Uint32Array,
  geo: THREE.BufferGeometry
): void {
  const L = DOMAIN_MAX;
  const stride = V_SEG + 1;
  let hojasActivas = 0;

  const escribirHoja = (
    sheetIdx: number,
    evalUV: (u: number, v: number) => [number, number, number]
  ) => {
    hojasActivas = Math.max(hojasActivas, sheetIdx + 1);
    const base = sheetIdx * VERTS_PER_SHEET;
    for (let i = 0; i <= U_SEG; i++) {
      const u = i / U_SEG;
      for (let j = 0; j <= V_SEG; j++) {
        const v = j / V_SEG;
        const [x, y, z] = evalUV(u, v);
        const idx = (base + i * stride + j) * 3;
        posArr[idx] = x;
        posArr[idx + 1] = z;
        posArr[idx + 2] = -y;
      }
    }
  };

  if (st.familia === 'paraboloide') {
    const pEff = Math.abs(st.p) < EPS_ZERO ? 0 : st.p;

    if (pEff === 0) {
      if (st.alpha * st.beta < -1e-4) {
        const k = Math.sqrt(Math.abs(st.alpha / st.beta)) * (st.b / st.a);
        escribirHoja(0, (u, v) => {
          const x = (2 * u - 1) * L;
          const z = (2 * v - 1) * L;
          return [x, k * x, z];
        });
        escribirHoja(1, (u, v) => {
          const x = (2 * u - 1) * L;
          const z = (2 * v - 1) * L;
          return [x, -k * x, z];
        });
      }
    } else {
      escribirHoja(0, (u, v) => {
        const x = (2 * u - 1) * L;
        const y = (2 * v - 1) * L;
        const z =
          ((st.alpha * x * x) / (st.a * st.a) + (st.beta * y * y) / (st.b * st.b)) /
          (2 * pEff);
        return [x, y, z];
      });
    }
  } else {
    const coefs = [st.alpha, st.beta, st.gamma];
    const semis = [st.a, st.b, st.c];
    const activos = [0, 1, 2].filter((i) => Math.abs(coefs[i]) >= EPS_ZERO);
    const dZero = Math.abs(st.d) < EPS_ZERO;

    const perm = (eje: number, v0: number, v1: number, v2: number): [number, number, number] => {
      if (eje === 0) return [v2, v0, v1];
      if (eje === 1) return [v0, v2, v1];
      return [v0, v1, v2];
    };

    if (activos.length === 3) {
      const pos = activos.filter((i) => coefs[i] > 0);
      const neg = activos.filter((i) => coefs[i] < 0);

      if ((pos.length === 3 && st.d >= EPS_ZERO) || (neg.length === 3 && st.d <= -EPS_ZERO)) {
        const rx = st.a * Math.sqrt(Math.abs(st.d / st.alpha));
        const ry = st.b * Math.sqrt(Math.abs(st.d / st.beta));
        const rz = st.c * Math.sqrt(Math.abs(st.d / st.gamma));
        escribirHoja(0, (u, v) => {
          const theta = u * Math.PI * 2;
          const phi = v * Math.PI;
          const sp = Math.sin(phi);
          return [rx * sp * Math.cos(theta), ry * sp * Math.sin(theta), rz * Math.cos(phi)];
        });
      } else if (pos.length > 0 && neg.length > 0) {
        const ejeUnico = pos.length === 1 ? pos[0] : neg[0];
        const otros = [0, 1, 2].filter((i) => i !== ejeUnico);
        const e0 = otros[0];
        const e1 = otros[1];

        const cU = coefs[ejeUnico];
        const c0 = coefs[e0];
        const rU = semis[ejeUnico] / Math.sqrt(Math.abs(cU));
        const r0 = semis[e0] / Math.sqrt(Math.abs(c0));
        const r1 = semis[e1] / Math.sqrt(Math.abs(coefs[e1]));
        const k = st.d / c0;

        if (dZero) {
          const hMax = (L * 1.6) / rU;
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * hMax;
            const rad = Math.abs(t);
            return perm(ejeUnico, r0 * rad * Math.cos(theta), r1 * rad * Math.sin(theta), rU * t);
          });
        } else if (k > 0) {
          const sk = Math.sqrt(k);
          const tMax = Math.asinh((L * 1.6) / (rU * sk));
          escribirHoja(0, (u, v) => {
            const theta = u * Math.PI * 2;
            const t = (2 * v - 1) * tMax;
            const ch = sk * Math.cosh(t);
            const sh = sk * Math.sinh(t);
            return perm(ejeUnico, r0 * ch * Math.cos(theta), r1 * ch * Math.sin(theta), rU * sh);
          });
        } else {
          const sk = Math.sqrt(Math.abs(k));
          const maxRatio = (L * 1.6) / (rU * sk);
          if (maxRatio > 1) {
            const tMax = Math.acosh(maxRatio);
            for (const sgn of [-1, 1]) {
              const sheet = sgn === 1 ? 0 : 1;
              escribirHoja(sheet, (u, v) => {
                const theta = u * Math.PI * 2;
                const t = v * tMax;
                const sh = sk * Math.sinh(t);
                const ch = sgn * sk * Math.cosh(t);
                return perm(ejeUnico, r0 * sh * Math.cos(theta), r1 * sh * Math.sin(theta), rU * ch);
              });
            }
          }
        }
      }
    } else if (activos.length === 2) {
      const ejeLibre = [0, 1, 2].find((i) => !activos.includes(i))!;
      const [e0, e1] = activos;
      const c0 = coefs[e0];
      const c1 = coefs[e1];

      if (c0 * c1 > 0 && st.d * c0 >= EPS_ZERO) {
        const r0 = semis[e0] * Math.sqrt(st.d / c0);
        const r1 = semis[e1] * Math.sqrt(st.d / c1);
        escribirHoja(0, (u, v) => {
          const theta = u * Math.PI * 2;
          const h = (2 * v - 1) * L;
          return perm(ejeLibre, r0 * Math.cos(theta), r1 * Math.sin(theta), h);
        });
      } else if (c0 * c1 < 0) {
        const ejePos = st.d >= 0 ? (c0 > 0 ? e0 : e1) : c0 < 0 ? e0 : e1;
        const ejeNeg = ejePos === e0 ? e1 : e0;
        const rP = semis[ejePos] / Math.sqrt(Math.abs(coefs[ejePos]));
        const rN = semis[ejeNeg] / Math.sqrt(Math.abs(coefs[ejeNeg]));
        const absD = dZero ? 0 : Math.abs(st.d);

        for (const sgn of [-1, 1]) {
          const sheet = sgn === 1 ? 0 : 1;
          escribirHoja(sheet, (u, v) => {
            const xN = (2 * u - 1) * L * 1.4;
            const h = (2 * v - 1) * L;
            const xP = sgn * rP * Math.sqrt(absD + (xN / rN) * (xN / rN));
            const out: [number, number, number] = [0, 0, 0];
            out[ejePos] = xP;
            out[ejeNeg] = xN;
            out[ejeLibre] = h;
            return out;
          });
        }
      }
    } else if (activos.length === 1) {
      const e0 = activos[0];
      const [o0, o1] = [0, 1, 2].filter((i) => i !== e0);
      const ratio = dZero ? 0 : st.d / coefs[e0];
      if (ratio >= 0) {
        const val = semis[e0] * Math.sqrt(ratio);
        escribirHoja(0, (u, v) => {
          const out: [number, number, number] = [0, 0, 0];
          out[e0] = val;
          out[o0] = (2 * u - 1) * L;
          out[o1] = (2 * v - 1) * L;
          return out;
        });
        if (val > 1e-3) {
          escribirHoja(1, (u, v) => {
            const out: [number, number, number] = [0, 0, 0];
            out[e0] = -val;
            out[o0] = (2 * u - 1) * L;
            out[o1] = (2 * v - 1) * L;
            return out;
          });
        }
      }
    }
  }

  // Filtrar triángulos: solo renderizar los contenidos dentro de [-L, L]^3
  const lim = L * 1.02;
  const dentro = (vIdx: number) => {
    const p = vIdx * 3;
    return (
      Math.abs(posArr[p]) <= lim &&
      Math.abs(posArr[p + 1]) <= lim &&
      Math.abs(posArr[p + 2]) <= lim
    );
  };

  let ptr = 0;
  for (let sheet = 0; sheet < hojasActivas; sheet++) {
    const base = sheet * VERTS_PER_SHEET;
    for (let i = 0; i < U_SEG; i++) {
      for (let j = 0; j < V_SEG; j++) {
        const a = base + i * stride + j;
        const b = base + (i + 1) * stride + j;
        const c = base + (i + 1) * stride + (j + 1);
        const d = base + i * stride + (j + 1);

        if (dentro(a) && dentro(b) && dentro(d)) {
          idxArr[ptr++] = a;
          idxArr[ptr++] = b;
          idxArr[ptr++] = d;
        }
        if (dentro(b) && dentro(c) && dentro(d)) {
          idxArr[ptr++] = b;
          idxArr[ptr++] = c;
          idxArr[ptr++] = d;
        }
      }
    }
  }

  const indexAttr = geo.getIndex()!;
  indexAttr.needsUpdate = true;
  geo.setDrawRange(0, ptr);
  geo.attributes.position.needsUpdate = true;
  if (ptr > 0) {
    geo.computeVertexNormals();
  }
}

export async function mountCanonicalQuadricsExplorer(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Explorador Canónico (Paramétrico 60fps):</strong> Ajusta los deslizadores para ver transiciones<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>5. Explorador de Cuádricas Canónicas</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Manipulación instantánea de semiejes, signos y degeneraciones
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

  lab.limpiarEscena(DOMAIN_MAX);

  const posArr = new Float32Array(TOTAL_VERTS * 3);
  const idxArr = new Uint32Array(MAX_INDICES);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setIndex(new THREE.BufferAttribute(idxArr, 1));

  const mat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: true,
    roughness: 0.28,
    metalness: 0.08
  });

  const mesh = new THREE.Mesh(geo, mat);
  lab.grupoEscena.add(mesh);

  const trazasGroup = new THREE.Group();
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

  let lastLatex = '';
  let lastNombre = '';

  const actualizarEscena = () => {
    const info = clasificarEstado(state);

    if (info.latex !== lastLatex) {
      renderLatex(info.latex, eqRender);
      lastLatex = info.latex;
    }

    if (info.nombre !== lastNombre) {
      tipoNombre.textContent = info.nombre;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      mat.color.set(info.color);
      lastNombre = info.nombre;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | <strong>Cuádrica:</strong> ${info.nombre}`;
    }
    tipoDetalle.textContent = info.detalle;

    actualizarGeometriaParametrica(state, posArr, idxArr, geo);
  };

  const construirSliders = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: keyof ExplorerState,
      min: number,
      max: number,
      step = 0.01
    ) => {
      const val = state[key] as number;
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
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
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.01);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.01);
      addSlider('Coeficiente γ (eje Z²)', 'gamma', -1, 1, 0.01);
      addSlider('Término independiente d', 'd', -1, 1, 0.01);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.01);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.01);
      addSlider('Semieje c (Z)', 'c', 0.5, 2.6, 0.01);
    } else {
      addSlider('Coeficiente α (eje X²)', 'alpha', -1, 1, 0.01);
      addSlider('Coeficiente β (eje Y²)', 'beta', -1, 1, 0.01);
      addSlider('Parámetro focal p (2pz)', 'p', -1.5, 1.5, 0.01);
      addSlider('Semieje a (X)', 'a', 0.5, 2.6, 0.01);
      addSlider('Semieje b (Y)', 'b', 0.5, 2.6, 0.01);
    }
  };

  familiaSelect.onchange = () => {
    state.familia = familiaSelect.value as FamiliaCanonica;
    construirSliders();
    actualizarEscena();
  };

  chkTrazas.onchange = () => {
    state.mostrarTrazas = chkTrazas.checked;
    trazasGroup.visible = state.mostrarTrazas;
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