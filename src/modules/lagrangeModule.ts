import katex from 'katex';
import type { LabSceneContext } from '../core/webgpuScene';
import { DOMAIN_MAX } from './implicitCsg/types';
import {
  construirProblemaPersonalizado,
  PROBLEMAS_LAGRANGE,
  resolverProblemaOptimizacion,
  type ConfigProblemaPersonalizado,
  type DefinicionProblemaLagrange,
  type LagrangePresetId,
  type ResultadoOptimizacionCompleto,
  type TipoRegionCustom
} from './lagrange/lagrangeMath';
import { LagrangeVisualRig } from './lagrange/lagrangeScene';
import {
  construirProblemaPersonalizado3D,
  gradiente3D,
  PROBLEMAS_LAGRANGE_3D,
  resolverProblemaOptimizacion3D,
  type ConfigProblemaPersonalizado3D,
  type DefinicionProblemaLagrange3D,
  type Lagrange3DPresetId,
  type PuntoCritico3D,
  type ResultadoOptimizacion3D,
  type TipoRegionCustom3D
} from './lagrange/lagrangeMath3D';
import { Lagrange3DVisualRig } from './lagrange/lagrangeScene3D';
import {
  configurarMathField,
  leerExpresionMathField
} from './lagrange/lagrangeMathfield';
import {
  expresionALatex,
  gradienteSimbolico2D,
  gradienteSimbolico3D
} from './lagrange/lagrangeSymbolic';

function renderLatex(tex: string, displayMode = false): string {
  try {
    const cleanTex = tex.replace(/\*/g, ' ');
    return katex.renderToString(cleanTex, { throwOnError: false, displayMode });
  } catch {
    return tex;
  }
}

const RAW_EXPRS_2D: Record<
  Exclude<LagrangePresetId, 'personalizado'>,
  { f: string; g: string; g2?: string }
> = {
  disco_paraboloide: { f: 'x^2 + 2*y^2 - x', g: 'x^2 + y^2 - 1' },
  elipse_silla: { f: 'x^2 - y^2', g: 'x^2/2.25 + y^2 - 1' },
  cuadrado_vertices: { f: 'x*y - x - y + 0.5', g: 'max(|x|, |y|) - 1.2' },
  restriccion_lineal: { f: '0.65*(x^2 + y^2)', g: 'x + 2*y - 1.8' },
  interseccion_fronteras: {
    f: 'x - 1.3*y + 0.35*(x^2 + y^2)',
    g: 'x^2 + y^2 - 1.44',
    g2: 'x + y - 0.8'
  }
};

const RAW_EXPRS_3D: Record<
  Exclude<Lagrange3DPresetId, 'personalizado_3d'>,
  { f: string; g1: string; g2?: string }
> = {
  esfera_lineal: { f: 'x + 2*y + 2*z', g1: 'x^2 + y^2 + z^2 - 1.44' },
  bola_interior_frontera: { f: 'x^2 + 2*y^2 + 3*z^2 - x', g1: 'x^2 + y^2 + z^2 - 1.21' },
  dos_superficies_cilindro_plano: {
    f: 'x + y + 2*z',
    g1: 'x^2 + y^2 - 1',
    g2: 'x + y + z - 1'
  },
  caja_compacta_3d: { f: 'x*y*z - x - y + 0.5*z', g1: 'max(|x|, |y|, |z|) - 1.1' },
  desigualdad_1g: {
    f: '(x - 0.5)^2 + (y + 0.3)^2 + z^2',
    g1: 'x^2 + y^2 + z^2 - 1'
  },
  desigualdad_2g: {
    f: 'x + y + 2*z',
    g1: 'x^2 + y^2 - 1',
    g2: 'x + y + z - 1'
  }
};

export function mountLagrangeModule(
  lab: LabSceneContext,
  panel: HTMLElement,
  hudLegend: HTMLElement,
  _backendStatus: HTMLElement
): () => void {
  lab.limpiarEscena(DOMAIN_MAX);

  const rig2D = new LagrangeVisualRig();
  const rig3D = new Lagrange3DVisualRig();
  rig3D.root.visible = false;
  lab.grupoEscena.add(rig2D.root, rig3D.root);

  let dimension: '2d' | '3d' = '2d';

  // Estado 2D
  let presetId2D: LagrangePresetId = 'disco_paraboloide';
  let tParam2D = 0.333;
  let mostrarGradientes2D = true;
  let problemaActual2D: DefinicionProblemaLagrange = PROBLEMAS_LAGRANGE.disco_paraboloide;
  let resultado2D: ResultadoOptimizacionCompleto;

  const customCfg2D: ConfigProblemaPersonalizado = {
    exprF: 'x^2 - x y + y^2',
    tipoRegion: 'disco',
    radio: 1.1,
    semiA: 1.5,
    semiB: 0.9,
    xMin: -1.1,
    xMax: 1.1,
    yMin: -0.9,
    yMax: 1.2,
    exprG: 'x^2 + y^2 - 1.44',
    exprG2: 'x + y - 0.8'
  };

  // Estado 3D
  let presetId3D: Lagrange3DPresetId = 'esfera_lineal';
  let levelC3D = 0;
  let mostrarGradientes3D = true;
  let problemaActual3D: DefinicionProblemaLagrange3D = PROBLEMAS_LAGRANGE_3D.esfera_lineal;
  let resultado3D: ResultadoOptimizacion3D;
  let foco3D: PuntoCritico3D | null = null;

  const customCfg3D: ConfigProblemaPersonalizado3D = {
    exprF: 'x + 2y + 3z',
    tipoRegion: 'esfera',
    radio: 1.2,
    semiA: 1.4,
    semiB: 1.1,
    semiC: 0.9,
    xMin: -1.0,
    xMax: 1.0,
    yMin: -1.0,
    yMax: 1.0,
    zMin: -1.0,
    zMax: 1.0,
    exprG1: 'x^2 + y^2 - 1',
    exprG2: 'x + y + z - 1'
  };

  panel.innerHTML = `
    <style>
      math-field.lag-mf {
        display: block;
        width: 100%;
        box-sizing: border-box;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 4px;
        padding: 3px 6px;
        font-size: 13px;
        --caret-color: #38bdf8;
        --selection-background-color: rgba(56, 189, 248, 0.28);
      }
      math-field.lag-mf:focus-within {
        border-color: #38bdf8;
        outline: none;
      }
    </style>

    <div style="display:flex;flex-direction:column;gap:8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
        <h3 style="margin:0;color:#38bdf8;">Extremos y Lagrange</h3>
        <div style="display:flex;background:#0f172a;border:1px solid #334155;border-radius:6px;padding:2px;gap:2px;">
          <button id="lagDim2DBtn" type="button" style="padding:3px 8px;border:none;border-radius:4px;cursor:pointer;font-size:11px;font-weight:700;background:#0284c7;color:#fff;">
            2D (x,y)
          </button>
          <button id="lagDim3DBtn" type="button" style="padding:3px 8px;border:none;border-radius:4px;cursor:pointer;font-size:11px;font-weight:700;background:transparent;color:#94a3b8;">
            3D (x,y,z)
          </button>
        </div>
      </div>

      <!-- ================= PANEL MODO 2D ================= -->
      <div id="lagPane2D" style="display:flex;flex-direction:column;gap:8px;">
        <label style="display:flex;flex-direction:column;gap:3px;color:#cbd5e1;">
          <span>Problema de estudio (ℝ²):</span>
          <select id="lagPresetSelect">
            <option value="disco_paraboloide">${PROBLEMAS_LAGRANGE.disco_paraboloide.titulo}</option>
            <option value="elipse_silla">${PROBLEMAS_LAGRANGE.elipse_silla.titulo}</option>
            <option value="cuadrado_vertices">${PROBLEMAS_LAGRANGE.cuadrado_vertices.titulo}</option>
            <option value="restriccion_lineal">${PROBLEMAS_LAGRANGE.restriccion_lineal.titulo}</option>
            <option value="interseccion_fronteras">${PROBLEMAS_LAGRANGE.interseccion_fronteras.titulo}</option>
            <option value="personalizado">6. Personalizado (Función y región libre)</option>
          </select>
        </label>

        <div id="lagCustomBox" style="display:none;background:#111827;border:1px solid #334155;border-radius:6px;padding:7px 9px;flex-direction:column;gap:6px;">
          <label style="display:flex;flex-direction:column;gap:2px;color:#cbd5e1;font-size:11px;">
            <span>Función objetivo f(x, y):</span>
            <math-field id="lagInputF" class="lag-mf"></math-field>
          </label>

          <label style="display:flex;flex-direction:column;gap:2px;color:#cbd5e1;font-size:11px;">
            <span>Tipo de región / restricción:</span>
            <select id="lagCustomRegionType" style="background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:4px 6px;border-radius:4px;">
              <option value="disco">Disco compacto: x² + y² ≤ R²</option>
              <option value="elipse">Elipse compacta: x²/a² + y²/b² ≤ 1</option>
              <option value="rectangulo">Rectángulo: [x₀, x₁] × [y₀, y₁]</option>
              <option value="implicita_g">Restricción implícita libre: g(x, y) = 0</option>
              <option value="interseccion_2g">Intersección 2 fronteras: g₁ ≤ 0 y g₂ ≤ 0</option>
            </select>
          </label>

          <div id="lagParamsDisco" style="display:flex;gap:6px;align-items:center;font-size:11px;color:#cbd5e1;">
            <span>Radio R:</span>
            <input id="lagParamR" type="number" step="0.1" min="0.2" max="2.2" value="${customCfg2D.radio}" style="width:70px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:3px 5px;border-radius:4px;" />
          </div>

          <div id="lagParamsElipse" style="display:none;gap:8px;align-items:center;font-size:11px;color:#cbd5e1;">
            <span>a:</span>
            <input id="lagParamA" type="number" step="0.1" min="0.2" max="2.2" value="${customCfg2D.semiA}" style="width:60px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:3px 5px;border-radius:4px;" />
            <span>b:</span>
            <input id="lagParamB" type="number" step="0.1" min="0.2" max="2.2" value="${customCfg2D.semiB}" style="width:60px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:3px 5px;border-radius:4px;" />
          </div>

          <div id="lagParamsRect" style="display:none;grid-template-columns:1fr 1fr;gap:4px;font-size:11px;color:#cbd5e1;">
            <label>x₀: <input id="lagParamX0" type="number" step="0.1" value="${customCfg2D.xMin}" style="width:54px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>x₁: <input id="lagParamX1" type="number" step="0.1" value="${customCfg2D.xMax}" style="width:54px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>y₀: <input id="lagParamY0" type="number" step="0.1" value="${customCfg2D.yMin}" style="width:54px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>y₁: <input id="lagParamY1" type="number" step="0.1" value="${customCfg2D.yMax}" style="width:54px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
          </div>

          <div id="lagParamsImplicita" style="display:none;flex-direction:column;gap:2px;font-size:11px;color:#cbd5e1;">
            <span id="lagLabelG1">Curva de restricción g(x, y) = 0:</span>
            <math-field id="lagInputG" class="lag-mf"></math-field>
          </div>

          <div id="lagParamsImplicita2" style="display:none;flex-direction:column;gap:2px;font-size:11px;color:#cbd5e1;">
            <span>Segunda restricción g₂(x, y) ≤ 0:</span>
            <math-field id="lagInputG2" class="lag-mf"></math-field>
          </div>

          <button id="lagApplyCustomBtn" type="button" style="padding:5px 8px;background:#0284c7;border:none;color:#ffffff;font-weight:600;border-radius:4px;cursor:pointer;font-size:11.5px;">
            Resolver y visualizar
          </button>
          <div id="lagCustomError" style="display:none;color:#fca5a5;font-size:11px;"></div>
        </div>

        <div id="lagEnunciadoBox" style="background:#111827;border:1px solid #2e2e36;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:4px;"></div>

        <!-- Cálculo simbólico y numérico de gradientes 2D -->
        <div id="lagGradsCalc2DBox" style="background:#0f172a;border:1px solid #1e3a8a;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:5px;">
          <span style="color:#93c5fd;font-weight:600;font-size:11px;">Cálculo de gradientes y sistema ∇f = λ∇g:</span>
          <div id="lagGradsSymbolic2D" style="font-size:11px;display:flex;flex-direction:column;gap:3px;"></div>
          <div id="lagGradsEval2D" style="font-size:10.5px;border-top:1px solid #1e293b;padding-top:4px;color:#cbd5e1;"></div>
        </div>

        <div style="background:#111827;border:1px solid #2e2e36;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="color:#e2e8f0;font-weight:600;">Explorar frontera γ(t)</span>
            <span id="lagTValue" style="font-family:monospace;color:#facc15;">t = 0.333</span>
          </div>
          <input id="lagTSlider" type="range" min="0" max="1" step="0.002" value="0.333" style="width:100%;" />

          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <label style="display:flex;align-items:center;gap:5px;color:#cbd5e1;cursor:pointer;">
              <input id="lagShowGrads" type="checkbox" checked />
              <span>Mostrar ∇f y ∇g</span>
            </label>
            <button id="lagJumpOptBtn" type="button" style="padding:3px 7px;background:#1e293b;border:1px solid #475569;color:#facc15;border-radius:4px;cursor:pointer;font-size:11px;">
              Ir a tangencia
            </button>
          </div>

          <div id="lagLiveProbe" style="font-size:11px;color:#cbd5e1;border-top:1px solid #27272a;padding-top:5px;line-height:1.45;"></div>
        </div>

        <div style="display:flex;flex-direction:column;gap:4px;">
          <span style="color:#e2e8f0;font-weight:600;">Candidatos (Interior + Frontera + Vértices / Cruces):</span>
          <div id="lagCandidatesBox" style="display:flex;flex-direction:column;gap:4px;"></div>
        </div>

        <div id="lagNotaBox" style="background:#0f172a;border-left:3px solid #38bdf8;padding:6px 8px;color:#94a3b8;font-size:11px;line-height:1.4;"></div>
      </div>

      <!-- ================= PANEL MODO 3D ================= -->
      <div id="lagPane3D" style="display:none;flex-direction:column;gap:8px;">
        <label style="display:flex;flex-direction:column;gap:3px;color:#cbd5e1;">
          <span>Problema de estudio (ℝ³):</span>
          <select id="lag3DPresetSelect">
            <option value="esfera_lineal">${PROBLEMAS_LAGRANGE_3D.esfera_lineal?.titulo ?? '1. Esfera: ∇f = λ∇g en ℝ³'}</option>
            <option value="bola_interior_frontera">${PROBLEMAS_LAGRANGE_3D.bola_interior_frontera?.titulo ?? '2. Bola sólida: mínimo interior y máximo en frontera'}</option>
            <option value="dos_superficies_cilindro_plano">${PROBLEMAS_LAGRANGE_3D.dos_superficies_cilindro_plano?.titulo ?? '3. Dos restricciones: cilindro ∩ plano (λ₁, λ₂)'}</option>
            <option value="caja_compacta_3d">${PROBLEMAS_LAGRANGE_3D.caja_compacta_3d?.titulo ?? '4. Caja compacta: interior + caras + aristas + vértices'}</option>
            <option value="desigualdad_1g">${PROBLEMAS_LAGRANGE_3D.desigualdad_1g?.titulo ?? '5. Desigualdad 1 restricción: g₁(x,y,z) ≤ 0 (KKT)'}</option>
            <option value="desigualdad_2g">${PROBLEMAS_LAGRANGE_3D.desigualdad_2g?.titulo ?? '6. Desigualdades 2 restricciones: g₁ ≤ 0 ∧ g₂ ≤ 0 (KKT)'}</option>
            <option value="personalizado_3d">7. Personalizado 3D (f(x,y,z) y restricción)</option>
          </select>
        </label>

        <div id="lag3DCustomBox" style="display:none;background:#111827;border:1px solid #334155;border-radius:6px;padding:7px 9px;flex-direction:column;gap:6px;">
          <label style="display:flex;flex-direction:column;gap:2px;color:#cbd5e1;font-size:11px;">
            <span>Función objetivo f(x, y, z):</span>
            <math-field id="lag3DInputF" class="lag-mf"></math-field>
          </label>

          <label style="display:flex;flex-direction:column;gap:2px;color:#cbd5e1;font-size:11px;">
            <span>Tipo de restricción en ℝ³:</span>
            <select id="lag3DCustomRegionType" style="background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:4px 6px;border-radius:4px;">
              <option value="esfera">Esfera sólida: x² + y² + z² ≤ R²</option>
              <option value="elipsoide">Elipsoide: x²/a² + y²/b² + z²/c² ≤ 1</option>
              <option value="caja">Caja compacta: [x₀,x₁] × [y₀,y₁] × [z₀,z₁]</option>
              <option value="implicita_1g">1 igualdad: g(x, y, z) = 0 (1 multiplicador λ)</option>
              <option value="interseccion_2g">2 igualdades: g₁ = 0 y g₂ = 0 (λ₁, λ₂)</option>
              <option value="desigualdad_1g">1 desigualdad: g₁(x, y, z) ≤ 0 (KKT)</option>
              <option value="desigualdad_2g">2 desigualdades: g₁ ≤ 0 ∧ g₂ ≤ 0 (KKT)</option>
            </select>
          </label>

          <div id="lag3DParamsEsfera" style="display:flex;gap:6px;align-items:center;font-size:11px;color:#cbd5e1;">
            <span>Radio R:</span>
            <input id="lag3DParamR" type="number" step="0.1" min="0.25" max="2.1" value="${customCfg3D.radio}" style="width:70px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:3px 5px;border-radius:4px;" />
          </div>

          <div id="lag3DParamsElipsoide" style="display:none;gap:5px;align-items:center;font-size:11px;color:#cbd5e1;">
            <span>a:</span><input id="lag3DParamA" type="number" step="0.1" value="${customCfg3D.semiA}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" />
            <span>b:</span><input id="lag3DParamB" type="number" step="0.1" value="${customCfg3D.semiB}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" />
            <span>c:</span><input id="lag3DParamC" type="number" step="0.1" value="${customCfg3D.semiC}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" />
          </div>

          <div id="lag3DParamsCaja" style="display:none;grid-template-columns:1fr 1fr;gap:4px;font-size:11px;color:#cbd5e1;">
            <label>x₀: <input id="lag3DParamX0" type="number" step="0.1" value="${customCfg3D.xMin}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>x₁: <input id="lag3DParamX1" type="number" step="0.1" value="${customCfg3D.xMax}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>y₀: <input id="lag3DParamY0" type="number" step="0.1" value="${customCfg3D.yMin}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>y₁: <input id="lag3DParamY1" type="number" step="0.1" value="${customCfg3D.yMax}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>z₀: <input id="lag3DParamZ0" type="number" step="0.1" value="${customCfg3D.zMin}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
            <label>z₁: <input id="lag3DParamZ1" type="number" step="0.1" value="${customCfg3D.zMax}" style="width:48px;background:#0f172a;border:1px solid #475569;color:#f8fafc;padding:2px 4px;border-radius:4px;" /></label>
          </div>

          <div id="lag3DParamsG1" style="display:none;flex-direction:column;gap:2px;font-size:11px;color:#cbd5e1;">
            <span id="lag3DLabelG1">Superficie g₁(x, y, z) = 0:</span>
            <math-field id="lag3DInputG1" class="lag-mf"></math-field>
          </div>

          <div id="lag3DParamsG2" style="display:none;flex-direction:column;gap:2px;font-size:11px;color:#cbd5e1;">
            <span id="lag3DLabelG2">Segunda superficie g₂(x, y, z) = 0:</span>
            <math-field id="lag3DInputG2" class="lag-mf"></math-field>
          </div>

          <button id="lag3DApplyCustomBtn" type="button" style="padding:5px 8px;background:#0284c7;border:none;color:#ffffff;font-weight:600;border-radius:4px;cursor:pointer;font-size:11.5px;">
            Resolver y visualizar 3D
          </button>
          <div id="lag3DCustomError" style="display:none;color:#fca5a5;font-size:11px;"></div>
        </div>

        <div id="lag3DEnunciadoBox" style="background:#111827;border:1px solid #2e2e36;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:4px;"></div>

        <!-- Cálculo simbólico y numérico de gradientes 3D -->
        <div id="lagGradsCalc3DBox" style="background:#0f172a;border:1px solid #1e3a8a;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:5px;">
          <span style="color:#93c5fd;font-weight:600;font-size:11px;">Cálculo de gradientes en ℝ³:</span>
          <div id="lagGradsSymbolic3D" style="font-size:11px;display:flex;flex-direction:column;gap:3px;"></div>
          <div id="lagGradsEval3D" style="font-size:10.5px;border-top:1px solid #1e293b;padding-top:4px;color:#cbd5e1;"></div>
        </div>

        <div style="background:#111827;border:1px solid #2e2e36;border-radius:6px;padding:7px 9px;display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="color:#e2e8f0;font-weight:600;">Superficie de nivel f(x,y,z) = c</span>
            <span id="lag3DCValue" style="font-family:monospace;color:#38bdf8;">c = 0.00</span>
          </div>
          <input id="lag3DCSlider" type="range" min="-3" max="3" step="0.05" value="0" style="width:100%;" />
          <label style="display:flex;align-items:center;gap:5px;color:#cbd5e1;cursor:pointer;font-size:11px;">
            <input id="lag3DShowGrads" type="checkbox" checked />
            <span>Mostrar gradientes 3D (∇f rojo, ∇g₁ cian, ∇g₂ amarillo)</span>
          </label>
        </div>

        <div style="display:flex;flex-direction:column;gap:4px;">
          <span style="color:#e2e8f0;font-weight:600;">Puntos críticos en ℝ³ (clic para inspeccionar):</span>
          <div id="lag3DCandidatesBox" style="display:flex;flex-direction:column;gap:4px;"></div>
        </div>

        <div id="lag3DNotaBox" style="background:#0f172a;border-left:3px solid #38bdf8;padding:6px 8px;color:#94a3b8;font-size:11px;line-height:1.4;"></div>
      </div>
    </div>
  `;

  // ================= RENDERIZADO DE GRADIENTES SIMBÓLICOS =================
  const renderizarGradientesSimbolicos2D = () => {
    const box = panel.querySelector('#lagGradsSymbolic2D') as HTMLElement;
    let rawF = '';
    let rawG = '';
    let rawG2: string | undefined;

    if (presetId2D !== 'personalizado') {
      rawF = RAW_EXPRS_2D[presetId2D].f;
      rawG = RAW_EXPRS_2D[presetId2D].g;
      rawG2 = RAW_EXPRS_2D[presetId2D].g2;
    } else {
      rawF = customCfg2D.exprF;
      if (customCfg2D.tipoRegion === 'disco') rawG = `x^2 + y^2 - ${customCfg2D.radio}^2`;
      else if (customCfg2D.tipoRegion === 'elipse')
        rawG = `x^2/${customCfg2D.semiA}^2 + y^2/${customCfg2D.semiB}^2 - 1`;
      else if (customCfg2D.tipoRegion === 'rectangulo')
        rawG = `x \\in [${customCfg2D.xMin}, ${customCfg2D.xMax}],\\; y \\in [${customCfg2D.yMin}, ${customCfg2D.yMax}]`;
      else if (customCfg2D.tipoRegion === 'interseccion_2g') {
        rawG = customCfg2D.exprG;
        rawG2 = customCfg2D.exprG2;
      } else {
        rawG = customCfg2D.exprG;
      }
    }

    const gradFSimb = gradienteSimbolico2D(rawF);

    if (
      presetId2D === 'cuadrado_vertices' ||
      (presetId2D === 'personalizado' && customCfg2D.tipoRegion === 'rectangulo')
    ) {
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f(x, y) = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#93c5fd;">${renderLatex(`\\text{Lados: } \\nabla g = (\\pm 1, 0) \\text{ o } (0, \\pm 1)`)}</div>
      `;
      return;
    }

    if (rawG2) {
      const gradG1Simb = gradienteSimbolico2D(rawG);
      const gradG2Simb = gradienteSimbolico2D(rawG2);
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f(x, y) = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#7dd3fc;">${renderLatex(`\\nabla g_1(x, y) = ${gradG1Simb.latexGrad}`)}</div>
        <div style="color:#fde047;">${renderLatex(`\\nabla g_2(x, y) = ${gradG2Simb.latexGrad}`)}</div>
      `;
    } else {
      const gradGSimb = gradienteSimbolico2D(rawG);
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f(x, y) = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#7dd3fc;">${renderLatex(`\\nabla g(x, y) = ${gradGSimb.latexGrad}`)}</div>
      `;
    }
  };

  const renderizarGradientesSimbolicos3D = () => {
    const box = panel.querySelector('#lagGradsSymbolic3D') as HTMLElement;
    let rawF = '';
    let rawG1 = '';
    let rawG2: string | undefined;

    if (presetId3D !== 'personalizado_3d') {
      rawF = RAW_EXPRS_3D[presetId3D].f;
      rawG1 = RAW_EXPRS_3D[presetId3D].g1;
      rawG2 = RAW_EXPRS_3D[presetId3D].g2;
    } else {
      rawF = customCfg3D.exprF;
      if (customCfg3D.tipoRegion === 'esfera')
        rawG1 = `x^2 + y^2 + z^2 - ${customCfg3D.radio}^2`;
      else if (customCfg3D.tipoRegion === 'elipsoide')
        rawG1 = `x^2/${customCfg3D.semiA}^2 + y^2/${customCfg3D.semiB}^2 + z^2/${customCfg3D.semiC}^2 - 1`;
      else if (customCfg3D.tipoRegion === 'caja') rawG1 = 'caja';
      else if (
        customCfg3D.tipoRegion === 'interseccion_2g' ||
        customCfg3D.tipoRegion === 'desigualdad_2g'
      ) {
        rawG1 = customCfg3D.exprG1;
        rawG2 = customCfg3D.exprG2;
      } else {
        rawG1 = customCfg3D.exprG1;
      }
    }

    const gradFSimb = gradienteSimbolico3D(rawF);

    if (rawG1 === 'caja' || presetId3D === 'caja_compacta_3d') {
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f(x, y, z) = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#93c5fd;">${renderLatex(`\\text{Caras: } \\nabla g \\in \\{(\\pm 1,0,0), (0,\\pm 1,0), (0,0,\\pm 1)\\}`)}</div>
      `;
      return;
    }

    if (rawG2) {
      const g1S = gradienteSimbolico3D(rawG1);
      const g2S = gradienteSimbolico3D(rawG2);
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#7dd3fc;">${renderLatex(`\\nabla g_1 = ${g1S.latexGrad}`)}</div>
        <div style="color:#fde047;">${renderLatex(`\\nabla g_2 = ${g2S.latexGrad}`)}</div>
      `;
    } else {
      const g1S = gradienteSimbolico3D(rawG1);
      box.innerHTML = `
        <div style="color:#fca5a5;">${renderLatex(`\\nabla f(x, y, z) = ${gradFSimb.latexGrad}`)}</div>
        <div style="color:#7dd3fc;">${renderLatex(`\\nabla g(x, y, z) = ${g1S.latexGrad}`)}</div>
      `;
    }
  };

  // ================= LÓGICA MODO 2D =================
  const actualizarVisibilidadSubpanelesCustom2D = () => {
    const customBox = panel.querySelector('#lagCustomBox') as HTMLElement;
    customBox.style.display = presetId2D === 'personalizado' ? 'flex' : 'none';

    const pDisco = panel.querySelector('#lagParamsDisco') as HTMLElement;
    const pElipse = panel.querySelector('#lagParamsElipse') as HTMLElement;
    const pRect = panel.querySelector('#lagParamsRect') as HTMLElement;
    const pImp = panel.querySelector('#lagParamsImplicita') as HTMLElement;
    const pImp2 = panel.querySelector('#lagParamsImplicita2') as HTMLElement;
    const labelG1 = panel.querySelector('#lagLabelG1') as HTMLElement;

    const esImplicita =
      customCfg2D.tipoRegion === 'implicita_g' || customCfg2D.tipoRegion === 'interseccion_2g';

    pDisco.style.display = customCfg2D.tipoRegion === 'disco' ? 'flex' : 'none';
    pElipse.style.display = customCfg2D.tipoRegion === 'elipse' ? 'flex' : 'none';
    pRect.style.display = customCfg2D.tipoRegion === 'rectangulo' ? 'grid' : 'none';
    pImp.style.display = esImplicita ? 'flex' : 'none';
    pImp2.style.display = customCfg2D.tipoRegion === 'interseccion_2g' ? 'flex' : 'none';
    labelG1.textContent =
      customCfg2D.tipoRegion === 'interseccion_2g'
        ? 'Primera restricción g₁(x, y) ≤ 0:'
        : 'Curva de restricción g(x, y) = 0:';
  };

  const actualizarSondaFrontera2D = () => {
    const estado = rig2D.updateProbeAtT(problemaActual2D, tParam2D, mostrarGradientes2D);

    const tLabel = panel.querySelector('#lagTValue') as HTMLElement;
    tLabel.textContent = `t = ${estado.t.toFixed(3)}`;

    const esEsquinaOCruce = problemaActual2D.tEspeciales.some(
      (te) => Math.abs(te - estado.t) < 6e-3
    );

    const lambdaTxt =
      esEsquinaOCruce || !Number.isFinite(estado.lambdaProyectado)
        ? 'N/A (esquina / cruce)'
        : estado.lambdaProyectado.toFixed(3);

    const badgeTangencia = esEsquinaOCruce
      ? `<span style="background:#713f12;color:#fde047;padding:1px 5px;border-radius:4px;font-weight:700;">VÉRTICE / CRUCE FRONTERAS</span>`
      : estado.esTangente
        ? `<span style="background:#065f46;color:#6ee7b7;padding:1px 5px;border-radius:4px;font-weight:700;">TANGENTE: ∇f ≈ λ∇g</span>`
        : `<span style="background:#1e293b;color:#94a3b8;padding:1px 5px;border-radius:4px;">‖∇f - λ∇g‖ = ${estado.residuoColinealidad.toFixed(3)}</span>`;

    const liveProbe = panel.querySelector('#lagLiveProbe') as HTMLElement;
    liveProbe.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
        <span><strong>γ(t)</strong> = (${estado.x.toFixed(2)}, ${estado.y.toFixed(2)})</span>
        <span><strong>f</strong> = <span style="color:#38bdf8;font-weight:700;">${estado.z.toFixed(3)}</span></span>
      </div>
      <div style="display:flex;justify-content:space-between;font-family:monospace;font-size:10.5px;">
        <span style="color:#f87171;">∇f=(${estado.gradF[0].toFixed(2)}, ${estado.gradF[1].toFixed(2)})</span>
        <span style="color:#38bdf8;">∇g=(${estado.gradG[0].toFixed(2)}, ${estado.gradG[1].toFixed(2)})</span>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
        <span><strong>λ</strong> = ${lambdaTxt}</span>
        ${badgeTangencia}
      </div>
    `;

    const evalBox = panel.querySelector('#lagGradsEval2D') as HTMLElement;
    const pStr = `(${estado.x.toFixed(2)},\\; ${estado.y.toFixed(2)})`;
    const gfStr = `(${estado.gradF[0].toFixed(2)},\\; ${estado.gradF[1].toFixed(2)})`;
    const ggStr = `(${estado.gradG[0].toFixed(2)},\\; ${estado.gradG[1].toFixed(2)})`;
    const lamFormula =
      esEsquinaOCruce || !Number.isFinite(estado.lambdaProyectado)
        ? '\\text{Esquina: } \\nabla g \\text{ no único}'
        : `\\lambda = \\frac{\\nabla f \\cdot \\nabla g}{\\|\\nabla g\\|^2} = ${estado.lambdaProyectado.toFixed(3)}`;

    evalBox.innerHTML = `
      <div>${renderLatex(`\\text{En } P = ${pStr}:\\quad \\nabla f(P) = ${gfStr},\\; \\nabla g(P) = ${ggStr}`)}</div>
      <div style="margin-top:2px;color:#fde047;">${renderLatex(lamFormula)}</div>
    `;
  };

  const renderizarTablaCandidatos2D = () => {
    const box = panel.querySelector('#lagCandidatesBox') as HTMLElement;
    box.innerHTML = '';

    for (const c of resultado2D.candidatos) {
      const row = document.createElement('div');
      row.style.cssText =
        'background:#111827;border:1px solid #27272a;border-radius:5px;padding:5px 7px;display:flex;flex-direction:column;gap:2px;font-size:11px;';

      let badgeHtml = `<span style="background:#1e293b;color:#94a3b8;padding:1px 5px;border-radius:3px;font-size:10px;">CANDIDATO</span>`;
      if (c.rol === 'MAX_ABS') {
        badgeHtml = `<span style="background:#78350f;color:#fbbf24;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">MÁX ABS</span>`;
        row.style.borderColor = '#b45309';
      } else if (c.rol === 'MIN_ABS') {
        badgeHtml = `<span style="background:#064e3b;color:#34d399;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">MÍN ABS</span>`;
        row.style.borderColor = '#047857';
      } else if (c.rol === 'SILLA_INT') {
        badgeHtml = `<span style="background:#881337;color:#fda4af;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">SILLA (DESCARTADO)</span>`;
      }

      let detalleExtra = `<span style="color:#94a3b8;">Punto esquina / frontera</span>`;
      if (c.origen === 'interior') {
        detalleExtra = `<span style="color:#94a3b8;">${c.hessianaInfo ?? '∇f = 0'}</span>`;
      } else if (c.origen === 'interseccion_fronteras') {
        detalleExtra = `<span style="color:#fde047;">Cruce fronteras (g₁ = g₂ = 0)</span>`;
      } else if (c.origen === 'vertice') {
        detalleExtra = `<span style="color:#cbd5e1;">Vértice del dominio</span>`;
      } else if (c.lambda !== undefined && Number.isFinite(c.lambda)) {
        detalleExtra = `<span style="color:#94a3b8;">Lagrange: λ = ${c.lambda.toFixed(3)}</span>`;
      }

      row.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="color:#f1f5f9;">(${c.x.toFixed(2)}, ${c.y.toFixed(2)})</strong>
          ${badgeHtml}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          ${detalleExtra}
          <span style="color:#e2e8f0;font-family:monospace;">f = <strong>${c.z.toFixed(3)}</strong></span>
        </div>
      `;

      if (c.tParam !== undefined) {
        row.style.cursor = 'pointer';
        const targetT = c.tParam;
        row.addEventListener('click', () => {
          tParam2D = targetT;
          const sliderEl = panel.querySelector('#lagTSlider') as HTMLInputElement | null;
          if (sliderEl) sliderEl.value = tParam2D.toFixed(3);
          actualizarSondaFrontera2D();
        });
      }

      box.appendChild(row);
    }
  };

  const ejecutarProblema2D = (problema: DefinicionProblemaLagrange) => {
    problemaActual2D = problema;
    resultado2D = resolverProblemaOptimizacion(problemaActual2D);
    rig2D.buildProblemScene(resultado2D);

    const primerFrontera = resultado2D.candidatos.find(
      (c) => c.tParam !== undefined && (c.rol === 'MAX_ABS' || c.rol === 'MIN_ABS')
    );
    if (primerFrontera && primerFrontera.tParam !== undefined) {
      tParam2D = primerFrontera.tParam;
      const sliderEl = panel.querySelector('#lagTSlider') as HTMLInputElement | null;
      if (sliderEl) sliderEl.value = tParam2D.toFixed(3);
    }

    const objetivoLatex =
      presetId2D === 'personalizado'
        ? `f(x, y) = ${expresionALatex(customCfg2D.exprF)}`
        : problemaActual2D.latexObjetivo;

    (panel.querySelector('#lagEnunciadoBox') as HTMLElement).innerHTML = `
      <div>${renderLatex(objetivoLatex)}</div>
      <div style="color:#93c5fd;">${renderLatex(problemaActual2D.latexRestriccion)}</div>
      <div style="color:#fde047;font-size:11px;">${renderLatex(problemaActual2D.latexParametrizacion)}</div>
    `;
    (panel.querySelector('#lagNotaBox') as HTMLElement).textContent =
      problemaActual2D.notaPedagogica;

    renderizarGradientesSimbolicos2D();
    renderizarTablaCandidatos2D();
    actualizarSondaFrontera2D();
  };

  // ================= LÓGICA MODO 3D =================
  const actualizarVisibilidadSubpanelesCustom3D = () => {
    const box = panel.querySelector('#lag3DCustomBox') as HTMLElement;
    box.style.display = presetId3D === 'personalizado_3d' ? 'flex' : 'none';

    (panel.querySelector('#lag3DParamsEsfera') as HTMLElement).style.display =
      customCfg3D.tipoRegion === 'esfera' ? 'flex' : 'none';
    (panel.querySelector('#lag3DParamsElipsoide') as HTMLElement).style.display =
      customCfg3D.tipoRegion === 'elipsoide' ? 'flex' : 'none';
    (panel.querySelector('#lag3DParamsCaja') as HTMLElement).style.display =
      customCfg3D.tipoRegion === 'caja' ? 'grid' : 'none';

    const tieneG1 =
      customCfg3D.tipoRegion === 'implicita_1g' ||
      customCfg3D.tipoRegion === 'interseccion_2g' ||
      customCfg3D.tipoRegion === 'desigualdad_1g' ||
      customCfg3D.tipoRegion === 'desigualdad_2g';

    const tieneG2 =
      customCfg3D.tipoRegion === 'interseccion_2g' ||
      customCfg3D.tipoRegion === 'desigualdad_2g';

    const esDesig =
      customCfg3D.tipoRegion === 'desigualdad_1g' ||
      customCfg3D.tipoRegion === 'desigualdad_2g';

    (panel.querySelector('#lag3DParamsG1') as HTMLElement).style.display = tieneG1 ? 'flex' : 'none';
    (panel.querySelector('#lag3DParamsG2') as HTMLElement).style.display = tieneG2 ? 'flex' : 'none';

    const lblG1 = panel.querySelector('#lag3DLabelG1') as HTMLElement;
    const lblG2 = panel.querySelector('#lag3DLabelG2') as HTMLElement;
    lblG1.textContent = esDesig
      ? 'Restricción g₁(x, y, z) ≤ 0:'
      : 'Superficie g₁(x, y, z) = 0:';
    lblG2.textContent = esDesig
      ? 'Segunda restricción g₂(x, y, z) ≤ 0:'
      : 'Segunda superficie g₂(x, y, z) = 0:';
  };

  const actualizarVisual3D = () => {
    (panel.querySelector('#lag3DCValue') as HTMLElement).textContent = `c = ${levelC3D.toFixed(2)}`;
    rig3D.updateLevelSetAndFocus(problemaActual3D, levelC3D, foco3D, mostrarGradientes3D);

    const eval3DBox = panel.querySelector('#lagGradsEval3D') as HTMLElement;
    if (!foco3D) {
      eval3DBox.innerHTML = '<span>Selecciona un punto crítico para evaluar ∇f y ∇g.</span>';
      return;
    }

    const gf = gradiente3D(problemaActual3D.f, foco3D.x, foco3D.y, foco3D.z);
    const gg1 = gradiente3D(problemaActual3D.g1, foco3D.x, foco3D.y, foco3D.z);
    const pStr = `(${foco3D.x.toFixed(2)},\\; ${foco3D.y.toFixed(2)},\\; ${foco3D.z.toFixed(2)})`;
    const gfStr = `(${gf[0].toFixed(2)},\\; ${gf[1].toFixed(2)},\\; ${gf[2].toFixed(2)})`;
    const gg1Str = `(${gg1[0].toFixed(2)},\\; ${gg1[1].toFixed(2)},\\; ${gg1[2].toFixed(2)})`;

    if (foco3D.origen === 'interior_3d') {
      const lamsInactivos =
        problemaActual3D.tipo === 'desigualdad_2g'
          ? '\\lambda_1 = 0,\\; \\lambda_2 = 0\\; (\\text{inactivas})'
          : problemaActual3D.tipo === 'desigualdad_1g'
            ? '\\lambda_1 = 0\\; (\\text{inactiva})'
            : '\\text{Interior estricto}';
      eval3DBox.innerHTML = `
        <div>${renderLatex(`\\text{Interior } P = ${pStr}:\\quad \\nabla f(P) = ${gfStr} = \\mathbf{0}`)}</div>
        <div style="color:#6ee7b7;margin-top:2px;">${renderLatex(lamsInactivos)}</div>
      `;
    } else if (foco3D.origen === 'superficie_g2' && problemaActual3D.g2) {
      const gg2 = gradiente3D(problemaActual3D.g2, foco3D.x, foco3D.y, foco3D.z);
      const gg2Str = `(${gg2[0].toFixed(2)},\\; ${gg2[1].toFixed(2)},\\; ${gg2[2].toFixed(2)})`;
      eval3DBox.innerHTML = `
        <div>${renderLatex(`\\text{En } P = ${pStr}:\\quad \\nabla f = ${gfStr},\\; \\nabla g_2 = ${gg2Str}`)}</div>
        <div style="color:#fde047;margin-top:2px;">${renderLatex(`\\lambda_1 = 0\\; (g_1<0),\\quad \\lambda_2 = ${(foco3D.lambda2 ?? 0).toFixed(3)}\\; (g_2=0)`)}</div>
      `;
    } else if (problemaActual3D.g2 && foco3D.lambda2 !== undefined) {
      const gg2 = gradiente3D(problemaActual3D.g2, foco3D.x, foco3D.y, foco3D.z);
      const gg2Str = `(${gg2[0].toFixed(2)},\\; ${gg2[1].toFixed(2)},\\; ${gg2[2].toFixed(2)})`;
      const estadoL2 =
        foco3D.origen === 'superficie_lagrange'
          ? '\\lambda_2 = 0\\; (g_2<0)'
          : `\\lambda_2 = ${foco3D.lambda2.toFixed(3)}`;
      eval3DBox.innerHTML = `
        <div>${renderLatex(`\\text{En } P = ${pStr}:\\quad \\nabla f = ${gfStr}`)}</div>
        <div>${renderLatex(`\\nabla g_1 = ${gg1Str},\\quad \\nabla g_2 = ${gg2Str}`)}</div>
        <div style="color:#fde047;margin-top:2px;">${renderLatex(`\\lambda_1 = ${(foco3D.lambda1 ?? 0).toFixed(3)},\\quad ${estadoL2}`)}</div>
      `;
    } else {
      const lamStr =
        foco3D.lambda1 !== undefined && Number.isFinite(foco3D.lambda1)
          ? `\\lambda_1 = ${foco3D.lambda1.toFixed(3)}`
          : '\\text{Vértice / arista}';
      eval3DBox.innerHTML = `
        <div>${renderLatex(`\\text{En } P = ${pStr}:\\quad \\nabla f = ${gfStr},\\; \\nabla g = ${gg1Str}`)}</div>
        <div style="color:#fde047;margin-top:2px;">${renderLatex(`\\nabla f(P) = \\lambda_1 \\nabla g(P) \\implies ${lamStr}`)}</div>
      `;
    }
  };

  const renderizarCandidatos3D = () => {
    const box = panel.querySelector('#lag3DCandidatesBox') as HTMLElement;
    box.innerHTML = '';

    for (const c of resultado3D.candidatos) {
      const row = document.createElement('div');
      row.style.cssText =
        'background:#111827;border:1px solid #27272a;border-radius:5px;padding:5px 7px;display:flex;flex-direction:column;gap:2px;font-size:11px;cursor:pointer;';

      let badgeHtml = `<span style="background:#1e293b;color:#94a3b8;padding:1px 5px;border-radius:3px;font-size:10px;">CANDIDATO</span>`;
      if (c.rol === 'MAX_ABS') {
        badgeHtml = `<span style="background:#78350f;color:#fbbf24;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">MÁX ABS</span>`;
        row.style.borderColor = '#b45309';
      } else if (c.rol === 'MIN_ABS') {
        badgeHtml = `<span style="background:#064e3b;color:#34d399;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">MÍN ABS</span>`;
        row.style.borderColor = '#047857';
      } else if (c.rol === 'SILLA_INT') {
        badgeHtml = `<span style="background:#881337;color:#fda4af;padding:1px 5px;border-radius:3px;font-weight:700;font-size:10px;">SILLA 3D</span>`;
      }

      let detalle = `<span style="color:#94a3b8;">Frontera 3D</span>`;
      if (c.origen === 'interior_3d') {
        const tagKkt =
          problemaActual3D.tipo === 'desigualdad_1g' || problemaActual3D.tipo === 'desigualdad_2g'
            ? ' · λ=0 (inactiva)'
            : '';
        detalle = `<span style="color:#94a3b8;">${c.hessianaInfo ?? 'Interior ∇f = 0'}${tagKkt}</span>`;
      } else if (c.origen === 'curva_2_multiplicadores') {
        detalle = `<span style="color:#fde047;">g₁=g₂=0: λ₁=${(c.lambda1 ?? 0).toFixed(2)}, λ₂=${(c.lambda2 ?? 0).toFixed(2)}</span>`;
      } else if (c.origen === 'superficie_g2') {
        detalle = `<span style="color:#fde047;">g₂=0 activa: λ₁=0, λ₂=${(c.lambda2 ?? 0).toFixed(2)}</span>`;
      } else if (c.origen === 'arista_3d') {
        detalle = `<span style="color:#cbd5e1;">Arista de caja (1D)</span>`;
      } else if (c.origen === 'vertice_3d') {
        detalle = `<span style="color:#fde047;">Vértice de caja (0D)</span>`;
      } else if (c.lambda1 !== undefined && Number.isFinite(c.lambda1)) {
        const tagG2 =
          problemaActual3D.tipo === 'desigualdad_2g' ? ', λ₂=0' : '';
        detalle = `<span style="color:#94a3b8;">g₁=0 activa: λ₁=${c.lambda1.toFixed(3)}${tagG2}</span>`;
      }

      row.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="color:#f1f5f9;">(${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)})</strong>
          ${badgeHtml}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          ${detalle}
          <span style="color:#e2e8f0;font-family:monospace;">f = <strong>${c.valorF.toFixed(3)}</strong></span>
        </div>
      `;

      row.addEventListener('click', () => {
        foco3D = c;
        levelC3D = c.valorF;
        const cSlider = panel.querySelector('#lag3DCSlider') as HTMLInputElement;
        cSlider.value = levelC3D.toFixed(2);
        actualizarVisual3D();
      });

      box.appendChild(row);
    }
  };

  const ejecutarProblema3D = (problema: DefinicionProblemaLagrange3D) => {
    problemaActual3D = problema;
    resultado3D = resolverProblemaOptimizacion3D(problemaActual3D);
    rig3D.buildProblemScene(resultado3D);

    foco3D = resultado3D.maxAbsoluto ?? resultado3D.candidatos[0] ?? null;
    levelC3D = foco3D ? foco3D.valorF : 0;

    const cSlider = panel.querySelector('#lag3DCSlider') as HTMLInputElement;
    const minC = Math.min(resultado3D.fMinBox, levelC3D - 0.5);
    const maxC = Math.max(resultado3D.fMaxBox, levelC3D + 0.5);
    cSlider.min = minC.toFixed(2);
    cSlider.max = maxC.toFixed(2);
    cSlider.step = Math.max(0.02, (maxC - minC) / 120).toFixed(3);
    cSlider.value = levelC3D.toFixed(2);

    const objetivo3DLatex =
      presetId3D === 'personalizado_3d'
        ? `f(x, y, z) = ${expresionALatex(customCfg3D.exprF)}`
        : problemaActual3D.latexObjetivo;

    (panel.querySelector('#lag3DEnunciadoBox') as HTMLElement).innerHTML = `
      <div>${renderLatex(objetivo3DLatex)}</div>
      <div style="color:#93c5fd;">${renderLatex(problemaActual3D.latexRestriccion)}</div>
      <div style="color:#fde047;font-size:11px;">${renderLatex(problemaActual3D.latexCondicion)}</div>
    `;
    (panel.querySelector('#lag3DNotaBox') as HTMLElement).textContent =
      problemaActual3D.notaPedagogica;

    renderizarGradientesSimbolicos3D();
    renderizarCandidatos3D();
    actualizarVisual3D();
  };

  // ================= INICIALIZACIÓN DE MATHFIELDS =================
  const aplicarPersonalizado2D = () => {
    const errBox = panel.querySelector('#lagCustomError') as HTMLElement;
    customCfg2D.exprF = leerExpresionMathField(mfF2D).ascii;
    customCfg2D.tipoRegion = (panel.querySelector('#lagCustomRegionType') as HTMLSelectElement)
      .value as TipoRegionCustom;
    customCfg2D.radio = parseFloat((panel.querySelector('#lagParamR') as HTMLInputElement).value);
    customCfg2D.semiA = parseFloat((panel.querySelector('#lagParamA') as HTMLInputElement).value);
    customCfg2D.semiB = parseFloat((panel.querySelector('#lagParamB') as HTMLInputElement).value);
    customCfg2D.xMin = parseFloat((panel.querySelector('#lagParamX0') as HTMLInputElement).value);
    customCfg2D.xMax = parseFloat((panel.querySelector('#lagParamX1') as HTMLInputElement).value);
    customCfg2D.yMin = parseFloat((panel.querySelector('#lagParamY0') as HTMLInputElement).value);
    customCfg2D.yMax = parseFloat((panel.querySelector('#lagParamY1') as HTMLInputElement).value);
    customCfg2D.exprG = leerExpresionMathField(mfG2D).ascii;
    customCfg2D.exprG2 = leerExpresionMathField(mfG2_2D).ascii;

    const construido = construirProblemaPersonalizado(customCfg2D);
    if (!construido.ok || !construido.problema) {
      errBox.textContent = construido.error ?? 'Error al compilar el problema.';
      errBox.style.display = 'block';
      return;
    }
    errBox.style.display = 'none';
    ejecutarProblema2D(construido.problema);
  };

  const aplicarPersonalizado3D = () => {
    const errBox = panel.querySelector('#lag3DCustomError') as HTMLElement;
    customCfg3D.exprF = leerExpresionMathField(mfF3D).ascii;
    customCfg3D.tipoRegion = (panel.querySelector('#lag3DCustomRegionType') as HTMLSelectElement)
      .value as TipoRegionCustom3D;
    customCfg3D.radio = parseFloat((panel.querySelector('#lag3DParamR') as HTMLInputElement).value);
    customCfg3D.semiA = parseFloat((panel.querySelector('#lag3DParamA') as HTMLInputElement).value);
    customCfg3D.semiB = parseFloat((panel.querySelector('#lag3DParamB') as HTMLInputElement).value);
    customCfg3D.semiC = parseFloat((panel.querySelector('#lag3DParamC') as HTMLInputElement).value);
    customCfg3D.xMin = parseFloat((panel.querySelector('#lag3DParamX0') as HTMLInputElement).value);
    customCfg3D.xMax = parseFloat((panel.querySelector('#lag3DParamX1') as HTMLInputElement).value);
    customCfg3D.yMin = parseFloat((panel.querySelector('#lag3DParamY0') as HTMLInputElement).value);
    customCfg3D.yMax = parseFloat((panel.querySelector('#lag3DParamY1') as HTMLInputElement).value);
    customCfg3D.zMin = parseFloat((panel.querySelector('#lag3DParamZ0') as HTMLInputElement).value);
    customCfg3D.zMax = parseFloat((panel.querySelector('#lag3DParamZ1') as HTMLInputElement).value);
    customCfg3D.exprG1 = leerExpresionMathField(mfG1_3D).ascii;
    customCfg3D.exprG2 = leerExpresionMathField(mfG2_3D).ascii;

    const construido = construirProblemaPersonalizado3D(customCfg3D);
    if (!construido.ok || !construido.problema) {
      errBox.textContent = construido.error ?? 'Error al compilar el problema 3D.';
      errBox.style.display = 'block';
      return;
    }
    errBox.style.display = 'none';
    ejecutarProblema3D(construido.problema);
  };

  const mfF2D = configurarMathField(
    panel.querySelector('#lagInputF'),
    customCfg2D.exprF,
    aplicarPersonalizado2D
  );
  const mfG2D = configurarMathField(
    panel.querySelector('#lagInputG'),
    customCfg2D.exprG,
    aplicarPersonalizado2D
  );
  const mfG2_2D = configurarMathField(
    panel.querySelector('#lagInputG2'),
    customCfg2D.exprG2,
    aplicarPersonalizado2D
  );

  const mfF3D = configurarMathField(
    panel.querySelector('#lag3DInputF'),
    customCfg3D.exprF,
    aplicarPersonalizado3D
  );
  const mfG1_3D = configurarMathField(
    panel.querySelector('#lag3DInputG1'),
    customCfg3D.exprG1,
    aplicarPersonalizado3D
  );
  const mfG2_3D = configurarMathField(
    panel.querySelector('#lag3DInputG2'),
    customCfg3D.exprG2,
    aplicarPersonalizado3D
  );

  // ================= CONMUTACIÓN 2D <-> 3D =================
  const cambiarDimension = (nuevaDim: '2d' | '3d') => {
    dimension = nuevaDim;
    const btn2D = panel.querySelector('#lagDim2DBtn') as HTMLButtonElement;
    const btn3D = panel.querySelector('#lagDim3DBtn') as HTMLButtonElement;
    const pane2D = panel.querySelector('#lagPane2D') as HTMLElement;
    const pane3D = panel.querySelector('#lagPane3D') as HTMLElement;

    if (dimension === '2d') {
      btn2D.style.background = '#0284c7';
      btn2D.style.color = '#ffffff';
      btn3D.style.background = 'transparent';
      btn3D.style.color = '#94a3b8';
      pane2D.style.display = 'flex';
      pane3D.style.display = 'none';
      rig2D.root.visible = true;
      rig3D.root.visible = false;

      hudLegend.innerHTML = `
        <strong>Extremos 2D:</strong>
        <span style="color:#facc15;">Curva amarilla:</span> frontera γ(t) ·
        <span style="color:#fbbf24;">Dorado:</span> Máx. abs ·
        <span style="color:#34d399;">Verde:</span> Mín. abs ·
        <span style="color:#ef4444;">∇f</span> / <span style="color:#38bdf8;">∇g</span> colineales
      `;
      actualizarVisibilidadSubpanelesCustom2D();
      if (presetId2D === 'personalizado') aplicarPersonalizado2D();
      else ejecutarProblema2D(PROBLEMAS_LAGRANGE[presetId2D]);
    } else {
      btn3D.style.background = '#0284c7';
      btn3D.style.color = '#ffffff';
      btn2D.style.background = 'transparent';
      btn2D.style.color = '#94a3b8';
      pane2D.style.display = 'none';
      pane3D.style.display = 'flex';
      rig2D.root.visible = false;
      rig3D.root.visible = true;

      hudLegend.innerHTML = `
        <strong>Lagrange 3D (ℝ³):</strong>
        <span style="color:#3b82f6;">Superficie azul:</span> frontera g₁=0 ·
        <span style="color:#4ade80;">Curva verde:</span> g₁=0 ∩ g₂=0 ·
        <span style="color:#38bdf8;">Superficie cian:</span> nivel f(x,y,z)=c
      `;
      actualizarVisibilidadSubpanelesCustom3D();
      if (presetId3D === 'personalizado_3d') aplicarPersonalizado3D();
      else ejecutarProblema3D(PROBLEMAS_LAGRANGE_3D[presetId3D]);
    }
  };

  // Listeners globales y 2D
  (panel.querySelector('#lagDim2DBtn') as HTMLButtonElement).addEventListener('click', () =>
    cambiarDimension('2d')
  );
  (panel.querySelector('#lagDim3DBtn') as HTMLButtonElement).addEventListener('click', () =>
    cambiarDimension('3d')
  );

  const presetSelect = panel.querySelector('#lagPresetSelect') as HTMLSelectElement;
  presetSelect.addEventListener('change', () => {
    presetId2D = presetSelect.value as LagrangePresetId;
    actualizarVisibilidadSubpanelesCustom2D();
    if (presetId2D === 'personalizado') aplicarPersonalizado2D();
    else ejecutarProblema2D(PROBLEMAS_LAGRANGE[presetId2D]);
  });

  const customRegionType = panel.querySelector('#lagCustomRegionType') as HTMLSelectElement;
  customRegionType.addEventListener('change', () => {
    customCfg2D.tipoRegion = customRegionType.value as TipoRegionCustom;
    actualizarVisibilidadSubpanelesCustom2D();
  });

  (panel.querySelector('#lagApplyCustomBtn') as HTMLButtonElement).addEventListener(
    'click',
    aplicarPersonalizado2D
  );

  const tSlider = panel.querySelector('#lagTSlider') as HTMLInputElement;
  tSlider.addEventListener('input', () => {
    tParam2D = parseFloat(tSlider.value);
    actualizarSondaFrontera2D();
  });

  const showGradsChk = panel.querySelector('#lagShowGrads') as HTMLInputElement;
  showGradsChk.addEventListener('change', () => {
    mostrarGradientes2D = showGradsChk.checked;
    actualizarSondaFrontera2D();
  });

  (panel.querySelector('#lagJumpOptBtn') as HTMLButtonElement).addEventListener('click', () => {
    const cand =
      resultado2D.candidatos.find(
        (c) => c.tParam !== undefined && (c.rol === 'MAX_ABS' || c.rol === 'MIN_ABS')
      ) ?? resultado2D.candidatos.find((c) => c.tParam !== undefined);
    if (cand && cand.tParam !== undefined) {
      tParam2D = cand.tParam;
      tSlider.value = tParam2D.toFixed(3);
      actualizarSondaFrontera2D();
    }
  });

  // Listeners 3D
  const presetSelect3D = panel.querySelector('#lag3DPresetSelect') as HTMLSelectElement;
  presetSelect3D.addEventListener('change', () => {
    presetId3D = presetSelect3D.value as Lagrange3DPresetId;
    actualizarVisibilidadSubpanelesCustom3D();
    if (presetId3D === 'personalizado_3d') aplicarPersonalizado3D();
    else ejecutarProblema3D(PROBLEMAS_LAGRANGE_3D[presetId3D]);
  });

  const customRegionType3D = panel.querySelector('#lag3DCustomRegionType') as HTMLSelectElement;
  customRegionType3D.addEventListener('change', () => {
    customCfg3D.tipoRegion = customRegionType3D.value as TipoRegionCustom3D;
    actualizarVisibilidadSubpanelesCustom3D();
  });

  (panel.querySelector('#lag3DApplyCustomBtn') as HTMLButtonElement).addEventListener(
    'click',
    aplicarPersonalizado3D
  );

  const cSlider3D = panel.querySelector('#lag3DCSlider') as HTMLInputElement;
  cSlider3D.addEventListener('input', () => {
    levelC3D = parseFloat(cSlider3D.value);
    actualizarVisual3D();
  });

  const showGrads3DChk = panel.querySelector('#lag3DShowGrads') as HTMLInputElement;
  showGrads3DChk.addEventListener('change', () => {
    mostrarGradientes3D = showGrads3DChk.checked;
    actualizarVisual3D();
  });

  cambiarDimension('2d');

  return () => {
    lab.grupoEscena.remove(rig2D.root, rig3D.root);
    rig2D.dispose();
    rig3D.dispose();
    panel.innerHTML = '';
  };
}