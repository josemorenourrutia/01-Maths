import * as THREE from 'three/webgpu';
import { crearEscenaLab } from './core/webgpuScene';
import { latexANerdamer, renderLatex, nerdamer } from './core/symbolic';
import { extraerIsosuperficie, gradNum } from './core/marchingTetrahedra';

async function init() {
  const viewport = document.getElementById('viewport')!;
  const lab = await crearEscenaLab(viewport);

  document.getElementById('backendStatus')!.textContent =
    `Motor activo: ${lab.isWebGPU ? 'WebGPU' : 'WebGL2'}`;

  await customElements.whenDefined('math-field');
  const mf = document.getElementById('mfTest') as HTMLElement & { getValue: (f: string) => string };

  const actualizar = () => {
    const exprStr = latexANerdamer(mf.getValue('latex'));
    renderLatex(`F(x,y,z) = ${nerdamer(exprStr).toTeX()} = 0`, document.getElementById('katexOut'));

    lab.limpiarEscena(2.5);
    const fnF = nerdamer(exprStr).buildFunction(['x', 'y', 'z']);
    const geo = extraerIsosuperficie(fnF, gradNum(fnF), 2.5, 45);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide
      })
    );
    lab.grupoEscena.add(mesh);
  };

  mf.addEventListener('input', actualizar);
  actualizar();
}

init();