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
  const getSafeSize = () => ({
    width: Math.max(1, Math.floor(viewport.clientWidth)),
    height: Math.max(1, Math.floor(viewport.clientHeight)),
  });

  const initial = getSafeSize();

  const renderer = new THREE.WebGPURenderer({ antialias: true });

  // Blinda setSize a nivel de instancia: ninguna llamada externa puede pasar width=0 o height=0
  const rawSetSize = renderer.setSize.bind(renderer);
  renderer.setSize = (width: number, height: number, updateStyle?: boolean) => {
    if (width <= 0 || height <= 0) return;
    rawSetSize(Math.floor(width), Math.floor(height), updateStyle);
  };

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initial.width, initial.height, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  viewport.appendChild(renderer.domElement);

  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f1014);

  const camera = new THREE.PerspectiveCamera(
    55,
    initial.width / initial.height,
    0.01,
    100
    // 0.1,
    // 150
  );
  camera.position.set(7.5, 6.4, 8.8);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 0.35;
  controls.maxDistance = 25;
  controls.enableDamping = true;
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

  let lastWidth = initial.width;
  let lastHeight = initial.height;

  const syncViewportSize = () => {
    const w = Math.floor(viewport.clientWidth);
    const h = Math.floor(viewport.clientHeight);
    if (w <= 0 || h <= 0) return;

    if (w !== lastWidth || h !== lastHeight) {
      lastWidth = w;
      lastHeight = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
  };

  const resizeObserver = new ResizeObserver(() => {
    syncViewportSize();
  });
  resizeObserver.observe(viewport);
  window.addEventListener('resize', syncViewportSize);

  renderer.setAnimationLoop(() => {
    const w = Math.floor(viewport.clientWidth);
    const h = Math.floor(viewport.clientHeight);
    if (w <= 0 || h <= 0) return;

    if (w !== lastWidth || h !== lastHeight) {
      syncViewportSize();
    }

    controls.update();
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