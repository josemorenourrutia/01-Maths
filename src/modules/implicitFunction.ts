import * as THREE from 'three/webgpu';
import { latexANerdamer, renderLatex, exprToTeX, nerdamer } from '../core/symbolic';
import { resolverSistemaLineal, determinanteNxN } from '../core/linalg';
import { extraerIsosuperficie, mathToThree } from '../core/marchingTetrahedra';
import { extraerCurvaInterseccion } from './curveIntersection';
import type { LabSceneContext } from '../core/webgpuScene';
import type { ScalarField3D, VectorField3D } from '../core/types';

interface MathfieldElement extends HTMLElement {
  getValue(format?: string): string;
  setValue(value: string): void;
}

export interface ImplicitExtremumSolution {
  x: number;
  y: number;
  z: number;
  lambda: number;
  detHB: number;
  tipo: 'MÁXIMO DE z' | 'MÍNIMO DE z' | 'PUNTO INFLEXIÓN';
  claseCss: 'crit-max' | 'crit-min' | 'crit-saddle';
  colorHex: number;
  gradImpZ: [number, number];
  gradG: [number, number];
}

export const IMPLICIT_OPT_PRESETS: Record<
  string,
  { label: string; f: string; g: string; domain: number }
> = {
  folium: {
    label: 'Preset 1: Folium 3D (x³+y³+z³-3xyz=1) + Recta',
    f: 'x^3 + y^3 + z^3 - 3x y z - 1',
    g: 'x + y - 1',
    domain: 2.4
  },
  elipsoide_inclinado: {
    label: 'Preset 2: Elipsoide rotado + Circunferencia',
    f: 'x^2 + y^2 + z^2 + x z - 4',
    g: 'x^2 + y^2 - 1.5',
    domain: 2.6
  },
  toro_corte: {
    label: 'Preset 3: Toro 3D + Plano vertical desplazado',
    f: '(x^2 + y^2 + z^2 + 3)^2 - 16(x^2 + y^2)',
    g: 'x - 1.2',
    domain: 3.3
  },
  cuartica_elipse: {
    label: 'Preset 4: Superficie cuártica + Elipse',
    f: 'x^4 + y^4 + z^4 - 9',
    g: 'x^2 + 2y^2 - 2',
    domain: 2.4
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

export function resolverFuncionImplicita(
  fLatex: string,
  gLatex: string,
  domainMax: number,
  implicitGradEl?: HTMLElement | null,
  lagrangeEl?: HTMLElement | null
): {
  fnF: ScalarField3D;
  fnG: (x: number, y: number) => number;
  soluciones: ImplicitExtremumSolution[];
} {
  const fStr = latexANerdamer(fLatex);
  const gStr = latexANerdamer(gLatex);

  const Fx = nerdamer.diff(fStr, 'x');
  const Fy = nerdamer.diff(fStr, 'y');
  const Fz = nerdamer.diff(fStr, 'z');

  const gx = nerdamer.diff(gStr, 'x');
  const gy = nerdamer.diff(gStr, 'y');

  const zxExpr = nerdamer(`-(${Fx.toString()}) / (${Fz.toString()})`);
  const zyExpr = nerdamer(`-(${Fy.toString()}) / (${Fz.toString()})`);

  if (implicitGradEl) {
    renderLatex(
      `\\frac{\\partial z}{\\partial x} = -\\frac{F_x}{F_z} = ${exprToTeX(zxExpr)}, \\quad
       \\frac{\\partial z}{\\partial y} = -\\frac{F_y}{F_z} = ${exprToTeX(zyExpr)}`,
      implicitGradEl
    );
  }

  const LExpr = nerdamer(`z - lambda1 * (${fStr}) - lambda2 * (${gStr})`);
  const Lx = nerdamer.diff(LExpr, 'x');
  const Ly = nerdamer.diff(LExpr, 'y');
  const Lz = nerdamer.diff(LExpr, 'z');

  const Lxx = nerdamer.diff(Lx, 'x');
  const Lxy = nerdamer.diff(Lx, 'y');
  const Lxz = nerdamer.diff(Lx, 'z');
  const Lyy = nerdamer.diff(Ly, 'y');
  const Lyz = nerdamer.diff(Ly, 'z');
  const Lzz = nerdamer.diff(Lz, 'z');

  if (lagrangeEl) {
    renderLatex(
      `\\nabla \\mathcal{L} = \\begin{cases}
        -\\lambda_1 F_x - \\lambda_2 g_x = 0 \\\\
        -\\lambda_1 F_y - \\lambda_2 g_y = 0 \\\\
        1 - \\lambda_1 F_z = 0 \\implies \\lambda_1 = 1/F_z \\\\
        F(x,y,z) = 0, \\quad g(x,y) = 0
      \\end{cases}`,
      lagrangeEl
    );
  }

  const vars3 = ['x', 'y', 'z'];
  const vars2 = ['x', 'y'];
  const vars5 = ['x', 'y', 'z', 'lambda1', 'lambda2'];

  type ScalarField2D = (x: number, y: number) => number;
  type ScalarField5D = (x: number, y: number, z: number, l1: number, l2: number) => number;

  const fnF = nerdamer(fStr).buildFunction(vars3) as ScalarField3D;
  const fnG = nerdamer(gStr).buildFunction(vars2) as ScalarField2D;

  const fnFx = Fx.buildFunction(vars3) as ScalarField3D;
  const fnFy = Fy.buildFunction(vars3) as ScalarField3D;
  const fnFz = Fz.buildFunction(vars3) as ScalarField3D;
  const fnGx = gx.buildFunction(vars2) as ScalarField2D;
  const fnGy = gy.buildFunction(vars2) as ScalarField2D;

  const fnLx = Lx.buildFunction(vars5) as ScalarField5D;
  const fnLy = Ly.buildFunction(vars5) as ScalarField5D;
  const fnLz = Lz.buildFunction(vars5) as ScalarField5D;

  const fnLxx = Lxx.buildFunction(vars5) as ScalarField5D;
  const fnLxy = Lxy.buildFunction(vars5) as ScalarField5D;
  const fnLxz = Lxz.buildFunction(vars5) as ScalarField5D;
  const fnLyy = Lyy.buildFunction(vars5) as ScalarField5D;
  const fnLyz = Lyz.buildFunction(vars5) as ScalarField5D;
  const fnLzz = Lzz.buildFunction(vars5) as ScalarField5D;

  const soluciones: ImplicitExtremumSolution[] = [];
  const coords = [-0.7 * domainMax, -0.2 * domainMax, 0.25 * domainMax, 0.75 * domainMax];

  for (const x0 of coords) {
    for (const y0 of coords) {
      for (const z0 of coords) {
        for (const [l1_0, l2_0] of [
          [0.5, -0.5],
          [-0.5, 0.5]
        ]) {
          let x = x0;
          let y = y0;
          let z = z0;
          let l1 = l1_0;
          let l2 = l2_0;
          let conv = false;

          for (let it = 0; it < 24; it++) {
            const r0 = fnLx(x, y, z, l1, l2);
            const r1 = fnLy(x, y, z, l1, l2);
            const r2 = fnLz(x, y, z, l1, l2);
            const r3 = fnF(x, y, z);
            const r4 = fnG(x, y);

            if (![r0, r1, r2, r3, r4].every(Number.isFinite)) break;
            if (Math.max(Math.abs(r0), Math.abs(r1), Math.abs(r2), Math.abs(r3), Math.abs(r4)) < 1e-8) {
              conv = true;
              break;
            }

            const fx = fnFx(x, y, z);
            const fy = fnFy(x, y, z);
            const fz = fnFz(x, y, z);
            const gxv = fnGx(x, y);
            const gyv = fnGy(x, y);
            const lxx = fnLxx(x, y, z, l1, l2);
            const lxy = fnLxy(x, y, z, l1, l2);
            const lxz = fnLxz(x, y, z, l1, l2);
            const lyy = fnLyy(x, y, z, l1, l2);
            const lyz = fnLyz(x, y, z, l1, l2);
            const lzz = fnLzz(x, y, z, l1, l2);

            const J = [
              [lxx, lxy, lxz, -fx, -gxv],
              [lxy, lyy, lyz, -fy, -gyv],
              [lxz, lyz, lzz, -fz, 0],
              [fx, fy, fz, 0, 0],
              [gxv, gyv, 0, 0, 0]
            ];

            const d = resolverSistemaLineal(J, [-r0, -r1, -r2, -r3, -r4]);
            if (!d) break;

            x += d[0];
            y += d[1];
            z += d[2];
            l1 += d[3];
            l2 += d[4];
            if (Math.abs(x) > domainMax * 2 || Math.abs(y) > domainMax * 2 || Math.abs(z) > domainMax * 2) {
              break;
            }
          }

          if (conv && Math.abs(x) <= domainMax && Math.abs(y) <= domainMax && Math.abs(z) <= domainMax) {
            const fz = fnFz(x, y, z);
            if (Math.abs(fz) < 1e-5) continue;

            if (!soluciones.some((s) => Math.hypot(s.x - x, s.y - y, s.z - z) < 1e-3)) {
              const fx = fnFx(x, y, z);
              const fy = fnFy(x, y, z);
              const gxv = fnGx(x, y);
              const gyv = fnGy(x, y);
              const lxx = fnLxx(x, y, z, l1, l2);
              const lxy = fnLxy(x, y, z, l1, l2);
              const lxz = fnLxz(x, y, z, l1, l2);
              const lyy = fnLyy(x, y, z, l1, l2);
              const lyz = fnLyz(x, y, z, l1, l2);
              const lzz = fnLzz(x, y, z, l1, l2);

              const HB = [
                [0, 0, fx, fy, fz],
                [0, 0, gxv, gyv, 0],
                [fx, gxv, lxx, lxy, lxz],
                [fy, gyv, lxy, lyy, lyz],
                [fz, 0, lxz, lyz, lzz]
              ];

              const detHB = determinanteNxN(HB);

              let tipo: ImplicitExtremumSolution['tipo'] = 'PUNTO INFLEXIÓN';
              let claseCss: ImplicitExtremumSolution['claseCss'] = 'crit-saddle';
              let colorHex = 0xeab308;

              if (detHB > 1e-5) {
                tipo = 'MÁXIMO DE z';
                claseCss = 'crit-max';
                colorHex = 0x10b981;
              } else if (detHB < -1e-5) {
                tipo = 'MÍNIMO DE z';
                claseCss = 'crit-min';
                colorHex = 0xf43f5e;
              }

              soluciones.push({
                x,
                y,
                z,
                lambda: l2,
                detHB,
                tipo,
                claseCss,
                colorHex,
                gradImpZ: [-fx / fz, -fy / fz],
                gradG: [gxv, gyv]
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
 * Monta la interfaz y la lógica completa del Módulo 3 (Teorema de la Función Implícita 3D)
 * en el panel lateral y renderiza sobre la escena WebGPU compartida.
 */
export async function mountImplicitFunctionModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  backendStatus: HTMLElement
): Promise<void> {
  hudLegend.innerHTML = `
    <strong>Violeta:</strong> Superficie implícita F(x,y,z)=0 |
    <strong>Cian:</strong> Cilindro g(x,y)=0 |
    <strong>Tubo dorado:</strong> Corte 3D<br />
    <strong>Vectores en base:</strong>
    <span style="color: #4ade80">∇<sub>imp</sub>z = (-F<sub>x</sub>/F<sub>z</sub>, -F<sub>y</sub>/F<sub>z</sub>)</span>
    | <span style="color: #fb923c">λ∇g</span> (colineales en óptimo)
  `;

  panel.innerHTML = `
    <div>
      <h2>3. Teorema de la Función Implícita 3D</h2>
      <div style="font-size: 11.5px; color: #a1a1aa">
        Optimizar z implícito en F(x,y,z)=0 sujeto a g(x,y)=0
      </div>
    </div>

    <div class="card">
      <div class="card-title">1. Superficie Implícita y Restricción Plana</div>
      <select id="m3PresetSelect"></select>

      <div class="math-row">
        <span class="math-lbl" id="m3LblF"></span>
        <math-field id="m3MfF">x^3 + y^3 + z^3 - 3x y z - 1</math-field>
      </div>
      <div class="math-row">
        <span class="math-lbl" id="m3LblG"></span>
        <math-field id="m3MfG">x + y - 1</math-field>
      </div>

      <div class="checks-grid" style="grid-template-columns: 1fr 1fr;">
        <label class="check-row"><input type="checkbox" id="m3ChkSurfF" checked /> Superficie F=0 (Violeta)</label>
        <label class="check-row"><input type="checkbox" id="m3ChkCilG" checked /> Cilindro g=0 (Cian)</label>
      </div>

      <button id="m3BtnResolver">Optimizar Altura Implícita z(x,y)</button>
      <div class="err-log" id="m3ErrLog"></div>
    </div>

    <div class="card">
      <div class="card-title">2. Derivadas Implícitas (∂z/∂x, ∂z/∂y)</div>
      <div class="math-out" id="m3ImplicitGradRender"></div>
    </div>

    <div class="card">
      <div class="card-title">3. Sistema de Lagrange Ampliado</div>
      <div class="math-out" id="m3LagrangeRender"></div>
    </div>

    <div class="card">
      <div class="card-title">4. Extremos de z sobre F=0 ∩ g=0</div>
      <div id="m3CriticosList"></div>
    </div>
  `;

  renderLatex('F(x,y,z) =', panel.querySelector('#m3LblF')!);
  renderLatex('g(x,y) =', panel.querySelector('#m3LblG')!);

  const presetSelect = panel.querySelector('#m3PresetSelect') as HTMLSelectElement;
  const mfF = panel.querySelector('#m3MfF') as MathfieldElement;
  const mfG = panel.querySelector('#m3MfG') as MathfieldElement;

  const chkSurfF = panel.querySelector('#m3ChkSurfF') as HTMLInputElement;
  const chkCilG = panel.querySelector('#m3ChkCilG') as HTMLInputElement;

  const btnResolver = panel.querySelector('#m3BtnResolver') as HTMLButtonElement;
  const errLog = panel.querySelector('#m3ErrLog') as HTMLElement;
  const implicitGradRender = panel.querySelector('#m3ImplicitGradRender') as HTMLElement;
  const lagrangeRender = panel.querySelector('#m3LagrangeRender') as HTMLElement;
  const criticosList = panel.querySelector('#m3CriticosList') as HTMLElement;

  Object.entries(IMPLICIT_OPT_PRESETS).forEach(([key, preset]) => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = preset.label;
    presetSelect.appendChild(opt);
  });

  let meshSurfF: THREE.Mesh | null = null;
  let meshCilG: THREE.Mesh | null = null;

  const renderizar = (
    fnF: ScalarField3D,
    fnG: (x: number, y: number) => number,
    soluciones: ImplicitExtremumSolution[],
    domainMax: number,
    idxActivo = 0
  ) => {
    lab.limpiarEscena(domainMax);

    const zBaseVisual = -domainMax;

    // 1. Superficie implícita F(x, y, z) = 0 (Violeta)
    const geoF = extraerIsosuperficie(fnF, gradNum(fnF), domainMax, 28);
    meshSurfF = new THREE.Mesh(
      geoF,
      new THREE.MeshStandardMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.35
      })
    );
    meshSurfF.visible = chkSurfF.checked;
    lab.grupoEscena.add(meshSurfF);

    // 2. Cilindro/Plano vertical de restricción g(x, y) = 0 (Cian)
    const fnG3D: ScalarField3D = (x, y) => fnG(x, y);
    const geoG = extraerIsosuperficie(fnG3D, gradNum(fnG3D), domainMax, 26);
    meshCilG = new THREE.Mesh(
      geoG,
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        roughness: 0.35
      })
    );
    meshCilG.visible = chkCilG.checked;
    lab.grupoEscena.add(meshCilG);

    // 3. Tubo dorado suave sobre la intersección exacta F(x,y,z)=0 & g(x,y)=0
    const cadenasCurva = extraerCurvaInterseccion(fnF, fnG3D, domainMax, 36);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.25
    });

    for (const cad of cadenasCurva) {
      const pts = cad.map((v) => v.clone());
      if (pts.length < 3) continue;
      const esCerrada = pts[0].distanceTo(pts[pts.length - 1]) < 0.08;
      if (esCerrada) pts.pop();

      const spline = new THREE.CatmullRomCurve3(pts, esCerrada, 'centripetal', 0.5);
      const tubeGeo = new THREE.TubeGeometry(
        spline,
        Math.max(48, pts.length * 3),
        0.015,
        8,
        esCerrada
      );
      lab.grupoEscena.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    // 4. Puntos críticos y gradientes implícitos en el plano base z = -domainMax
    soluciones.forEach((sol, idx) => {
      const pos3D = mathToThree([sol.x, sol.z, sol.z]); // coordenada exacta en Three.js:
      pos3D.copy(mathToThree([sol.x, sol.y, sol.z]));
      const posBase = new THREE.Vector3(sol.x, zBaseVisual + 0.03, -sol.y);
      const radio = idx === idxActivo ? 0.15 : 0.1;

      const esfera = new THREE.Mesh(
        new THREE.SphereGeometry(radio, 20, 20),
        new THREE.MeshStandardMaterial({
          color: sol.colorHex,
          emissive: sol.colorHex,
          emissiveIntensity: idx === idxActivo ? 0.6 : 0.2
        })
      );
      esfera.position.copy(pos3D);
      lab.grupoEscena.add(esfera);

      lab.grupoEscena.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([posBase, pos3D]),
          new THREE.LineBasicMaterial({
            color: sol.colorHex,
            transparent: true,
            opacity: 0.6
          })
        )
      );

      if (idx === idxActivo) {
        const vImpZ = new THREE.Vector3(sol.gradImpZ[0], 0, -sol.gradImpZ[1]);
        if (vImpZ.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(vImpZ.clone().normalize(), posBase, 1.35, 0x4ade80, 0.22, 0.14)
          );
        }
        const vLamG = new THREE.Vector3(
          sol.lambda * sol.gradG[0],
          0,
          -sol.lambda * sol.gradG[1]
        );
        if (vLamG.length() > 1e-4) {
          lab.grupoEscena.add(
            new THREE.ArrowHelper(
              vLamG.clone().normalize(),
              posBase.clone().add(new THREE.Vector3(0, 0.04, 0)),
              1.15,
              0xfb923c,
              0.2,
              0.13
            )
          );
        }
      }
    });

    criticosList.innerHTML = '';
    if (soluciones.length === 0) {
      criticosList.innerHTML =
        '<div style="font-size:12px; color:#a1a1aa;">Sin extremos en el dominio [-D, D]³.</div>';
    } else {
      soluciones.forEach((s, idx) => {
        const div = document.createElement('div');
        div.className = `crit-item ${s.claseCss} ${idx === idxActivo ? 'crit-active' : ''}`;
        div.innerHTML =
          `<strong>#${idx + 1} ${s.tipo}</strong><br>` +
          `(x, y) = (${s.x.toFixed(3)}, ${s.y.toFixed(3)}) → <strong>z* = ${s.z.toFixed(4)}</strong><br>` +
          `∇<sub>imp</sub>z = (${s.gradImpZ[0].toFixed(3)}, ${s.gradImpZ[1].toFixed(3)})<br>` +
          `det(H_B) = ${s.detHB.toFixed(3)}`;
        div.onclick = () => renderizar(fnF, fnG, soluciones, domainMax, idx);
        criticosList.appendChild(div);
      });
    }

    const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
    backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel} | Ramas: <strong>${cadenasCurva.length}</strong> | Extremos z*: <strong>${soluciones.length}</strong>`;
  };

  const ejecutar = () => {
    errLog.textContent = '';
    try {
      const preset = IMPLICIT_OPT_PRESETS[presetSelect.value] ?? { domain: 2.5 };
      const res = resolverFuncionImplicita(
        mfF.getValue('latex'),
        mfG.getValue('latex'),
        preset.domain,
        implicitGradRender,
        lagrangeRender
      );
      renderizar(res.fnF, res.fnG, res.soluciones, preset.domain, 0);
    } catch (e) {
      errLog.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
    }
  };

  chkSurfF.onchange = () => {
    if (meshSurfF) meshSurfF.visible = chkSurfF.checked;
  };
  chkCilG.onchange = () => {
    if (meshCilG) meshCilG.visible = chkCilG.checked;
  };

  presetSelect.onchange = () => {
    const p = IMPLICIT_OPT_PRESETS[presetSelect.value];
    if (!p) return;
    mfF.setValue(p.f);
    mfG.setValue(p.g);
    ejecutar();
  };

  btnResolver.onclick = ejecutar;

  await customElements.whenDefined('math-field');
  ejecutar();
}