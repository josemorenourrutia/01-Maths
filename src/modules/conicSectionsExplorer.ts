import * as THREE from 'three/webgpu';
import { renderLatex } from '../core/symbolic';
import type { LabSceneContext } from '../core/webgpuScene';

interface ConicState {
  m: number; // Pendiente del plano secante: z = m*x + h
  h: number; // Desplazamiento vertical respecto al vértice (0,0,0)
  mostrarCono: boolean;
  mostrarPlano: boolean;
}

const DOMAIN_MAX = 4.2;
const EPS = 0.025;
const CURVE_SAMPLES = 360;

type Pt3 = [number, number, number];

interface ConicClassification {
  nombre: string;
  detalle: string;
  latexSistema: string;
  latexProyeccion: string;
  color: string;
}

function clasificarConica(st: ConicState): ConicClassification {
  const m =
    Math.abs(st.m) < EPS
      ? 0
      : Math.abs(Math.abs(st.m) - 1) < EPS
        ? Math.sign(st.m)
        : st.m;
  const h = Math.abs(st.h) < EPS ? 0 : st.h;

  const fmt = (n: number) => (Math.abs(n) < 1e-4 ? '0' : n.toFixed(2));
  const mStr = m === 0 ? '' : m === 1 ? 'x' : m === -1 ? '-x' : `${fmt(m)}x`;
  const hStr =
    h === 0
      ? m === 0
        ? '0'
        : ''
      : h > 0
        ? m === 0
          ? fmt(h)
          : ` + ${fmt(h)}` : m === 0 ? fmt(h) : ` - ${fmt(Math.abs(h))}`;

  const latexSistema = `\\begin{cases} x^2 + y^2 - z^2 = 0 \\\\ z = ${mStr}${hStr} \\end{cases}`;

  const aCoef = 1 - m * m;
  const bLin = -2 * m * h;
  const h2 = h * h;

  let latexProyeccion = '';
  if (Math.abs(aCoef) < 1e-4) {
    latexProyeccion =
      h === 0
        ? 'y^2 = 0 \\;\\Rightarrow\\; y = 0'
        : `y^2 = ${fmt(2 * m * h)}\\,x +${fmt(h2)}`;
  } else {
    const xTerm = Math.abs(aCoef - 1) < 1e-4 ? 'x^2' : `${fmt(aCoef)}x^2`; const linTerm = Math.abs(bLin) < 1e-4 ? '' : bLin > 0 ? ` + ${fmt(bLin)}x`
      : ` - ${fmt(Math.abs(bLin))}x`; latexProyeccion = `${xTerm}${linTerm} + y^2 =${fmt(h2)}`;
  }

  if (h === 0) {
    if (Math.abs(m) < 1) {
      return {
        nombre: 'Punto Único (Vértice)',
        detalle: 'Con |m| < 1 y h = 0, el plano corta al cono únicamente en su vértice (0, 0, 0).',
        latexSistema,
        latexProyeccion,
        color: '#eab308'
      };
    }
    if (Math.abs(Math.abs(m) - 1) < 1e-4) {
      return {
        nombre: 'Recta Doble (Plano Tangente)',
        detalle: 'Con |m| = 1 y h = 0, el plano es tangente al cono a lo largo de una generatriz.',
        latexSistema,
        latexProyeccion,
        color: '#eab308'
      };
    }
    return {
      nombre: 'Dos Rectas Secantes',
      detalle: 'Con |m| > 1 y h = 0, el plano corta ambas hojas del cono en dos generatrices.',
      latexSistema,
      latexProyeccion,
      color: '#eab308'
    };
  }

  if (m === 0) {
    return {
      nombre: 'Circunferencia',
      detalle: `Plano horizontal z = ${fmt(h)}. Radio R = |h| = ${fmt(Math.abs(h))}.`,
      latexSistema,
      latexProyeccion,
      color: '#10b981'
    };
  }

  if (Math.abs(m) < 1) {
    return {
      nombre: 'Elipse',
      detalle: `Inclinación menor que la generatriz (|m| = ${fmt(Math.abs(m))} < 1). Curva cerrada.`,
      latexSistema,
      latexProyeccion,
      color: '#38bdf8'
    };
  }

  if (Math.abs(Math.abs(m) - 1) < 1e-4) {
    return {
      nombre: 'Parábola',
      detalle: 'Inclinación crítica |m| = 1: el plano es paralelo a una generatriz del cono.',
      latexSistema,
      latexProyeccion,
      color: '#f59e0b'
    };
  }

  return {
    nombre: 'Hipérbola',
    detalle: `Inclinación mayor que la generatriz (|m| = ${fmt(Math.abs(m))} > 1): dos ramas abiertas.`,
    latexSistema,
    latexProyeccion,
    color: '#a855f7'
  };
}

function clipPolygonToBox(poly: Pt3[], L: number): Pt3[] {
  let current = poly;
  for (let axis = 0; axis < 3; axis++) {
    for (const sgn of [1, -1] as const) {
      if (current.length === 0) return current;
      const next: Pt3[] = [];
      for (let i = 0; i < current.length; i++) {
        const A = current[i];
        const B = current[(i + 1) % current.length];
        const dA = L - sgn * A[axis];
        const dB = L - sgn * B[axis];

        if (dA >= 0) {
          next.push(A);
          if (dB < 0) {
            const t = dA / (dA - dB);
            next.push([
              A[0] + t * (B[0] - A[0]),
              A[1] + t * (B[1] - A[1]),
              A[2] + t * (B[2] - A[2])
            ]);
          }
        } else if (dB >= 0) {
          const t = dA / (dA - dB);
          next.push([
            A[0] + t * (B[0] - A[0]),
            A[1] + t * (B[1] - A[1]),
            A[2] + t * (B[2] - A[2])
          ]);
        }
      }
      current = next;
    }
  }
  return current;
}

export async function mountConicSectionsExplorer(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>6. Secciones Cónicas (Cono ∩ Plano):</strong> Inclina y desplaza el plano secante<br />
    <strong>Ejes:</strong> <span style="color:#f43f5e">X (Rojo)</span> |
    <span style="color:#4ade80">Y (Verde)</span> |
    <span style="color:#38bdf8">Z (Azul)</span>
  `;

  panel.innerHTML = `
    <div>
      <h2>6. Secciones Cónicas (Cono y Plano)</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Intersección del cono x² + y² - z² = 0 con el plano z = mx + h
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Atajos de Cónicas y Degeneraciones</div>
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:6px; margin-bottom:6px;">
        <button type="button" class="m6-preset-btn" data-p="circ" style="padding:6px; font-size:11.5px; background:#272730;">Circunferencia</button>
        <button type="button" class="m6-preset-btn" data-p="elipse" style="padding:6px; font-size:11.5px; background:#272730;">Elipse (|m| < 1)</button>
        <button type="button" class="m6-preset-btn" data-p="parab" style="padding:6px; font-size:11.5px; background:#272730;">Parábola (|m| = 1)</button>
        <button type="button" class="m6-preset-btn" data-p="hiper" style="padding:6px; font-size:11.5px; background:#272730;">Hipérbola (|m| > 1)</button>
        <button type="button" class="m6-preset-btn" data-p="punto" style="padding:6px; font-size:11.5px; background:#272730;">Punto (h = 0)</button>
        <button type="button" class="m6-preset-btn" data-p="rectas" style="padding:6px; font-size:11.5px; background:#272730;">2 Rectas (h = 0)</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">2. Sistema en ℝ³ y Proyección en XY</div>
      <div class="math-out" id="m6SysRender" style="margin-bottom:6px;"></div>
      <div style="font-size:11px; color:#a1a1aa; margin-bottom:3px;">Proyección ortogonal sobre el plano XY:</div>
      <div class="math-out" id="m6ProjRender" style="margin-bottom:8px;"></div>
      <div class="clasif-banner" id="m6Banner" style="margin-bottom:0;">
        <div class="clasif-title" id="m6TipoNombre">—</div>
        <div style="font-size: 11.5px; color: #a1a1aa" id="m6TipoDetalle">—</div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">3. Parámetros del Plano Secante</div>
      <div id="m6SlidersBox" style="display:flex; flex-direction:column; gap:8px; font-size:12px;"></div>
      <label class="check-row" style="margin-top:10px;">
        <input type="checkbox" id="m6ChkCono" checked />
        Mostrar cono doble (x² + y² = z²)
      </label>
      <label class="check-row" style="margin-top:4px;">
        <input type="checkbox" id="m6ChkPlano" checked />
        Mostrar plano secante (z = mx + h)
      </label>
    </div>
  `;

  const sysRender = panel.querySelector('#m6SysRender') as HTMLElement;
  const projRender = panel.querySelector('#m6ProjRender') as HTMLElement;
  const banner = panel.querySelector('#m6Banner') as HTMLElement;
  const tipoNombre = panel.querySelector('#m6TipoNombre') as HTMLElement;
  const tipoDetalle = panel.querySelector('#m6TipoDetalle') as HTMLElement;
  const slidersBox = panel.querySelector('#m6SlidersBox') as HTMLElement;
  const chkCono = panel.querySelector('#m6ChkCono') as HTMLInputElement;
  const chkPlano = panel.querySelector('#m6ChkPlano') as HTMLInputElement;

  const state: ConicState = {
    m: 0.45,
    h: 1.6,
    mostrarCono: true,
    mostrarPlano: true
  };

  const L = DOMAIN_MAX;
  lab.limpiarEscena(L);

  const coneSegU = 72;
  const coneSegV = 32;
  const coneVerts: number[] = [];
  const coneNorms: number[] = [];
  const invSqrt2 = Math.SQRT1_2;

  for (let i = 0; i < coneSegU; i++) {
    const t0 = (i / coneSegU) * Math.PI * 2;
    const t1 = ((i + 1) / coneSegU) * Math.PI * 2;
    const c0 = Math.cos(t0), s0 = Math.sin(t0);
    const c1 = Math.cos(t1), s1 = Math.sin(t1);

    for (let j = 0; j < coneSegV; j++) {
      const z0 = ((2 * j) / coneSegV - 1) * L;
      const z1 = ((2 * (j + 1)) / coneSegV - 1) * L;
      const r0 = Math.abs(z0);
      const r1 = Math.abs(z1);

      const p00: Pt3 = [r0 * c0, z0, -r0 * s0];
      const p10: Pt3 = [r0 * c1, z0, -r0 * s1];
      const p11: Pt3 = [r1 * c1, z1, -r1 * s1];
      const p01: Pt3 = [r1 * c0, z1, -r1 * s0];

      const n00: Pt3 = [c0 * invSqrt2, -Math.sign(z0 || 1) * invSqrt2, -s0 * invSqrt2];
      const n10: Pt3 = [c1 * invSqrt2, -Math.sign(z0 || 1) * invSqrt2, -s1 * invSqrt2];
      const n11: Pt3 = [c1 * invSqrt2, -Math.sign(z1 || 1) * invSqrt2, -s1 * invSqrt2];
      const n01: Pt3 = [c0 * invSqrt2, -Math.sign(z1 || 1) * invSqrt2, -s0 * invSqrt2];

      coneVerts.push(...p00, ...p10, ...p01, ...p10, ...p11, ...p01);
      coneNorms.push(...n00, ...n10, ...n01, ...n10, ...n11, ...n01);
    }
  }

  const coneGeo = new THREE.BufferGeometry();
  coneGeo.setAttribute('position', new THREE.Float32BufferAttribute(coneVerts, 3));
  coneGeo.setAttribute('normal', new THREE.Float32BufferAttribute(coneNorms, 3));

  const coneMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.32,
    metalness: 0.08
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.renderOrder = 1;
  lab.grupoEscena.add(coneMesh);

  const planePos = new Float32Array(36);
  const planeNorm = new Float32Array(36);
  const planeGeo = new THREE.BufferGeometry();
  planeGeo.setAttribute('position', new THREE.BufferAttribute(planePos, 3));
  planeGeo.setAttribute('normal', new THREE.BufferAttribute(planeNorm, 3));

  const planeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.35
  });
  const planeMesh = new THREE.Mesh(planeGeo, planeMat);
  planeMesh.renderOrder = 1;
  lab.grupoEscena.add(planeMesh);

  const MAX_SEG_VERTS = CURVE_SAMPLES * 4;
  const curvePos = new Float32Array(MAX_SEG_VERTS * 3);
  const curveGeo = new THREE.BufferGeometry();
  curveGeo.setAttribute('position', new THREE.BufferAttribute(curvePos, 3));
  const curveMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  const curveLines = new THREE.LineSegments(curveGeo, curveMat);
  curveLines.renderOrder = 2;
  lab.grupoEscena.add(curveLines);

  const puntoDegMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xeab308 })
  );
  puntoDegMesh.renderOrder = 3;
  puntoDegMesh.visible = false;
  lab.grupoEscena.add(puntoDegMesh);

  const actualizarPlanoRecortado = (m: number, h: number) => {
    const big = L * 4;
    const p00: Pt3 = [-big, m * -big + h, big];
    const p10: Pt3 = [big, m * big + h, big];
    const p11: Pt3 = [big, m * big + h, -big];
    const p01: Pt3 = [-big, m * -big + h, -big];

    const len = Math.hypot(-m, 1, 0) || 1;
    const nx = -m / len;
    const ny = 1 / len;

    let ptr = 0;
    for (const tri of [
      [p00, p10, p11],
      [p00, p11, p01]
    ] as [Pt3, Pt3, Pt3][]) {
      const clipped = clipPolygonToBox(tri, L);
      for (let k = 1; k + 1 < clipped.length; k++) {
        for (const v of [clipped[0], clipped[k], clipped[k + 1]]) {
          planePos[ptr] = v[0];
          planePos[ptr + 1] = v[1];
          planePos[ptr + 2] = v[2];
          planeNorm[ptr] = nx;
          planeNorm[ptr + 1] = ny;
          planeNorm[ptr + 2] = 0;
          ptr += 3;
        }
      }
    }

    planeGeo.setDrawRange(0, ptr / 3);
    planeGeo.attributes.position.needsUpdate = true;
    planeGeo.attributes.normal.needsUpdate = true;
  };

  const actualizarCurvaConica = (m: number, h: number, colorHex: string) => {
    planeMat.color.set(colorHex);
    curveMat.color.set(colorHex);

    let vPtr = 0;
    const pushSeg = (a: Pt3, b: Pt3) => {
      if (vPtr + 2 > MAX_SEG_VERTS) return;
      const i0 = vPtr * 3;
      curvePos[i0] = a[0];
      curvePos[i0 + 1] = a[2];
      curvePos[i0 + 2] = -a[1];
      curvePos[i0 + 3] = b[0];
      curvePos[i0 + 4] = b[2];
      curvePos[i0 + 5] = -b[1];
      vPtr += 2;
    };

    const inBox = (p: Pt3) =>
      Math.abs(p[0]) <= L && Math.abs(p[1]) <= L && Math.abs(p[2]) <= L;

    const addPolyline = (pts: Pt3[]) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        if (inBox(pts[i]) && inBox(pts[i + 1])) {
          pushSeg(pts[i], pts[i + 1]);
        }
      }
    };

    if (h === 0) {
      if (Math.abs(m) < 1) {
        puntoDegMesh.visible = true;
        curveGeo.setDrawRange(0, 0);
        return;
      }
      puntoDegMesh.visible = false;

      if (Math.abs(Math.abs(m) - 1) < 1e-4) {
        pushSeg([-L, 0, -m * L], [L, 0, m * L]);
      } else {
        const slopeY = Math.sqrt(m * m - 1);
        const xMax = L / Math.max(1, slopeY, Math.abs(m));
        for (const sgn of [-1, 1]) {
          pushSeg(
            [-xMax, -sgn * slopeY * xMax, -m * xMax],
            [xMax, sgn * slopeY * xMax, m * xMax]
          );
        }
      }
      curveGeo.setDrawRange(0, vPtr);
      curveGeo.attributes.position.needsUpdate = true;
      return;
    }

    puntoDegMesh.visible = false;

    if (Math.abs(m) < 1) {
      const denom = 1 - m * m;
      const xc = (m * h) / denom;
      const rx = Math.abs(h) / denom;
      const ry = Math.abs(h) / Math.sqrt(denom);

      const pts: Pt3[] = [];
      for (let i = 0; i <= CURVE_SAMPLES; i++) {
        const t = (i / CURVE_SAMPLES) * Math.PI * 2;
        const x = xc + rx * Math.cos(t);
        const y = ry * Math.sin(t);
        pts.push([x, y, m * x + h]);
      }
      addPolyline(pts);
    } else if (Math.abs(Math.abs(m) - 1) < 1e-4) {
      const pts: Pt3[] = [];
      for (let i = 0; i <= CURVE_SAMPLES; i++) {
        const y = ((2 * i) / CURVE_SAMPLES - 1) * L;
        const x = (y * y - h * h) / (2 * m * h);
        pts.push([x, y, m * x + h]);
      }
      addPolyline(pts);
    } else {
      const k = m * m - 1;
      const xc = (-m * h) / k;
      const rx = Math.abs(h) / k;
      const ry = Math.abs(h) / Math.sqrt(k);
      const tMax = Math.acosh(Math.max(1.02, (L * 2.5) / Math.min(rx, ry)));

      for (const sgn of [-1, 1]) {
        const pts: Pt3[] = [];
        for (let i = 0; i <= CURVE_SAMPLES / 2; i++) {
          const t = ((4 * i) / CURVE_SAMPLES - 1) * tMax;
          const x = xc + sgn * rx * Math.cosh(t);
          const y = ry * Math.sinh(t);
          pts.push([x, y, m * x + h]);
        }
        addPolyline(pts);
      }
    }

    curveGeo.setDrawRange(0, vPtr);
    curveGeo.attributes.position.needsUpdate = true;
  };

  let lastSys = '';
  let lastProj = '';
  let lastNombre = '';

  const actualizarEscena = () => {
    const info = clasificarConica(state);

    if (info.latexSistema !== lastSys) {
      renderLatex(info.latexSistema, sysRender);
      lastSys = info.latexSistema;
    }
    if (info.latexProyeccion !== lastProj) {
      renderLatex(info.latexProyeccion, projRender);
      lastProj = info.latexProyeccion;
    }

    if (info.nombre !== lastNombre) {
      tipoNombre.textContent = info.nombre;
      tipoNombre.style.color = info.color;
      banner.style.borderLeftColor = info.color;
      lastNombre = info.nombre;

      const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
      backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} \vert{} <strong>Cónica:</strong> ${info.nombre}`;
    }
    tipoDetalle.textContent = info.detalle;

    const mEff =
      Math.abs(state.m) < EPS
        ? 0
        : Math.abs(Math.abs(state.m) - 1) < EPS
          ? Math.sign(state.m)
          : state.m;
    const hEff = Math.abs(state.h) < EPS ? 0 : state.h;

    actualizarPlanoRecortado(mEff, hEff);
    actualizarCurvaConica(mEff, hEff, info.color);
  };

  const construirSliders = () => {
    slidersBox.innerHTML = '';

    const addSlider = (
      label: string,
      key: 'm' | 'h',
      min: number,
      max: number,
      snapTargets: number[]
    ) => {
      const val = state[key];
      const row = document.createElement('div');
      row.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:2px; color:#d4d4d8;">
          <span>${label}</span>
          <strong style="font-family:monospace; color:#38bdf8;">${val.toFixed(2)}</strong>
        </div>
        <input type="range" min="${min}" max="${max}" step="0.01" value="${val}" style="width:100%; accent-color:#0284c7; cursor:pointer;" />
      `;
      const input = row.querySelector('input') as HTMLInputElement;
      const valSpan = row.querySelector('strong') as HTMLElement;

      input.oninput = () => {
        let num = parseFloat(input.value);
        for (const target of snapTargets) {
          if (Math.abs(num - target) < 0.025) {
            num = target;
            input.value = String(target);
            break;
          }
        }
        state[key] = num;
        valSpan.textContent = num.toFixed(2);
        actualizarEscena();
      };
      slidersBox.appendChild(row);
    };

    addSlider('Pendiente m (inclinación del plano)', 'm', -2.2, 2.2, [-1, 0, 1]);
    addSlider('Altura h (corte con eje Z)', 'h', -2.6, 2.6, [0]);
  };

  chkCono.onchange = () => {
    state.mostrarCono = chkCono.checked;
    coneMesh.visible = state.mostrarCono;
  };

  chkPlano.onchange = () => {
    state.mostrarPlano = chkPlano.checked;
    planeMesh.visible = state.mostrarPlano;
  };

  panel.querySelectorAll<HTMLButtonElement>('.m6-preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const p = btn.dataset.p;
      if (p === 'circ') Object.assign(state, { m: 0, h: 1.8 });
      else if (p === 'elipse') Object.assign(state, { m: 0.55, h: 1.5 });
      else if (p === 'parab') Object.assign(state, { m: 1.0, h: 1.2 });
      else if (p === 'hiper') Object.assign(state, { m: 1.65, h: 0.9 });
      else if (p === 'punto') Object.assign(state, { m: 0.4, h: 0 });
      else if (p === 'rectas') Object.assign(state, { m: 1.5, h: 0 });

      construirSliders();
      actualizarEscena();
    };
  });

  construirSliders();
  actualizarEscena();
}