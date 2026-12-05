import * as THREE from 'three/webgpu';
import { latexANerdamer, renderLatex, exprToTeX, nerdamer } from '../core/symbolic';
import { resolverSistemaLineal, determinanteNxN } from '../core/linalg';
import { extraerIsosuperficie, mathToThree } from '../core/marchingTetrahedra';
import type { LabSceneContext } from '../core/webgpuScene';
import type { ScalarField3D, VectorField3D } from '../core/types';

interface MathfieldElement extends HTMLElement {
  getValue(format?: string): string;
  setValue(value: string): void;
}

export interface SurfaceLagrangeSolution {
  x: number;
  y: number;
  z: number;
  fVal: number;
  lambda: number;
  m3: number;
  m4: number;
  tipo: 'MÁXIMO LOCAL' | 'MÍNIMO LOCAL' | 'PUNTO DE SILLA';
  claseCss: 'crit-max' | 'crit-min' | 'crit-saddle';
  colorHex: number;
  gradF: [number, number, number];
  gradG: [number, number, number];
}

export const SURFACE_LAGRANGE_PRESETS: Record<
  string,
  { label: string; f: string; g: string; domain: number }
> = {
  elipsoide_lineal: {
    label: 'Preset 1: Función lineal sobre elipsoide',
    f: 'x + 2y + 3z',
    g: 'x^2 + 2y^2 + 3z^2 - 6',
    domain: 3.0
  },
  toro_altura: {
    label: 'Preset 2: Altura inclinada sobre un Toro 3D',
    f: 'z + 0.5x',
    g: '(x^2 + y^2 + z^2 + 3)^2 - 16(x^2 + y^2)',
    domain: 3.4
  },
  distancia_superficie: {
    label: 'Preset 3: Distancia al origen sobre superficie cuártica',
    f: 'x^2 + y^2 + z^2',
    g: 'x^4 + y^4 + z^4 - 16',
    domain: 2.8
  },
  esfera_cubica: {
    label: 'Preset 4: Polinomio cúbico sobre esfera',
    f: 'x y z',
    g: 'x^2 + y^2 + z^2 - 3',
    domain: 2.5
  }
};

const gradNum = (fn: ScalarField3D): VectorField3D => (x, y, z) => {
  const h = 1e-3;
  return [
    (fn(x + h, y, z) - fn(x - h, y, z)) / (2 * h),
    (fn(x, y + h, z) - fn(x, y - h, z)) / (2 * h),
    (fn(x, y, z + h) - fn(x, y, z - h)) / (2 * h)
  ];
};

export function resolverLagrange3D(
  fLatex: string,
  gLatex: string,
  domainMax: number,
  lagrangeEl?: HTMLElement | null,
  hessianEl?: HTMLElement | null
): {
  fnF: ScalarField3D;
  fnG: ScalarField3D;
  soluciones: SurfaceLagrangeSolution[];
} {
  const fStr = latexANerdamer(fLatex);
  const gStr = latexANerdamer(gLatex);
  const LExpr = nerdamer(`(${fStr}) - lambda * (${gStr})`);

  const Lx = nerdamer.diff(LExpr, 'x');
  const Ly = nerdamer.diff(LExpr, 'y');
  const Lz = nerdamer.diff(LExpr, 'z');

  const Fx = nerdamer.diff(fStr, 'x');
  const Fy = nerdamer.diff(fStr, 'y');
  const Fz = nerdamer.diff(fStr, 'z');

  const Gx = nerdamer.diff(gStr, 'x');
  const Gy = nerdamer.diff(gStr, 'y');
  const Gz = nerdamer.diff(gStr, 'z');

  const Lxx = nerdamer.diff(Lx, 'x');
  const Lxy = nerdamer.diff(Lx, 'y');
  const Lxz = nerdamer.diff(Lx, 'z');
  const Lyy = nerdamer.diff(Ly, 'y');
  const Lyz = nerdamer.diff(Ly, 'z');
  const Lzz = nerdamer.diff(Lz, 'z');

  const fmt = (e: ReturnType<typeof nerdamer>) =>
    exprToTeX(e).replace(/(?<!\\)\blambda\b/g, '\\lambda');

  if (lagrangeEl) {
    renderLatex(
      `\\nabla \\mathcal{L} = \\begin{cases}
        ${fmt(Lx)} = 0 \\\\
        ${fmt(Ly)} = 0 \\\\
        ${fmt(Lz)} = 0 \\\\
        ${fmt(nerdamer(gStr))} = 0
      \\end{cases}`,
      lagrangeEl
    );
  }

  if (hessianEl) {
    renderLatex(
      `H_B = \\begin{bmatrix}
        0 & G_x & G_y & G_z \\\\
        G_x & \\mathcal{L}_{xx} & \\mathcal{L}_{xy} & \\mathcal{L}_{xz} \\\\
        G_y & \\mathcal{L}_{xy} & \\mathcal{L}_{yy} & \\mathcal{L}_{yz} \\\\
        G_z & \\mathcal{L}_{xz} & \\mathcal{L}_{yz} & \\mathcal{L}_{zz}
      \\end{bmatrix}`,
      hessianEl
    );
  }

  const vars3 = ['x', 'y', 'z'];
  const vars4 = ['x', 'y', 'z', 'lambda'];
  type ScalarField4D = (x: number, y: number, z: number, l: number) => number;

  const fnF = nerdamer(fStr).buildFunction(vars3) as ScalarField3D;
  const fnG = nerdamer(gStr).buildFunction(vars3) as ScalarField3D;
  const fnFx = Fx.buildFunction(vars3) as ScalarField3D;
  const fnFy = Fy.buildFunction(vars3) as ScalarField3D;
  const fnFz = Fz.buildFunction(vars3) as ScalarField3D;
  const fnGx = Gx.buildFunction(vars3) as ScalarField3D;
  const fnGy = Gy.buildFunction(vars3) as ScalarField3D;
  const fnGz = Gz.buildFunction(vars3) as ScalarField3D;

  const fnLx = Lx.buildFunction(vars4) as ScalarField4D;
  const fnLy = Ly.buildFunction(vars4) as ScalarField4D;
  const fnLz = Lz.buildFunction(vars4) as ScalarField4D;

  const fnLxx = Lxx.buildFunction(vars4) as ScalarField4D;
  const fnLxy = Lxy.buildFunction(vars4) as ScalarField4D;
  const fnLxz = Lxz.buildFunction(vars4) as ScalarField4D;
  const fnLyy = Lyy.buildFunction(vars4) as ScalarField4D;
  const fnLyz = Lyz.buildFunction(vars4) as ScalarField4D;
  const fnLzz = Lzz.buildFunction(vars4) as ScalarField4D;

  const soluciones: SurfaceLagrangeSolution[] = [];
  const coords = [
    -0.75 * domainMax,
    -0.25 * domainMax,
    0.25 * domainMax,
    0.75 * domainMax
  ];

  for (const x0 of coords) {
    for (const y0 of coords) {
      for (const z0 of coords) {
        for (const lam0 of [-0.8, 0.8]) {
          let x = x0;
          let y = y0;
          let z = z0;
          let lam = lam0;
          let conv = false;

          for (let it = 0; it < 22; it++) {
            const r0 = fnLx(x, y, z, lam);
            const r1 = fnLy(x, y, z, lam);
            const r2 = fnLz(x, y, z, lam);
            const r3 = fnG(x, y, z);

            if (
              !Number.isFinite(r0) ||
              !Number.isFinite(r1) ||
              !Number.isFinite(r2) ||
              !Number.isFinite(r3)
            ) {
              break;
            }
            if (Math.max(Math.abs(r0), Math.abs(r1), Math.abs(r2), Math.abs(r3)) < 1e-8) {
              conv = true;
              break;
            }

            const gx = fnGx(x, y, z);
            const gy = fnGy(x, y, z);
            const gz = fnGz(x, y, z);
            const lxx = fnLxx(x, y, z, lam);
            const lxy = fnLxy(x, y, z, lam);
            const lxz = fnLxz(x, y, z, lam);
            const lyy = fnLyy(x, y, z, lam);
            const lyz = fnLyz(x, y, z, lam);
            const lzz = fnLzz(x, y, z, lam);

            const J = [
              [lxx, lxy, lxz, -gx],
              [lxy, lyy, lyz, -gy],
              [lxz, lyz, lzz, -gz],
              [gx, gy, gz, 0]
            ];
            const d = resolverSistemaLineal(J, [-r0, -r1, -r2, -r3]);
            if (!d) break;

            x += d[0];
            y += d[1];
            z += d[2];
            lam += d[3];
            if (
              Math.abs(x) > domainMax * 2 ||
              Math.abs(y) > domainMax * 2 ||
              Math.abs(z) > domainMax * 2
            ) {
              break;
            }
          }

          if (
            conv &&
            Math.abs(x) <= domainMax &&
            Math.abs(y) <= domainMax &&
            Math.abs(z) <= domainMax
          ) {
            if (!soluciones.some((s) => Math.hypot(s.x - x, s.y - y, s.z - z) < 1e-3)) {
              const gx = fnGx(x, y, z);
              const gy = fnGy(x, y, z);
              const gz = fnGz(x, y, z);
              const lxx = fnLxx(x, y, z, lam);
              const lxy = fnLxy(x, y, z, lam);
              const lxz = fnLxz(x, y, z, lam);
              const lyy = fnLyy(x, y, z, lam);
              const lyz = fnLyz(x, y, z, lam);
              const lzz = fnLzz(x, y, z, lam);

              const HB = [
                [0, gx, gy, gz],
                [gx, lxx, lxy, lxz],
                [gy, lxy, lyy, lyz],
                [gz, lxz, lyz, lzz]
              ];
              const HB3 = [
                [0, gx, gy],
                [gx, lxx, lxy],
                [gy, lxy, lyy]
              ];

              const m3 = determinanteNxN(HB3);
              const m4 = determinanteNxN(HB);

              let tipo: SurfaceLagrangeSolution['tipo'] = 'PUNTO DE SILLA';
              let claseCss: SurfaceLagrangeSolution['claseCss'] = 'crit-saddle';
              let colorHex = 0xeab308;

              if (m3 > 1e-5 && m4 < -1e-5) {
                tipo = 'MÁXIMO LOCAL';
                claseCss = 'crit-max';
                colorHex = 0x10b981;
              } else if (m3 > 1e-5 && m4 > 1e-5) {
                tipo = 'MÍNIMO LOCAL';
                claseCss = 'crit-min';
                colorHex = 0xf43f5e;
              }

              soluciones.push({
                x,
                y,
                z,
                fVal: fnF(x, y, z),
                lambda: lam,
                m3,
                m4,
                tipo,
                claseCss,
                colorHex,
                gradF: [fnFx(x, y, z), fnFy(x, y, z), fnFz(x, y, z)],
                gradG: [gx, gy, gz]
              });
            }
          }
        }
      }
    }
  }

  return { fnF, fnG, soluciones };
}

/**
 * Monta la interfaz y la lógica completa del Módulo 1 (Optimización sobre Variedad
 * Implícita 3D G(x,y,z)=0) en el panel lateral y renderiza en la escena WebGPU.
 */
export async function mountSurfaceLagrangeModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Cian:</strong> Superficie restricción G(x,y,z)=0 |
    <strong>Ámbar:</strong> Superficie nivel óptima F=F*<br />
    <strong>Vectores en óptimo:</strong>
    <span style="color: #4ade80">Verde = ∇F</span> |
    <span style="color: #fb923c">Naranja = λ∇G</span> (colineales y normales a ambas)
  `;

  panel.innerHTML = `
    <div>
      <h2>1. Optimización sobre Variedad Implícita 3D</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        F(x,y,z) sujeto a G(x,y,z) = 0 + Isosuperficies + Hessiana 4×4
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Función Objetivo e Isosuperficie (MathLive)</div>
      <select id="m1PresetSelect"></select>

      <div class="math-row">
        <span class="math-lbl" id="m1LblF"></span>
        <math-field id="m1MfF">x + 2y + 3z</math-field>
      </div>
      <div class="math-row">
        <span class="math-lbl" id="m1LblG"></span>
        <math-field id="m1MfG">x^2 + 2y^2 + 3z^2 - 6</math-field>
      </div>

      <label class="check-row" style="margin-bottom: 10px;">
        <input type="checkbox" id="m1ChkIsoNivel" checked />
        Mostrar isosuperficie tangente F(x,y,z) = F* (ámbar)
      </label>

      <button id="m1BtnResolver">Calcular Extremos y Tangencia 3D</button>
      <div class="err-log" id="m1ErrLog"></div>
    </div>

    <div class="card">
      <div class="card-title">2. Sistema ∇L = 0 (4×4)</div>
      <div class="math-out" id="m1LagrangeRender"></div>
    </div>

    <div class="card">
      <div class="card-title">3. Hessiana Orlada 4×4</div>
      <div class="math-out" id="m1HessianRender"></div>
    </div>

    <div class="card">
      <div class="card-title">4. Puntos Críticos (clic para inspeccionar tangencia)</div>
      <div id="m1CriticosList"></div>
    </div>
  `;

  renderLatex('F(x,y,z) =', panel.querySelector('#m1LblF')!);
  renderLatex('G(x,y,z) =', panel.querySelector('#m1LblG')!);

  const presetSelect = panel.querySelector('#m1PresetSelect') as HTMLSelectElement;
  const mfF = panel.querySelector('#m1MfF') as MathfieldElement;
  const mfG = panel.querySelector('#m1MfG') as MathfieldElement;
  const chkIsoNivel = panel.querySelector('#m1ChkIsoNivel') as HTMLInputElement;
  const btnResolver = panel.querySelector('#m1BtnResolver') as HTMLButtonElement;
  const errLog = panel.querySelector('#m1ErrLog') as HTMLElement;
  const lagrangeRender = panel.querySelector('#m1LagrangeRender') as HTMLElement;
  const hessianRender = panel.querySelector('#m1HessianRender') as HTMLElement;
  const criticosList = panel.querySelector('#m1CriticosList') as HTMLElement;

  Object.entries(SURFACE_LAGRANGE_PRESETS).forEach(([key, preset]) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  });

  let meshObjetivo: THREE.Mesh | null = null;

  const renderizar = (
    fnF: ScalarField3D,
    fnG: ScalarField3D,
    soluciones: SurfaceLagrangeSolution[],
    domainMax: number,
    idxActivo = 0
  ) => {
    lab.limpiarEscena(domainMax);
    meshObjetivo = null;

    // Superficie de restricción G(x, y, z) = 0 (Cian)
    const geoG = extraerIsosuperficie(fnG, gradNum(fnG), domainMax, 28);
    const matG = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.38,
      side: THREE.FrontSide,
      depthWrite: false,
      roughness: 0.3
    });
    lab.grupoEscena.add(new THREE.Mesh(geoG, matG));

    // Isosuperficie tangente F(x, y, z) - F* = 0 (Ámbar)
    if (soluciones.length > 0 && soluciones[idxActivo]) {
      const fStar = soluciones[idxActivo].fVal;
      const fnIsoF: ScalarField3D = (x, y, z) => fnF(x, y, z) - fStar;
      const geoF = extraerIsosuperficie(fnIsoF, gradNum(fnIsoF), domainMax, 26);
      const matF = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.3
      });
      meshObjetivo = new THREE.Mesh(geoF, matF);
      meshObjetivo.visible = chkIsoNivel.checked;
      lab.grupoEscena.add(meshObjetivo);
    }

    // Puntos críticos y vectores normales nabla F y lambda * nabla G
    soluciones.forEach((sol, idx) => {
      const pos = mathToThree([sol.x, sol.y, sol.z]);
      const radio = idx === idxActivo ? 0.16 : 0.11;

      const esfera = new THREE.Mesh(
        new THREE.SphereGeometry(radio, 20, 20),
        new THREE.MeshStandardMaterial({
          color: sol.colorHex,
          emissive: sol.colorHex,
          emissiveIntensity: idx === idxActivo ? 0.6 : 0.2
        })
      );
      esfera.position.copy(pos);
      lab.grupoEscena.add(esfera);

      if (idx === idxActivo) {
        const vF = mathToThree(sol.gradF);
        if (vF.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(vF.clone().normalize(), pos, 1.35, 0x4ade80, 0.22, 0.14)
          );
        }
        const vG = mathToThree([
          sol.lambda * sol.gradG[0],
          sol.lambda * sol.gradG[1],
          sol.lambda * sol.gradG[2]
        ]);
        if (vG.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(vG.clone().normalize(), pos, 1.15, 0xfb923c, 0.2, 0.13)
          );
        }
      }
    });

    criticosList.innerHTML = '';
    if (soluciones.length === 0) {
      criticosList.innerHTML =
        '<div style="font-size:12px; color:#a1a1aa;">Sin puntos críticos en el cubo [-D, D]³.</div>';
    } else {
      soluciones.forEach((s, idx) => {
        const div = document.createElement('div');
        div.className = `crit-item ${s.claseCss} ${idx === idxActivo ? 'crit-active' : ''}`;
        div.innerHTML =
          `<strong>#${idx + 1} ${s.tipo}</strong><br>` +
          `(x, y, z) = (${s.x.toFixed(3)}, ${s.y.toFixed(3)}, ${s.z.toFixed(3)})<br>` +
          `F* = <strong>${s.fVal.toFixed(4)}</strong> | λ = ${s.lambda.toFixed(4)}<br>` +
          `Menores H_B: Δ₃=${s.m3.toFixed(2)}, Δ₄=${s.m4.toFixed(2)}`;
        div.onclick = () => renderizar(fnF, fnG, soluciones, domainMax, idx);
        criticosList.appendChild(div);
      });
    }

    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | Extremos: <strong>${soluciones.length}</strong>`;
  };

  const ejecutar = () => {
    errLog.textContent = '';
    try {
      const preset = SURFACE_LAGRANGE_PRESETS[presetSelect.value] ?? { domain: 3.0 };
      const res = resolverLagrange3D(
        mfF.getValue('latex'),
        mfG.getValue('latex'),
        preset.domain,
        lagrangeRender,
        hessianRender
      );
      renderizar(res.fnF, res.fnG, res.soluciones, preset.domain, 0);
    } catch (e) {
      errLog.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  chkIsoNivel.onchange = () => {
    if (meshObjetivo) meshObjetivo.visible = chkIsoNivel.checked;
  };

  presetSelect.onchange = () => {
    const p = SURFACE_LAGRANGE_PRESETS[presetSelect.value];
    if (!p) return;
    mfF.setValue(p.f);
    mfG.setValue(p.g);
    ejecutar();
  };

  btnResolver.onclick = ejecutar;

  await customElements.whenDefined('math-field');
  ejecutar();
}