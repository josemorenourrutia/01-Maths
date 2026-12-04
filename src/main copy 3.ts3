import { crearEscenaLab } from './core/webgpuScene';
import { renderCurveLagrange } from './modules/curveIntersection';

async function init() {
  const lab = await crearEscenaLab(document.getElementById('viewport')!);

  renderCurveLagrange(
    lab,
    {
      latexF: 'x + y + 2z',
      latexG1: 'x^2 + y^2 + z^2 - 4',
      latexG2: '(x - 1)^2 + y^2 - 1',
      domainMax: 2.6,
      resolution: 36,
      showG1: true,
      showG2: true,
      showFLevel: true
    },
    {
      lagrangeTeX: document.getElementById('katexOut'),
      statusBox: document.getElementById('backendStatus')
    }
  );
}

init();