import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface LabSceneContext {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  grupoEscena: THREE.Group;
  isWebGPU: boolean;
  limpiarEscena: (domainMax: number) => void;
}

export async function crearEscenaLab(viewport: HTMLElement): Promise<LabSceneContext> {
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  viewport.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f1014);

  // const camera = new THREE.PerspectiveCamera(
  //   45,
  //   viewport.clientWidth / viewport.clientHeight,
  //   0.1,
  //   100
  // );
  // camera.position.set(5.4, 4.6, 6.4);

  const camera = new THREE.PerspectiveCamera(
    55, // Antes: 45 (subir a 55°-60° da más amplitud sin distorsionar demasiado)
    viewport.clientWidth / viewport.clientHeight,
    0.1,
    150 // Plano lejano ampliado por si alejas mucho la cámara
  );
  camera.position.set(7.5, 6.4, 8.8); // Antes: (5.4, 4.6, 6.4)

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.update();

  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  const dirLight = new THREE.DirectionalLight(0xffffff, 2.2);
  dirLight.position.set(6, 10, 8);
  scene.add(dirLight);

  const grupoEscena = new THREE.Group();
  scene.add(grupoEscena);

  const limpiarEscena = (domainMax: number) => {
    while (grupoEscena.children.length > 0) {
      const obj = grupoEscena.children[0] as THREE.Mesh;
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
      grupoEscena.remove(obj);
    }

    grupoEscena.add(new THREE.AxesHelper(domainMax * 1.15));
    const grid = new THREE.GridHelper(domainMax * 2, 10, 0x334155, 0x1e293b);
    grid.position.y = -domainMax;
    grupoEscena.add(grid);
  };

  window.addEventListener('resize', () => {
    camera.aspect = viewport.clientWidth / viewport.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(viewport.clientWidth, viewport.clientHeight);
  });

  renderer.setAnimationLoop(() => {
    renderer.render(scene, camera);
  });

  return {
    renderer,
    scene,
    camera,
    controls,
    grupoEscena,
    isWebGPU: Boolean((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend),
    limpiarEscena
  };
}