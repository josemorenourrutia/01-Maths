import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, toThree } from '../implicitCsg/types';
import {
  gradiente3D,
  toThree3D,
  type DefinicionProblemaLagrange3D,
  type PuntoCritico3D,
  type ResultadoOptimizacion3D
} from './lagrangeMath3D';

/**
 * Extractor de isosuperficie F(x, y, z) = isoLevel mediante Marching Tetrahedra
 * con orientación consistente hacia +∇F, normales suaves analíticas por gradiente
 * y recorte opcional (clipFn <= 0) para fronteras de regiones con desigualdades.
 */
function construirIsosuperficie3D(
  fn: (x: number, y: number, z: number) => number,
  isoLevel: number,
  L: number,
  res = 52,
  clipFn?: (x: number, y: number, z: number) => number
): THREE.BufferGeometry {
  const stride = res + 1;
  const stride2 = stride * stride;
  const field = new Float32Array(stride * stride * stride);

  for (let iz = 0; iz <= res; iz++) {
    const z = -L + (2 * L * iz) / res;
    for (let iy = 0; iy <= res; iy++) {
      const y = -L + (2 * L * iy) / res;
      for (let ix = 0; ix <= res; ix++) {
        const x = -L + (2 * L * ix) / res;
        field[iz * stride2 + iy * stride + ix] = fn(x, y, z) - isoLevel;
      }
    }
  }

  const TETS: [number, number, number, number][] = [
    [0, 5, 1, 6],
    [0, 1, 2, 6],
    [0, 2, 3, 6],
    [0, 3, 7, 6],
    [0, 7, 4, 6],
    [0, 4, 5, 6]
  ];

  const CORNER_OFFSETS: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1]
  ];

  const step = (2 * L) / res;
  const positions: number[] = [];
  const normals: number[] = [];

  type V4 = [number, number, number, number];
  type Vec3 = [number, number, number];

  const interpMath = (a: V4, b: V4): Vec3 => {
    const denom = a[3] - b[3];
    const t = Math.abs(denom) > 1e-12 ? a[3] / denom : 0.5;
    return [
      a[0] + t * (b[0] - a[0]),
      a[1] + t * (b[1] - a[1]),
      a[2] + t * (b[2] - a[2])
    ];
  };

  // Normal suave en espacio Three.js obtenida directamente de ∇F(x, y, z)
  const normalSuaveThree = (m: Vec3): Vec3 => {
    const [gx, gy, gz] = gradiente3D(fn, m[0], m[1], m[2]);
    // Mapeo coordenadas matemáticas (x, y, z) -> Three.js (x, z, -y)
    const nx = gx;
    const ny = gz;
    const nz = -gy;
    const len = Math.hypot(nx, ny, nz);
    return len > 1e-8 ? [nx / len, ny / len, nz / len] : [0, 1, 0];
  };

  const emitTri = (m0: Vec3, m1: Vec3, m2: Vec3) => {
    const cx = (m0[0] + m1[0] + m2[0]) / 3;
    const cy = (m0[1] + m1[1] + m2[1]) / 3;
    const cz = (m0[2] + m1[2] + m2[2]) / 3;

    // Si hay función de recorte (p. ej. otra desigualdad g_j <= 0), descartar triángulos fuera
    if (clipFn && clipFn(cx, cy, cz) > 1e-3) {
      return;
    }

    const [gx, gy, gz] = gradiente3D(fn, cx, cy, cz);

    const e1x = m1[0] - m0[0];
    const e1y = m1[1] - m0[1];
    const e1z = m1[2] - m0[2];
    const e2x = m2[0] - m0[0];
    const e2y = m2[1] - m0[1];
    const e2z = m2[2] - m0[2];

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    const flip = nx * gx + ny * gy + nz * gz < 0;
    const vA = m0;
    const vB = flip ? m2 : m1;
    const vC = flip ? m1 : m2;

    const pA = toThree(vA);
    const pB = toThree(vB);
    const pC = toThree(vC);

    const nA = normalSuaveThree(vA);
    const nB = normalSuaveThree(vB);
    const nC = normalSuaveThree(vC);

    positions.push(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2], pC[0], pC[1], pC[2]);
    normals.push(nA[0], nA[1], nA[2], nB[0], nB[1], nB[2], nC[0], nC[1], nC[2]);
  };

  const corners: V4[] = Array.from({ length: 8 }, () => [0, 0, 0, 0]);

  for (let iz = 0; iz < res; iz++) {
    const z0 = -L + iz * step;
    for (let iy = 0; iy < res; iy++) {
      const y0 = -L + iy * step;
      for (let ix = 0; ix < res; ix++) {
        const x0 = -L + ix * step;

        let hasNeg = false;
        let hasPos = false;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNER_OFFSETS[c];
          const v = field[(iz + dz) * stride2 + (iy + dy) * stride + (ix + dx)];
          if (v <= 0) hasNeg = true;
          else hasPos = true;
          corners[c][0] = x0 + dx * step;
          corners[c][1] = y0 + dy * step;
          corners[c][2] = z0 + dz * step;
          corners[c][3] = v;
        }
        if (!hasNeg || !hasPos) continue;

        for (const tet of TETS) {
          const neg: V4[] = [];
          const pos: V4[] = [];
          for (const idx of tet) {
            const v = corners[idx];
            if (v[3] <= 0) neg.push(v);
            else pos.push(v);
          }

          if (neg.length === 0 || pos.length === 0) continue;

          if (neg.length === 1) {
            emitTri(interpMath(neg[0], pos[0]), interpMath(neg[0], pos[1]), interpMath(neg[0], pos[2]));
          } else if (pos.length === 1) {
            emitTri(interpMath(pos[0], neg[0]), interpMath(pos[0], neg[2]), interpMath(pos[0], neg[1]));
          } else {
            const p00 = interpMath(neg[0], pos[0]);
            const p01 = interpMath(neg[0], pos[1]);
            const p10 = interpMath(neg[1], pos[0]);
            const p11 = interpMath(neg[1], pos[1]);
            emitTri(p00, p01, p11);
            emitTri(p00, p11, p10);
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  if (positions.length > 0) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.computeBoundingSphere();
  }
  return geo;
}

/**
 * Extrae la curva de intersección 1D entre g1(x,y,z) = 0 y g2(x,y,z) = 0
 * mediante intersección de planos lineales dentro de cada tetraedro.
 */
function construirCurvaInterseccion3D(
  g1: (x: number, y: number, z: number) => number,
  g2: (x: number, y: number, z: number) => number,
  L: number,
  res = 60
): THREE.BufferGeometry {
  const stride = res + 1;
  const stride2 = stride * stride;
  const total = stride * stride * stride;
  const f1 = new Float32Array(total);
  const f2 = new Float32Array(total);

  for (let iz = 0; iz <= res; iz++) {
    const z = -L + (2 * L * iz) / res;
    for (let iy = 0; iy <= res; iy++) {
      const y = -L + (2 * L * iy) / res;
      for (let ix = 0; ix <= res; ix++) {
        const x = -L + (2 * L * ix) / res;
        const idx = iz * stride2 + iy * stride + ix;
        f1[idx] = g1(x, y, z);
        f2[idx] = g2(x, y, z);
      }
    }
  }

  const TETS: [number, number, number, number][] = [
    [0, 5, 1, 6],
    [0, 1, 2, 6],
    [0, 2, 3, 6],
    [0, 3, 7, 6],
    [0, 7, 4, 6],
    [0, 4, 5, 6]
  ];

  const CORNER_OFFSETS: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1]
  ];

  const step = (2 * L) / res;
  const linePositions: number[] = [];

  type Vec3 = [number, number, number];
  const cPos: Vec3[] = Array.from({ length: 8 }, () => [0, 0, 0]);
  const cV1 = new Float64Array(8);
  const cV2 = new Float64Array(8);

  for (let iz = 0; iz < res; iz++) {
    const z0 = -L + iz * step;
    for (let iy = 0; iy < res; iy++) {
      const y0 = -L + iy * step;
      for (let ix = 0; ix < res; ix++) {
        const x0 = -L + ix * step;

        let neg1 = false, pos1 = false, neg2 = false, pos2 = false;
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNER_OFFSETS[c];
          const idx = (iz + dz) * stride2 + (iy + dy) * stride + (ix + dx);
          const v1 = f1[idx];
          const v2 = f2[idx];
          if (v1 <= 0) neg1 = true; else pos1 = true;
          if (v2 <= 0) neg2 = true; else pos2 = true;
          cPos[c][0] = x0 + dx * step;
          cPos[c][1] = y0 + dy * step;
          cPos[c][2] = z0 + dz * step;
          cV1[c] = v1;
          cV2[c] = v2;
        }
        if (!neg1 || !pos1 || !neg2 || !pos2) continue;

        for (const tet of TETS) {
          const poly: { p: Vec3; v2: number }[] = [];
          for (let i = 0; i < 4; i++) {
            const ia = tet[i];
            if (Math.abs(cV1[ia]) <= 1e-12) {
              poly.push({ p: [...cPos[ia]], v2: cV2[ia] });
            }
            for (let j = i + 1; j < 4; j++) {
              const ib = tet[j];
              const va = cV1[ia];
              const vb = cV1[ib];
              if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) {
                const t = va / (va - vb);
                poly.push({
                  p: [
                    cPos[ia][0] + t * (cPos[ib][0] - cPos[ia][0]),
                    cPos[ia][1] + t * (cPos[ib][1] - cPos[ia][1]),
                    cPos[ia][2] + t * (cPos[ib][2] - cPos[ia][2])
                  ],
                  v2: cV2[ia] + t * (cV2[ib] - cV2[ia])
                });
              }
            }
          }

          if (poly.length < 3) continue;

          const hits: Vec3[] = [];
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            if (Math.abs(a.v2) <= 1e-12) {
              hits.push(a.p);
            }
            for (let j = i + 1; j < poly.length; j++) {
              const b = poly[j];
              if ((a.v2 < 0 && b.v2 > 0) || (a.v2 > 0 && b.v2 < 0)) {
                const t = a.v2 / (a.v2 - b.v2);
                hits.push([
                  a.p[0] + t * (b.p[0] - a.p[0]),
                  a.p[1] + t * (b.p[1] - a.p[1]),
                  a.p[2] + t * (b.p[2] - a.p[2])
                ]);
              }
            }
          }

          if (hits.length >= 2) {
            const pA = toThree(hits[0]);
            const pB = toThree(hits[1]);
            if (Math.hypot(pA[0] - pB[0], pA[1] - pB[1], pA[2] - pB[2]) > 1e-7) {
              linePositions.push(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2]);
            }
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  if (linePositions.length > 0) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    geo.computeBoundingSphere();
  }
  return geo;
}

export class Lagrange3DVisualRig {
  public readonly root = new THREE.Group();

  private readonly g1Mesh: THREE.Mesh;
  private readonly g2Mesh: THREE.Mesh;
  private readonly levelSetMesh: THREE.Mesh;
  private readonly intersectionCurveLines: THREE.LineSegments;
  private readonly markersGroup = new THREE.Group();
  private readonly probeGroup = new THREE.Group();

  private readonly focusSphere: THREE.Mesh;
  private readonly gradFArrow: THREE.ArrowHelper;
  private readonly gradG1Arrow: THREE.ArrowHelper;
  private readonly gradG2Arrow: THREE.ArrowHelper;

  constructor() {
    this.root.add(this.markersGroup);
    this.root.add(this.probeGroup);

    // Superficie de restricción principal g1(x, y, z) = 0
    this.g1Mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        roughness: 0.35,
        metalness: 0.1,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.root.add(this.g1Mesh);

    // Segunda restricción g2(x, y, z) = 0 (si aplica)
    this.g2Mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.35,
        metalness: 0.1,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.g2Mesh.visible = false;
    this.root.add(this.g2Mesh);

    // Superficie de nivel activa f(x, y, z) = c
    this.levelSetMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.25,
        metalness: 0.15,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.levelSetMesh.visible = false;
    this.root.add(this.levelSetMesh);

    // Curva de intersección 1D: g1(x,y,z) = 0 ∩ g2(x,y,z) = 0
    this.intersectionCurveLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.95
      })
    );
    this.intersectionCurveLines.visible = false;
    this.root.add(this.intersectionCurveLines);

    this.g1Mesh.renderOrder = 1;
    this.g2Mesh.renderOrder = 2;
    this.levelSetMesh.renderOrder = 3;
    this.intersectionCurveLines.renderOrder = 4;

    // Esfera de foco en el punto activo
    this.focusSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this.probeGroup.add(this.focusSphere);

    // Flechas 3D: ∇f (rojo), ∇g1 (cian), ∇g2 (amarillo)
    this.gradFArrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(),
      0.6,
      0xef4444,
      0.16,
      0.08
    );
    this.gradG1Arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(),
      0.6,
      0x38bdf8,
      0.16,
      0.08
    );
    this.gradG2Arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(),
      0.6,
      0xfacc15,
      0.16,
      0.08
    );
    this.probeGroup.add(this.gradFArrow, this.gradG1Arrow, this.gradG2Arrow);
  }

  public buildProblemScene(resultado: ResultadoOptimizacion3D): void {
    const { problema, candidatos } = resultado;
    const L = DOMAIN_MAX;
    const esDosDesigualdades = problema.tipo === 'desigualdad_2g' && Boolean(problema.g2);

    // 1. Isosuperficie g1(x, y, z) = 0 (recortada por g2 <= 0 en modo 2 desigualdades)
    this.g1Mesh.geometry.dispose();
    const g1Geo = construirIsosuperficie3D(
      problema.g1,
      0,
      L,
      56,
      esDosDesigualdades ? problema.g2 : undefined
    );
    this.g1Mesh.geometry = g1Geo;
    this.g1Mesh.visible = Boolean(g1Geo.attributes.position?.count);

    // 2. Segunda restricción g2(x, y, z) = 0 y curva de intersección g1 ∩ g2
    this.g2Mesh.geometry.dispose();
    this.intersectionCurveLines.geometry.dispose();
    if (problema.g2) {
      const g2Geo = construirIsosuperficie3D(
        problema.g2,
        0,
        L,
        56,
        esDosDesigualdades ? problema.g1 : undefined
      );
      this.g2Mesh.geometry = g2Geo;
      this.g2Mesh.visible = Boolean(g2Geo.attributes.position?.count);

      const curveGeo = construirCurvaInterseccion3D(problema.g1, problema.g2, L, 62);
      this.intersectionCurveLines.geometry = curveGeo;
      this.intersectionCurveLines.visible = Boolean(curveGeo.attributes.position?.count);
    } else {
      this.g2Mesh.geometry = new THREE.BufferGeometry();
      this.g2Mesh.visible = false;
      this.intersectionCurveLines.geometry = new THREE.BufferGeometry();
      this.intersectionCurveLines.visible = false;
    }

    // 3. Marcadores de candidatos en ℝ³
    while (this.markersGroup.children.length > 0) {
      const child = this.markersGroup.children[0];
      this.markersGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (child.material instanceof THREE.Material) child.material.dispose();
      }
    }

    for (const c of candidatos) {
      let colorHex = 0x94a3b8;
      let radius = 0.036;
      if (c.rol === 'MAX_ABS') {
        colorHex = 0xf59e0b;
        radius = 0.056;
      } else if (c.rol === 'MIN_ABS') {
        colorHex = 0x10b981;
        radius = 0.056;
      } else if (c.rol === 'SILLA_INT') {
        colorHex = 0xf43f5e;
        radius = 0.044;
      } else if (c.origen === 'curva_2_multiplicadores' || c.origen === 'vertice_3d') {
        colorHex = 0xfde047;
        radius = 0.042;
      }

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 18, 18),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      sphere.position.copy(toThree3D(c.x, c.y, c.z));
      this.markersGroup.add(sphere);
    }
  }

  public updateLevelSetAndFocus(
    problema: DefinicionProblemaLagrange3D,
    levelC: number,
    puntoFoco: PuntoCritico3D | null,
    mostrarGradientes: boolean
  ): void {
    const Lf = DOMAIN_MAX;

    // Superficie de nivel f(x, y, z) = levelC
    this.levelSetMesh.geometry.dispose();
    const lvGeo = construirIsosuperficie3D(problema.f, levelC, Lf, 48);
    if (lvGeo.attributes.position?.count) {
      lvGeo.computeBoundingSphere();
      this.levelSetMesh.geometry = lvGeo;
      this.levelSetMesh.visible = true;
    } else {
      this.levelSetMesh.geometry = lvGeo;
      this.levelSetMesh.visible = false;
    }

    if (!puntoFoco) {
      this.focusSphere.visible = false;
      this.gradFArrow.visible = false;
      this.gradG1Arrow.visible = false;
      this.gradG2Arrow.visible = false;
      return;
    }

    const posThree = toThree3D(puntoFoco.x, puntoFoco.y, puntoFoco.z);
    this.focusSphere.visible = true;
    this.focusSphere.position.copy(posThree);

    const setArrow = (
      arrow: THREE.ArrowHelper,
      gMath: [number, number, number]
    ) => {
      // Mapeo coordenadas matemáticas (x, y, z) -> Three.js (x, z, -y)
      const dir = new THREE.Vector3(gMath[0], gMath[2], -gMath[1]);
      const len = dir.length();
      if (mostrarGradientes && len > 1e-4) {
        dir.divideScalar(len);
        arrow.visible = true;
        arrow.position.copy(posThree);
        arrow.setDirection(dir);
        arrow.setLength(THREE.MathUtils.clamp(0.35 + 0.2 * len, 0.35, 0.9), 0.15, 0.075);
      } else {
        arrow.visible = false;
      }
    };

    const gf = gradiente3D(problema.f, puntoFoco.x, puntoFoco.y, puntoFoco.z);
    setArrow(this.gradFArrow, gf);

    if (puntoFoco.origen === 'interior_3d') {
      // En el interior estricto ninguna restricción está activa (λ1 = λ2 = 0)
      this.gradG1Arrow.visible = false;
      this.gradG2Arrow.visible = false;
    } else if (puntoFoco.origen === 'superficie_g2' && problema.g2) {
      // Solo g2 = 0 activa (desigualdad 2)
      this.gradG1Arrow.visible = false;
      const gg2 = gradiente3D(problema.g2, puntoFoco.x, puntoFoco.y, puntoFoco.z);
      setArrow(this.gradG2Arrow, gg2);
    } else if (puntoFoco.origen === 'curva_2_multiplicadores' && problema.g2) {
      // Ambas restricciones activas: g1 = 0 ∧ g2 = 0
      const gg1 = gradiente3D(problema.g1, puntoFoco.x, puntoFoco.y, puntoFoco.z);
      const gg2 = gradiente3D(problema.g2, puntoFoco.x, puntoFoco.y, puntoFoco.z);
      setArrow(this.gradG1Arrow, gg1);
      setArrow(this.gradG2Arrow, gg2);
    } else {
      // Solo g1 = 0 activa (superficie_lagrange / cara / arista / vértice)
      const gg1 = gradiente3D(problema.g1, puntoFoco.x, puntoFoco.y, puntoFoco.z);
      setArrow(this.gradG1Arrow, gg1);
      this.gradG2Arrow.visible = false;
    }
  }

  public dispose(): void {
    this.g1Mesh.geometry.dispose();
    (this.g1Mesh.material as THREE.Material).dispose();
    this.g2Mesh.geometry.dispose();
    (this.g2Mesh.material as THREE.Material).dispose();
    this.levelSetMesh.geometry.dispose();
    (this.levelSetMesh.material as THREE.Material).dispose();
    this.intersectionCurveLines.geometry.dispose();
    (this.intersectionCurveLines.material as THREE.Material).dispose();
    this.focusSphere.geometry.dispose();
    (this.focusSphere.material as THREE.Material).dispose();
    while (this.markersGroup.children.length > 0) {
      const child = this.markersGroup.children[0];
      this.markersGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (child.material instanceof THREE.Material) child.material.dispose();
      }
    }
  }
}