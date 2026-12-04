import * as THREE from 'three/webgpu';
import { latexANerdamer, renderLatex, exprToTeX, nerdamer } from '../core/symbolic';
import { resolverSistemaLineal } from '../core/linalg';
import { extraerIsosuperficie, mathToThree } from '../core/marchingTetrahedra';
import type { LabSceneContext } from '../core/webgpuScene';
import type { MathPoint3D, ScalarField3D, VectorField3D } from '../core/types';

export interface SingularPoint {
  x: number;
  y: number;
  z: number;
}

export interface ImplicitSurfaceConfig {
  latexExpr: string;
  domainMax: number;
  resolution?: number;
  showNormals?: boolean;
  wireframe?: boolean;
}

export interface ImplicitSurfaceUI {
  formulaTeX: HTMLElement | null;
  gradientTeX: HTMLElement | null;
  singularitiesList: HTMLElement | null;
}

/**
 * Busca puntos singulares donde F(x,y,z) = 0 y ∇F(x,y,z) = (0,0,0)
 * resolviendo el sistema sobredeterminado 4x3 mediante Gauss-Newton desde una malla de semillas.
 */
function buscarPuntosSingulares(
  fnF: ScalarField3D,
  fnFx: ScalarField3D,
  fnFy: ScalarField3D,
  fnFz: ScalarField3D,
  fnFxx: ScalarField3D,
  fnFxy: ScalarField3D,
  fnFxz: ScalarField3D,
  fnFyy: ScalarField3D,
  fnFyz: ScalarField3D,
  fnFzz: ScalarField3D,
  domainMax: number
): SingularPoint[] {
  const encontrados: SingularPoint[] = [];
  const pasos = [-0.6, 0, 0.6];

  for (const sx of pasos) {
    for (const sy of pasos) {
      for (const sz of pasos) {
        let x = sx * domainMax;
        let y = sy * domainMax;
        let z = sz * domainMax;

        for (let iter = 0; iter < 25; iter++) {
          const r0 = fnF(x, y, z);
          const r1 = fnFx(x, y, z);
          const r2 = fnFy(x, y, z);
          const r3 = fnFz(x, y, z);

          if (Math.hypot(r0, r1, r2, r3) < 1e-8) break;

          // Jacobiana J (4x3) de [F, Fx, Fy, Fz]
          const J = [
            [r1, r2, r3],
            [fnFxx(x, y, z), fnFxy(x, y, z), fnFxz(x, y, z)],
            [fnFxy(x, y, z), fnFyy(x, y, z), fnFyz(x, y, z)],
            [fnFxz(x, y, z), fnFyz(x, y, z), fnFzz(x, y, z)]
          ];
          const r = [r0, r1, r2, r3];

          // Ecuaciones normales: (J^T J) delta = -J^T r
          const JTJ = [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0]
          ];
          const JTr = [0, 0, 0];

          for (let i = 0; i < 3; i++) {
            for (let k = 0; k < 4; k++) {
              JTr[i] += J[k][i] * r[k];
              for (let j = 0; j < 3; j++) {
                JTJ[i][j] += J[k][i] * J[k][j];
              }
            }
          }

          // Regularización Levenberg-Marquardt ligera para singularidades degeneradas
          JTJ[0][0] += 1e-9;
          JTJ[1][1] += 1e-9;
          JTJ[2][2] += 1e-9;

          const delta = resolverSistemaLineal(JTJ, [-JTr[0], -JTr[1], -JTr[2]]);
          if (!delta) break;

          x += delta[0];
          y += delta[1];
          z += delta[2];

          if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > domainMax * 1.5) break;
        }

        const errFinal = Math.hypot(fnF(x, y, z), fnFx(x, y, z), fnFy(x, y, z), fnFz(x, y, z));
        if (errFinal < 1e-5 && Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= domainMax) {
          const cx = Math.abs(x) < 1e-6 ? 0 : x;
          const cy = Math.abs(y) < 1e-6 ? 0 : y;
          const cz = Math.abs(z) < 1e-6 ? 0 : z;

          const duplicado = encontrados.some(
            (p) => Math.hypot(p.x - cx, p.y - cy, p.z - cz) < 1e-3
          );
          if (!duplicado) {
            encontrados.push({ x: cx, y: cy, z: cz });
          }
        }
      }
    }
  }

  return encontrados;
}

/**
 * Ejecuta el análisis completo de F(x,y,z) = 0 y renderiza la superficie,
 * sus puntos singulares y el campo normal unitario en la escena WebGPU.
 */
export function renderImplicitSurface(
  lab: LabSceneContext,
  config: ImplicitSurfaceConfig,
  ui?: ImplicitSurfaceUI
): { singularPoints: SingularPoint[] } {
  const {
    latexExpr,
    domainMax,
    resolution = 45,
    showNormals = false,
    wireframe = false
  } = config;

  // 1. Conversión simbólica y derivadas parciales de 1º y 2º orden
  const exprStr = latexANerdamer(latexExpr);
  const exprF = nerdamer(exprStr);
  const exprFx = nerdamer.diff(exprF, 'x');
  const exprFy = nerdamer.diff(exprF, 'y');
  const exprFz = nerdamer.diff(exprF, 'z');

  const fnF = exprF.buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFx = exprFx.buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFy = exprFy.buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFz = exprFz.buildFunction(['x', 'y', 'z']) as ScalarField3D;

  const fnFxx = nerdamer.diff(exprFx, 'x').buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFxy = nerdamer.diff(exprFx, 'y').buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFxz = nerdamer.diff(exprFx, 'z').buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFyy = nerdamer.diff(exprFy, 'y').buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFyz = nerdamer.diff(exprFy, 'z').buildFunction(['x', 'y', 'z']) as ScalarField3D;
  const fnFzz = nerdamer.diff(exprFz, 'z').buildFunction(['x', 'y', 'z']) as ScalarField3D;

  const gradFn: VectorField3D = (x, y, z) => [fnFx(x, y, z), fnFy(x, y, z), fnFz(x, y, z)];

  // 2. Renderizado simbólico en KaTeX
  if (ui?.formulaTeX) {
    renderLatex(`F(x,y,z) = ${exprToTeX(exprF)} = 0`, ui.formulaTeX);
  }
  if (ui?.gradientTeX) {
    renderLatex(
      `\\nabla F = \\left(${exprToTeX(exprFx)},\\; ${exprToTeX(exprFy)},\\; ${exprToTeX(exprFz)}\\right)`,
      ui.gradientTeX
    );
  }

  // 3. Limpiar escena y extraer isosuperficie con relajación de Newton
  lab.limpiarEscena(domainMax);

  const geoSuperficie = extraerIsosuperficie(fnF, gradFn, domainMax, resolution);
  const matSuperficie = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.28,
    metalness: 0.05,
    transparent: true,
    opacity: wireframe ? 0.25 : 0.78,
    side: THREE.DoubleSide
  });

  const meshSuperficie = new THREE.Mesh(geoSuperficie, matSuperficie);
  lab.grupoEscena.add(meshSuperficie);

  if (wireframe) {
    const wireGeo = new THREE.WireframeGeometry(geoSuperficie);
    const wireMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.35 });
    lab.grupoEscena.add(new THREE.LineSegments(wireGeo, wireMat));
  }

  // 4. Campo de vectores normales unitarios muestreados sobre los vértices de la malla
  if (showNormals) {
    const posAttr = geoSuperficie.getAttribute('position');
    const normAttr = geoSuperficie.getAttribute('normal');
    const arrowLen = domainMax * 0.14;
    const stepMuestra = Math.max(1, Math.floor(posAttr.count / 180));

    for (let i = 0; i < posAttr.count; i += stepMuestra) {
      const origin = new THREE.Vector3(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
      const dir = new THREE.Vector3(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i)).normalize();
      if (dir.lengthSq() > 0.5) {
        const arrow = new THREE.ArrowHelper(dir, origin, arrowLen, 0xfbbf24, arrowLen * 0.28, arrowLen * 0.16);
        lab.grupoEscena.add(arrow);
      }
    }
  }

  // 5. Detección y marcado de puntos singulares (∇F = 0 sobre F = 0)
  const singularPoints = buscarPuntosSingulares(
    fnF, fnFx, fnFy, fnFz,
    fnFxx, fnFxy, fnFxz, fnFyy, fnFyz, fnFzz,
    domainMax
  );

  const sphereGeo = new THREE.SphereGeometry(domainMax * 0.032, 24, 24);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 0.6
  });

  for (const pt of singularPoints) {
    const marker = new THREE.Mesh(sphereGeo, sphereMat);
    marker.position.copy(mathToThree([pt.x, pt.y, pt.z] as MathPoint3D));
    lab.grupoEscena.add(marker);
  }

  if (ui?.singularitiesList) {
    if (singularPoints.length === 0) {
      ui.singularitiesList.innerHTML =
        '<span style="color:#4ade80;">Superficie regular (∇F ≠ 0 en todo punto del dominio).</span>';
    } else {
      ui.singularitiesList.innerHTML = singularPoints
        .map(
          (p, idx) =>
            `<div><strong>S<sub>${idx + 1}</sub>:</strong> (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})</div>`
        )
        .join('');
    }
  }

  return { singularPoints };
}