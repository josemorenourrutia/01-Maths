import { crearEscenaLab } from './core/webgpuScene';
import { renderImplicitSurface } from './modules/implicitSurface';

async function init() {
  const lab = await crearEscenaLab(document.getElementById('viewport')!);
  await customElements.whenDefined('math-field');

  const mf = document.getElementById('mfTest') as HTMLElement & { getValue: (f: string) => string };
  // Prueba con un cono singular: x^2 + y^2 - z^2
  mf.setAttribute('value', 'x^2 + y^2 - z^2');

  const actualizar = () => {
    renderImplicitSurface(
      lab,
      {
        latexExpr: mf.getValue('latex'),
        domainMax: 2.5,
        resolution: 45,
        showNormals: true
      },
      {
        formulaTeX: document.getElementById('katexOut'),
        gradientTeX: null,
        singularitiesList: document.getElementById('backendStatus')
      }
    );
  };

  mf.addEventListener('input', actualizar);
  actualizar();
}

init();