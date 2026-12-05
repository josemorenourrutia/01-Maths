import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, toThree } from '../implicitCsg/types';
import { extraerCurvaNivelEnPlano } from '../diffGeom/diffGeomMath';
import {
  evaluarEstadoEnParametroT,
  type DefinicionProblemaLagrange,
  type EstadoParametroFrontera,
  type PuntoCriticoOptimizacion,
  type ResultadoOptimizacionCompleto
} from './lagrangeMath';

function crearGeometriaTuboFrontera(
  pts: THREE.Vector3[],
  radius: number,
  maxJumpSq = 0.2
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;

  // Separar en ramas continuas si la frontera implícita tiene varias componentes
  const ramas: THREE.Vector3[][] = [];
  let actual: THREE.Vector3[] = [pts[0]];

  for (let i = 1; i < pts.length; i++) {
    const d2 = pts[i].distanceToSquared(actual[actual.length - 1]);
    if (d2 > maxJumpSq) {
      if (actual.length >= 2) ramas.push(actual);
      actual = [pts[i]];
    } else if (d2 > 1e-8) {
      actual.push(pts[i]);
    }
  }
  if (actual.length >= 2) ramas.push(actual);
  if (ramas.length === 0) return null;

  const geos: THREE.BufferGeometry[] = [];
  for (const rama of ramas) {
    // Detectar cierre real por proximidad entre extremos (funciona incluso con esquinas en tEspeciales)
    const esCerrada =
      rama.length > 3 && rama[0].distanceToSquared(rama[rama.length - 1]) < 1e-3;
    if (esCerrada) {
      rama[rama.length - 1].copy(rama[0]);
    }

    // Tramos lineales exactos para preservar vértices vivos en polígonos e intersecciones g1 = g2 = 0
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < rama.length - 1; i++) {
      if (rama[i].distanceToSquared(rama[i + 1]) > 1e-9) {
        path.add(new THREE.LineCurve3(rama[i], rama[i + 1]));
      }
    }
    if (path.curves.length === 0) continue;

    const segs = Math.min(360, Math.max(32, path.curves.length));
    geos.push(new THREE.TubeGeometry(path, segs, radius, 8, esCerrada));
  }

  if (geos.length === 0) return null;
  if (geos.length === 1) return geos[0];

  // Combinar múltiples ramas en un único BufferGeometry
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : 0;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const idxArr = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    posArr.set(p.array as Float32Array, vOffset * 3);
    if (n) normArr.set(n.array as Float32Array, vOffset * 3);

    if (g.index) {
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) {
        idxArr[iOffset + k] = idx[k] + vOffset;
      }
      iOffset += idx.length;
    }
    vOffset += p.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
  return merged;
}

function tieneVertices(geo: THREE.BufferGeometry): boolean {
  const pos = geo.attributes.position;
  return Boolean(pos && pos.count > 0);
}

/**
 * Construye la malla z = f(x, y) recortando exactamente los triángulos que cruzan
 * la frontera g(x, y) = 0 (Marching Triangles) para eliminar el diente de sierra
 * entre la región admisible azul (g <= 0) y el dominio exterior gris (g > 0).
 */
function construirSuperficieRecortadaPorRestriccion(
  problema: DefinicionProblemaLagrange,
  res = 108
): THREE.BufferGeometry {
  const L = Math.max(problema.boxXY, DOMAIN_MAX * 0.95);
  const stride = res + 1;

  const xGrid = new Float32Array(stride * stride);
  const yGrid = new Float32Array(stride * stride);
  const zGrid = new Float32Array(stride * stride);
  const gGrid = new Float32Array(stride * stride);

  let zMin = Infinity;
  let zMax = -Infinity;

  for (let iy = 0; iy <= res; iy++) {
    const y = -L + (2 * L * iy) / res;
    for (let ix = 0; ix <= res; ix++) {
      const x = -L + (2 * L * ix) / res;
      const idx = iy * stride + ix;
      const zClamped = THREE.MathUtils.clamp(problema.f(x, y), -DOMAIN_MAX, DOMAIN_MAX);
      xGrid[idx] = x;
      yGrid[idx] = y;
      zGrid[idx] = zClamped;
      gGrid[idx] = problema.tipo === 'igualdad_1d' ? -1 : problema.g(x, y);

      if (zClamped < zMin) zMin = zClamped;
      if (zClamped > zMax) zMax = zClamped;
    }
  }

  const zSpan = Math.max(1e-4, zMax - zMin);
  const cAdmisibleLow = new THREE.Color(0x1d4ed8);
  const cAdmisibleHigh = new THREE.Color(0x38bdf8);
  const cExterior = new THREE.Color(0x334155);
  const cTmp = new THREE.Color();

  const positions: number[] = [];
  const colors: number[] = [];

  type Vert = { x: number; y: number; z: number; g: number };

  const emitTri = (v0: Vert, v1: Vert, v2: Vert, esAdmisible: boolean) => {
    for (const v of [v0, v1, v2]) {
      const [tx, ty, tz] = toThree([v.x, v.y, v.z]);
      positions.push(tx, ty, tz);

      if (esAdmisible) {
        const t = THREE.MathUtils.clamp((v.z - zMin) / zSpan, 0, 1);
        cTmp.lerpColors(cAdmisibleLow, cAdmisibleHigh, t);
        colors.push(cTmp.r, cTmp.g, cTmp.b);
      } else {
        colors.push(cExterior.r, cExterior.g, cExterior.b);
      }
    }
  };

  const interpVert = (a: Vert, b: Vert): Vert => {
    const denom = a.g - b.g;
    const t = Math.abs(denom) > 1e-12 ? a.g / denom : 0.5;
    const x = a.x + t * (b.x - a.x);
    const y = a.y + t * (b.y - a.y);
    const z = THREE.MathUtils.clamp(problema.f(x, y), -DOMAIN_MAX, DOMAIN_MAX);
    return { x, y, z, g: 0 };
  };

  const processTriangle = (p0: Vert, p1: Vert, p2: Vert) => {
    if (problema.tipo === 'igualdad_1d') {
      emitTri(p0, p1, p2, true);
      return;
    }

    const inside: Vert[] = [];
    const outside: Vert[] = [];
    for (const p of [p0, p1, p2]) {
      if (p.g <= 0) inside.push(p);
      else outside.push(p);
    }

    if (inside.length === 3) {
      emitTri(p0, p1, p2, true);
      return;
    }

    if (inside.length === 0) {
      emitTri(p0, p1, p2, false);
      return;
    }

    if (inside.length === 1) {
      const a = inside[0];
      const b = outside[0];
      const c = outside[1];
      const ab = interpVert(a, b);
      const ac = interpVert(a, c);

      emitTri(a, ab, ac, true);
      emitTri(ab, b, c, false);
      emitTri(ab, c, ac, false);
      return;
    }

    const a = inside[0];
    const b = inside[1];
    const c = outside[0];
    const ac = interpVert(a, c);
    const bc = interpVert(b, c);

    emitTri(a, b, bc, true);
    emitTri(a, bc, ac, true);
    emitTri(ac, bc, c, false);
  };

  for (let iy = 0; iy < res; iy++) {
    for (let ix = 0; ix < res; ix++) {
      const i00 = iy * stride + ix;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;

      const v00: Vert = { x: xGrid[i00], y: yGrid[i00], z: zGrid[i00], g: gGrid[i00] };
      const v10: Vert = { x: xGrid[i10], y: yGrid[i10], z: zGrid[i10], g: gGrid[i10] };
      const v01: Vert = { x: xGrid[i01], y: yGrid[i01], z: zGrid[i01], g: gGrid[i01] };
      const v11: Vert = { x: xGrid[i11], y: yGrid[i11], z: zGrid[i11], g: gGrid[i11] };

      processTriangle(v00, v10, v11);
      processTriangle(v00, v11, v01);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dibuja la región admisible 2D D = { (x, y) : g(x, y) <= 0 } directamente sobre el plano
 * topográfico del suelo, recortando exactamente por g(x, y) = 0 (Marching Triangles).
 */
function construirRegionAdmisibleEnSuelo(
  problema: DefinicionProblemaLagrange,
  yRegionFloor: number,
  res = 108
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  if (problema.tipo === 'igualdad_1d') return geo;

  const L = Math.max(problema.boxXY, DOMAIN_MAX * 0.95);
  const stride = res + 1;
  const gGrid = new Float32Array(stride * stride);

  for (let iy = 0; iy <= res; iy++) {
    const y = -L + (2 * L * iy) / res;
    for (let ix = 0; ix <= res; ix++) {
      const x = -L + (2 * L * ix) / res;
      gGrid[iy * stride + ix] = problema.g(x, y);
    }
  }

  const positions: number[] = [];

  const emitFloorTri = (
    ax: number, ay: number,
    bx: number, by: number,
    cx: number, cy: number
  ) => {
    const [tx0, , tz0] = toThree([ax, ay, 0]);
    const [tx1, , tz1] = toThree([bx, by, 0]);
    const [tx2, , tz2] = toThree([cx, cy, 0]);
    positions.push(
      tx0, yRegionFloor, tz0,
      tx1, yRegionFloor, tz1,
      tx2, yRegionFloor, tz2
    );
  };

  const interpEdge = (
    x0: number, y0: number, v0: number,
    x1: number, y1: number, v1: number
  ): [number, number] => {
    const denom = v0 - v1;
    const t = Math.abs(denom) > 1e-12 ? v0 / denom : 0.5;
    return [x0 + t * (x1 - x0), y0 + t * (y1 - y0)];
  };

  type PtG = [number, number, number];

  const clipInside = (p0: PtG, p1: PtG, p2: PtG) => {
    const inside: PtG[] = [];
    const outside: PtG[] = [];
    for (const p of [p0, p1, p2]) {
      if (p[2] <= 0) inside.push(p);
      else outside.push(p);
    }

    if (inside.length === 0) return;

    if (inside.length === 3) {
      emitFloorTri(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1]);
      return;
    }

    if (inside.length === 1) {
      const a = inside[0];
      const b = outside[0];
      const c = outside[1];
      const [abx, aby] = interpEdge(a[0], a[1], a[2], b[0], b[1], b[2]);
      const [acx, acy] = interpEdge(a[0], a[1], a[2], c[0], c[1], c[2]);
      emitFloorTri(a[0], a[1], abx, aby, acx, acy);
      return;
    }

    const a = inside[0];
    const b = inside[1];
    const c = outside[0];
    const [acx, acy] = interpEdge(a[0], a[1], a[2], c[0], c[1], c[2]);
    const [bcx, bcy] = interpEdge(b[0], b[1], b[2], c[0], c[1], c[2]);
    emitFloorTri(a[0], a[1], b[0], b[1], bcx, bcy);
    emitFloorTri(a[0], a[1], bcx, bcy, acx, acy);
  };

  for (let iy = 0; iy < res; iy++) {
    const y0 = -L + (2 * L * iy) / res;
    const y1 = -L + (2 * L * (iy + 1)) / res;
    for (let ix = 0; ix < res; ix++) {
      const x0 = -L + (2 * L * ix) / res;
      const x1 = -L + (2 * L * (ix + 1)) / res;

      const i00 = iy * stride + ix;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;

      const v00: PtG = [x0, y0, gGrid[i00]];
      const v10: PtG = [x1, y0, gGrid[i10]];
      const v01: PtG = [x0, y1, gGrid[i01]];
      const v11: PtG = [x1, y1, gGrid[i11]];

      clipInside(v00, v10, v11);
      clipInside(v00, v11, v01);
    }
  }

  if (positions.length > 0) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
  }
  return geo;
}

export class LagrangeVisualRig {
  public readonly root = new THREE.Group();

  private readonly yFloor = -DOMAIN_MAX * 1.45;
  private readonly floorGroup = new THREE.Group();
  private readonly surfaceGroup = new THREE.Group();
  private readonly markersGroup = new THREE.Group();
  private readonly probeGroup = new THREE.Group();

  private readonly floorPlaneMesh: THREE.Mesh;
  private readonly feasibleRegionFloorMesh: THREE.Mesh;
  private readonly surfaceMesh: THREE.Mesh;
  private readonly boundary3DMesh: THREE.Mesh;
  private readonly boundaryFloorMesh: THREE.Mesh;

  private readonly staticFloorContours: THREE.LineSegments;
  private readonly active3DContour: THREE.LineSegments;
  private readonly activeFloorContour: THREE.LineSegments;

  private readonly probe3DMesh: THREE.Mesh;
  private readonly probeFloorMesh: THREE.Mesh;
  private readonly probeDropLine: THREE.Line;
  private readonly tangencyRingMesh: THREE.Mesh;

  private readonly gradFArrow: THREE.ArrowHelper;
  private readonly gradGArrow: THREE.ArrowHelper;

  constructor() {
    this.root.add(this.floorGroup);
    this.root.add(this.surfaceGroup);
    this.root.add(this.markersGroup);
    this.root.add(this.probeGroup);

    const floorSize = DOMAIN_MAX * 2.2;

    // 1. Plano topográfico inferior
    const floorGeo = new THREE.PlaneGeometry(floorSize, floorSize);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.9,
      metalness: 0.05,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2
    });
    this.floorPlaneMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorPlaneMesh.position.y = this.yFloor;
    this.floorGroup.add(this.floorPlaneMesh);

    // 1b. Lámina de la región admisible D = { g(x, y) <= 0 } proyectada en el suelo
    const regionMat = new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1
    });
    this.feasibleRegionFloorMesh = new THREE.Mesh(new THREE.BufferGeometry(), regionMat);
    this.feasibleRegionFloorMesh.visible = false;
    this.floorGroup.add(this.feasibleRegionFloorMesh);

    // 2. Superficie z = f(x, y) con vertexColors (admisible vs exterior recortado exacto)
    const surfMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.08,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide
    });
    this.surfaceMesh = new THREE.Mesh(new THREE.BufferGeometry(), surfMat);
    this.surfaceMesh.visible = false;
    this.surfaceGroup.add(this.surfaceMesh);

    // 3. Curva frontera γ(t) elevada en 3D y proyectada en el suelo
    const boundaryMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    this.boundary3DMesh = new THREE.Mesh(new THREE.BufferGeometry(), boundaryMat);
    this.boundaryFloorMesh = new THREE.Mesh(new THREE.BufferGeometry(), boundaryMat);
    this.boundary3DMesh.visible = false;
    this.boundaryFloorMesh.visible = false;
    this.surfaceGroup.add(this.boundary3DMesh);
    this.floorGroup.add(this.boundaryFloorMesh);

    // 4. Familia de curvas de nivel f(x,y) = c en el suelo y curva activa
    this.staticFloorContours = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.55
      })
    );
    this.staticFloorContours.visible = false;
    this.floorGroup.add(this.staticFloorContours);

    this.active3DContour = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    this.active3DContour.visible = false;
    this.surfaceGroup.add(this.active3DContour);

    this.activeFloorContour = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    this.activeFloorContour.visible = false;
    this.floorGroup.add(this.activeFloorContour);

    // 5. Punto móvil γ(t) y anillo de tangencia
    const probeGeo = new THREE.SphereGeometry(0.042, 18, 18);
    this.probe3DMesh = new THREE.Mesh(
      probeGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this.probeFloorMesh = new THREE.Mesh(
      probeGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this.probeGroup.add(this.probe3DMesh, this.probeFloorMesh);

    const dropGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -1, 0)
    ]);
    this.probeDropLine = new THREE.Line(
      dropGeo,
      new THREE.LineDashedMaterial({
        color: 0xfacc15,
        dashSize: 0.08,
        gapSize: 0.05,
        transparent: true,
        opacity: 0.75
      })
    );
    this.probeDropLine.computeLineDistances();
    this.probeGroup.add(this.probeDropLine);

    const ringGeo = new THREE.RingGeometry(0.075, 0.115, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.tangencyRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        side: THREE.DoubleSide
      })
    );
    this.tangencyRingMesh.visible = false;
    this.probeGroup.add(this.tangencyRingMesh);

    // 6. Flechas de gradientes ∇f (rojo) y ∇g (cian) en el suelo
    this.gradFArrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(),
      0.65,
      0xdc2626,
      0.16,
      0.085
    );
    this.gradGArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(),
      0.65,
      0x38bdf8,
      0.16,
      0.085
    );
    this.probeGroup.add(this.gradFArrow, this.gradGArrow);
  }

  /**
   * Reconstruye la malla z = f(x, y) recortada en g(x, y) = 0, la región D en el suelo,
   * la frontera γ(t), las curvas de nivel y los marcadores 3D de todos los candidatos.
   */
  public buildProblemScene(resultado: ResultadoOptimizacionCompleto): void {
    const { problema, candidatos } = resultado;

    // 1. Superficie z = f(x, y) sin dientes de sierra
    this.surfaceMesh.geometry.dispose();
    const surfGeo = construirSuperficieRecortadaPorRestriccion(problema, 108);
    this.surfaceMesh.geometry = surfGeo;
    this.surfaceMesh.visible = true;

    // 1b. Región admisible D en el plano del suelo (g(x, y) <= 0)
    this.feasibleRegionFloorMesh.geometry.dispose();
    const regGeo = construirRegionAdmisibleEnSuelo(problema, this.yFloor + 0.012, 108);
    this.feasibleRegionFloorMesh.geometry = regGeo;
    this.feasibleRegionFloorMesh.visible = tieneVertices(regGeo);

    // 2. Curva frontera γ(t) en 3D y proyectada en el suelo
    const bSamples = 320;
    const pts3D: THREE.Vector3[] = [];
    const ptsFloor: THREE.Vector3[] = [];
    const yBoundFloor = this.yFloor + 0.032;

    for (let i = 0; i <= bSamples; i++) {
      const t = i / bSamples;
      const [bx, by] = problema.gamma(t);
      const bz = THREE.MathUtils.clamp(problema.f(bx, by), -DOMAIN_MAX, DOMAIN_MAX);
      const [tx, ty, tz] = toThree([bx, by, bz]);
      pts3D.push(new THREE.Vector3(tx, ty + 0.012, tz));
      ptsFloor.push(new THREE.Vector3(tx, yBoundFloor, tz));
    }

    this.boundary3DMesh.geometry.dispose();
    this.boundary3DMesh.geometry =
      crearGeometriaTuboFrontera(pts3D, 0.016) ?? new THREE.BufferGeometry();
    this.boundary3DMesh.visible = tieneVertices(this.boundary3DMesh.geometry);

    this.boundaryFloorMesh.geometry.dispose();
    this.boundaryFloorMesh.geometry =
      crearGeometriaTuboFrontera(ptsFloor, 0.013) ?? new THREE.BufferGeometry();
    this.boundaryFloorMesh.visible = tieneVertices(this.boundaryFloorMesh.geometry);

    // 3. Curvas de nivel f(x, y) = c en el suelo
    this.rebuildFloorContours(surfGeo, 10);

    // 4. Reconstruir balizas 3D de candidatos
    this.rebuildCandidateMarkers(candidatos);
  }

  private rebuildFloorContours(surfaceGeo: THREE.BufferGeometry, numNiveles: number): void {
    surfaceGeo.computeBoundingBox();
    const bb = surfaceGeo.boundingBox;
    if (!bb) return;

    const minY = bb.min.y + 0.04;
    const maxY = bb.max.y - 0.04;
    const allFloor: number[] = [];
    const yLevelFloor = this.yFloor + 0.022;

    for (let i = 0; i < numNiveles; i++) {
      const t = numNiveles === 1 ? 0.5 : i / (numNiveles - 1);
      const levelY = minY + t * (maxY - minY);
      const { segFloor } = extraerCurvaNivelEnPlano(surfaceGeo, levelY, yLevelFloor);
      for (let k = 0; k < segFloor.length; k++) allFloor.push(segFloor[k]);
    }

    this.staticFloorContours.geometry.dispose();
    const gf = new THREE.BufferGeometry();
    if (allFloor.length > 0) {
      gf.setAttribute('position', new THREE.BufferAttribute(new Float32Array(allFloor), 3));
    }
    this.staticFloorContours.geometry = gf;
    this.staticFloorContours.visible = tieneVertices(gf);
  }

  private rebuildCandidateMarkers(candidatos: PuntoCriticoOptimizacion[]): void {
    while (this.markersGroup.children.length > 0) {
      const child = this.markersGroup.children[0];
      this.markersGroup.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
        if (child.material instanceof THREE.Material) child.material.dispose();
      }
    }

    const yBaseFloor = this.yFloor + 0.03;

    for (const c of candidatos) {
      const zClamped = THREE.MathUtils.clamp(c.z, -DOMAIN_MAX, DOMAIN_MAX);
      const [tx, ty, tz] = toThree([c.x, c.y, zClamped]);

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
      } else if (c.origen === 'interseccion_fronteras' || c.origen === 'vertice') {
        colorHex = 0xfde047;
        radius = 0.044;
      }

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 20, 20),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      sphere.position.set(tx, ty + 0.015, tz);
      this.markersGroup.add(sphere);

      const mostrarPoste =
        c.rol === 'MAX_ABS' ||
        c.rol === 'MIN_ABS' ||
        c.rol === 'SILLA_INT' ||
        c.origen === 'interseccion_fronteras';

      if (mostrarPoste) {
        const stemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(tx, ty + 0.015, tz),
          new THREE.Vector3(tx, yBaseFloor, tz)
        ]);
        const stem = new THREE.Line(
          stemGeo,
          new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0.75
          })
        );
        this.markersGroup.add(stem);

        const floorDot = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.72, 16, 16),
          new THREE.MeshBasicMaterial({ color: colorHex })
        );
        floorDot.position.set(tx, yBaseFloor, tz);
        this.markersGroup.add(floorDot);
      }
    }
  }

  public updateProbeAtT(
    problema: DefinicionProblemaLagrange,
    t: number,
    mostrarGradientes: boolean
  ): EstadoParametroFrontera {
    const yActiveFloor = this.yFloor + 0.048;
    const estado = evaluarEstadoEnParametroT(problema, t, yActiveFloor);

    this.probe3DMesh.position.copy(estado.punto3DThree);
    this.probeFloorMesh.position.copy(estado.puntoFloorThree);

    const dropPos = this.probeDropLine.geometry.attributes.position as THREE.BufferAttribute;
    dropPos.setXYZ(0, estado.punto3DThree.x, estado.punto3DThree.y, estado.punto3DThree.z);
    dropPos.setXYZ(1, estado.puntoFloorThree.x, estado.puntoFloorThree.y, estado.puntoFloorThree.z);
    dropPos.needsUpdate = true;
    this.probeDropLine.computeLineDistances();

    if (tieneVertices(this.surfaceMesh.geometry)) {
      const { seg3D, segFloor } = extraerCurvaNivelEnPlano(
        this.surfaceMesh.geometry,
        estado.punto3DThree.y - 0.01,
        yActiveFloor
      );

      this.active3DContour.geometry.dispose();
      const ga3 = new THREE.BufferGeometry();
      if (seg3D.length > 0) {
        ga3.setAttribute('position', new THREE.BufferAttribute(seg3D, 3));
      }
      this.active3DContour.geometry = ga3;
      this.active3DContour.visible = tieneVertices(ga3);

      this.activeFloorContour.geometry.dispose();
      const gaf = new THREE.BufferGeometry();
      if (segFloor.length > 0) {
        gaf.setAttribute('position', new THREE.BufferAttribute(segFloor, 3));
      }
      this.activeFloorContour.geometry = gaf;
      this.activeFloorContour.visible = tieneVertices(gaf);
    }

    this.tangencyRingMesh.visible = estado.esTangente;
    this.tangencyRingMesh.position.set(
      estado.puntoFloorThree.x,
      yActiveFloor + 0.004,
      estado.puntoFloorThree.z
    );

    const gfThree = new THREE.Vector3(estado.gradF[0], 0, -estado.gradF[1]);
    const gfLen = gfThree.length();
    if (mostrarGradientes && gfLen > 1e-4) {
      gfThree.divideScalar(gfLen);
      this.gradFArrow.visible = true;
      this.gradFArrow.position.set(
        estado.puntoFloorThree.x,
        yActiveFloor + 0.008,
        estado.puntoFloorThree.z
      );
      this.gradFArrow.setDirection(gfThree);
      this.gradFArrow.setLength(
        THREE.MathUtils.clamp(0.35 + 0.22 * gfLen, 0.35, 0.95),
        0.15,
        0.08
      );
    } else {
      this.gradFArrow.visible = false;
    }

    const ggThree = new THREE.Vector3(estado.gradG[0], 0, -estado.gradG[1]);
    const ggLen = ggThree.length();
    if (mostrarGradientes && ggLen > 1e-4) {
      ggThree.divideScalar(ggLen);
      this.gradGArrow.visible = true;
      this.gradGArrow.position.set(
        estado.puntoFloorThree.x,
        yActiveFloor + 0.012,
        estado.puntoFloorThree.z
      );
      this.gradGArrow.setDirection(ggThree);
      this.gradGArrow.setLength(
        THREE.MathUtils.clamp(0.35 + 0.22 * ggLen, 0.35, 0.95),
        0.15,
        0.08
      );
    } else {
      this.gradGArrow.visible = false;
    }

    return estado;
  }

  public dispose(): void {
    this.floorPlaneMesh.geometry.dispose();
    (this.floorPlaneMesh.material as THREE.Material).dispose();
    this.feasibleRegionFloorMesh.geometry.dispose();
    (this.feasibleRegionFloorMesh.material as THREE.Material).dispose();
    this.surfaceMesh.geometry.dispose();
    (this.surfaceMesh.material as THREE.Material).dispose();
    this.boundary3DMesh.geometry.dispose();
    (this.boundary3DMesh.material as THREE.Material).dispose();
    this.boundaryFloorMesh.geometry.dispose();
    this.staticFloorContours.geometry.dispose();
    this.active3DContour.geometry.dispose();
    this.activeFloorContour.geometry.dispose();
    this.probeDropLine.geometry.dispose();
    this.tangencyRingMesh.geometry.dispose();
    (this.tangencyRingMesh.material as THREE.Material).dispose();
    this.rebuildCandidateMarkers([]);
  }
}