import 'katex/dist/katex.min.css';
import 'mathlive';
import { crearEscenaLab } from './core/webgpuScene';
import { mountSurfaceLagrangeModule } from './modules/surfaceLagrange';
import { mountCurveLagrangeModule } from './modules/curveIntersection';
import { mountImplicitFunctionModule } from './modules/implicitFunction';
import { mountQuadricsCanonicalModule } from './modules/quadricsCanonical';
import { mountCanonicalQuadricsExplorer } from './modules/canonicalQuadricsExplorer';
import { mountConicSectionsExplorer } from './modules/conicSectionsExplorer';
import { mountRuledAndRevolutionModule } from './modules/ruledAndRevolutionModule';
import { mountSurfaceIntersectionModule } from './modules/surfaceIntersectionModule';
import { mountImplicitCsgModule } from './modules/implicitCsgModule';
import { mountHybridCsgModule } from './modules/hybridCsgModule';
import { mountDiffGeomModule } from './modules/diffGeomModule';
import { mountLagrangeModule } from './modules/lagrangeModule';

async function init() {
  const viewport = document.getElementById('viewport') as HTMLElement;
  const panel = document.getElementById('modulePanel') as HTMLElement;
  const switcher = document.getElementById('moduleSwitcher') as HTMLSelectElement;
  const hudLegend = document.getElementById('hudLegend') as HTMLElement;
  const backendStatus = document.getElementById('backendStatus') as HTMLElement;

  // Asegura que CSS Grid haya calculado las dimensiones del viewport antes de iniciar WebGPU
  if (viewport.clientWidth === 0 || viewport.clientHeight === 0) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }

  // Asegura que la opción del Módulo 9 exista en el selector HTML
  if (!switcher.querySelector('option[value="mod9"]')) {
    const opt9 = document.createElement('option');
    opt9.value = 'mod9';
    opt9.textContent = '9. CSG Implícito (Unión, Intersección y Diferencia)';
    switcher.appendChild(opt9);
  }

  // Asegura que la opción del Módulo 12 exista en el selector HTML
  if (!switcher.querySelector('option[value="mod12"]')) {
    const opt12 = document.createElement('option');
    opt12.value = 'mod12';
    opt12.textContent = '12. Extremos Absolutos y Multiplicadores de Lagrange';
    switcher.appendChild(opt12);
  }

  const lab = await crearEscenaLab(viewport);
  const backendLabel = lab.isWebGPU ? 'WebGPU' : 'WebGL2';
  backendStatus.innerHTML = `<strong>Render:</strong> ${backendLabel}`;

  let cleanupModuloActual: (() => void) | null = null;

  const cargarModulo = async (id: string) => {
    if (cleanupModuloActual) {
      cleanupModuloActual();
      cleanupModuloActual = null;
    }
    lab.controls.enabled = true;
    panel.innerHTML = '';

    let cleanup: void | (() => void) = undefined;

    if (id === 'mod1') {
      cleanup = await mountSurfaceLagrangeModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod2') {
      cleanup = await mountCurveLagrangeModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod3') {
      cleanup = await mountImplicitFunctionModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod4') {
      cleanup = await mountQuadricsCanonicalModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod5') {
      cleanup = await mountCanonicalQuadricsExplorer(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod6') {
      cleanup = await mountConicSectionsExplorer(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod7') {
      cleanup = await mountRuledAndRevolutionModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod8') {
      cleanup = await mountSurfaceIntersectionModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod9') {
      cleanup = await mountImplicitCsgModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod10') {
      cleanup = await mountHybridCsgModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod11') {
      cleanup = await mountDiffGeomModule(lab, panel, hudLegend, backendStatus);
    } else if (id === 'mod12') {
      cleanup = mountLagrangeModule(lab, panel, hudLegend, backendStatus);
    }

    if (typeof cleanup === 'function') {
      cleanupModuloActual = cleanup;
    }
  };

  switcher.addEventListener('change', () => {
    void cargarModulo(switcher.value);
  });

  await cargarModulo('mod1');
}

void init();