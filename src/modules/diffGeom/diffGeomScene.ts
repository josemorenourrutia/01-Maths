import * as THREE from 'three/webgpu';
import { DOMAIN_MAX } from '../implicitCsg/types';
import {
  calcularLineasMaximoDescenso,
  extraerCurvaNivelEnPlano,
  type DiffGeomState,
  type LocalSurfaceFrame
} from './diffGeomMath';

function crearGeometriaTuboOEmpty(pts: THREE.Vector3[], radius: number): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const clean: THREE.Vector3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].distanceToSquared(clean[clean.length - 1]) > 1e-7) {
      clean.push(pts[i]);
    }
  }
  if (clean.length < 2) return null;
  // Tensión 0.0 (polilínea exacta sin sobreimpulso ni saltos en los extremos)
  const curve = new THREE.CatmullRomCurve3(clean, false, 'catmullrom', 0);
  const segs = Math.min(260, Math.max(16, clean.length));
  return new THREE.TubeGeometry(curve, segs, radius, 8, false);
}

function tieneVertices(geo: THREE.BufferGeometry): boolean {
  const pos = geo.attributes.position;
  return Boolean(pos && pos.count > 0);
}

export class DiffGeomVisualRig {
  public readonly root = new THREE.Group();
  public readonly frenetGroup = new THREE.Group();

  private readonly yFloor = -DOMAIN_MAX * 1.45;
  private readonly floorGroup = new THREE.Group();
  private readonly static3DGroup = new THREE.Group();
  private readonly cursorGroup = new THREE.Group();

  private readonly floorPlaneMesh: THREE.Mesh;
  private readonly slicePlaneMesh: THREE.Mesh;

  private readonly static3DLines: THREE.LineSegments;
  private readonly staticFloorLines: THREE.LineSegments;
  private readonly active3DLine: THREE.LineSegments;
  private readonly activeFloorLine: THREE.LineSegments;

  private readonly descent3DMesh: THREE.Mesh;
  private readonly descentFloorMesh: THREE.Mesh;
  private readonly ascent3DMesh: THREE.Mesh;
  private readonly ascentFloorMesh: THREE.Mesh;

  private readonly cursorPointMesh: THREE.Mesh;
  private readonly floorPointMesh: THREE.Mesh;
  private readonly dropLine: THREE.Line;

  private readonly normalArrow: THREE.ArrowHelper;
  private readonly tangentPlaneMesh: THREE.Mesh;
  private readonly gradFloorArrow: THREE.ArrowHelper;

  private readonly frenetPointMesh: THREE.Mesh;
  private readonly frenetTArrow: THREE.ArrowHelper;
  private readonly frenetNArrow: THREE.ArrowHelper;
  private readonly frenetBArrow: THREE.ArrowHelper;
  private readonly osculatingPlaneMesh: THREE.Mesh;

  constructor() {
    this.root.add(this.floorGroup);
    this.root.add(this.static3DGroup);
    this.root.add(this.cursorGroup);
    this.root.add(this.frenetGroup);

    const floorSize = DOMAIN_MAX * 2.1;

    // 1. Plano suelo opaco con polygonOffset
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

    // 2. Plano de corte horizontal z = z_cursor
    const sliceGeo = new THREE.PlaneGeometry(floorSize, floorSize);
    sliceGeo.rotateX(-Math.PI / 2);
    const sliceMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.slicePlaneMesh = new THREE.Mesh(sliceGeo, sliceMat);
    this.cursorGroup.add(this.slicePlaneMesh);

    // 3. Curvas de nivel fijas (3D y proyectadas en suelo)
    this.static3DLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.65
      })
    );
    this.static3DLines.visible = false;
    this.static3DGroup.add(this.static3DLines);

    this.staticFloorLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85
      })
    );
    this.staticFloorLines.visible = false;
    this.floorGroup.add(this.staticFloorLines);

    // 4. Curva de nivel activa bajo el cursor (3D y proyectada en suelo)
    this.active3DLine = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfde047 })
    );
    this.active3DLine.visible = false;
    this.cursorGroup.add(this.active3DLine);

    this.activeFloorLine = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xfde047 })
    );
    this.activeFloorLine.visible = false;
    this.cursorGroup.add(this.activeFloorLine);

    // 4b. Trayectorias de máximo descenso (-∇f, rojo intenso) y ascenso (+∇f, esmeralda)
    const descentMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
    const ascentMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });

    this.descent3DMesh = new THREE.Mesh(new THREE.BufferGeometry(), descentMat);
    this.descentFloorMesh = new THREE.Mesh(new THREE.BufferGeometry(), descentMat);
    this.ascent3DMesh = new THREE.Mesh(new THREE.BufferGeometry(), ascentMat);
    this.ascentFloorMesh = new THREE.Mesh(new THREE.BufferGeometry(), ascentMat);

    this.descent3DMesh.visible = false;
    this.descentFloorMesh.visible = false;
    this.ascent3DMesh.visible = false;
    this.ascentFloorMesh.visible = false;

    this.cursorGroup.add(
      this.descent3DMesh,
      this.descentFloorMesh,
      this.ascent3DMesh,
      this.ascentFloorMesh
    );

    // 5. Puntos de inspección y línea vertical de proyección
    const ptGeo = new THREE.SphereGeometry(0.036, 16, 16);
    this.cursorPointMesh = new THREE.Mesh(
      ptGeo,
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    this.cursorGroup.add(this.cursorPointMesh);

    this.floorPointMesh = new THREE.Mesh(
      ptGeo,
      new THREE.MeshBasicMaterial({ color: 0xdc2626 })
    );
    this.cursorGroup.add(this.floorPointMesh);

    const dropGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3()
    ]);
    this.dropLine = new THREE.Line(
      dropGeo,
      new THREE.LineDashedMaterial({
        color: 0xfde047,
        dashSize: 0.08,
        gapSize: 0.05,
        transparent: true,
        opacity: 0.75
      })
    );
    this.cursorGroup.add(this.dropLine);

    // 6. Normal unitaria, plano tangente y vector gradiente 2D en el suelo
    this.normalArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(),
      0.75,
      0x38bdf8,
      0.16,
      0.09
    );
    this.cursorGroup.add(this.normalArrow);

    const tanGeo = new THREE.PlaneGeometry(0.95, 0.95);
    const tanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      roughness: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.tangentPlaneMesh = new THREE.Mesh(tanGeo, tanMat);
    const tanBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(tanGeo),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc })
    );
    this.tangentPlaneMesh.add(tanBorder);
    this.cursorGroup.add(this.tangentPlaneMesh);

    this.gradFloorArrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(),
      0.6,
      0xdc2626,
      0.15,
      0.08
    );
    this.cursorGroup.add(this.gradFloorArrow);

    // 7. Triedro móvil (T, N, B) y plano osculador
    this.frenetPointMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this.frenetGroup.add(this.frenetPointMesh);

    this.frenetTArrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(),
      0.68,
      0xef4444,
      0.15,
      0.08
    );
    this.frenetNArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(),
      0.68,
      0x22c55e,
      0.15,
      0.08
    );
    this.frenetBArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(),
      0.68,
      0x06b6d4,
      0.15,
      0.08
    );
    this.frenetGroup.add(this.frenetTArrow, this.frenetNArrow, this.frenetBArrow);

    const oscGeo = new THREE.PlaneGeometry(0.75, 0.75);
    const oscMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.osculatingPlaneMesh = new THREE.Mesh(oscGeo, oscMat);
    const oscBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(oscGeo),
      new THREE.LineBasicMaterial({ color: 0xfda4af })
    );
    this.osculatingPlaneMesh.add(oscBorder);
    this.frenetGroup.add(this.osculatingPlaneMesh);
  }

  public rebuildStaticContours(surfaceGeo: THREE.BufferGeometry, numNiveles: number): void {
    surfaceGeo.computeBoundingBox();
    const bb = surfaceGeo.boundingBox;
    if (!bb) return;

    const minY = bb.min.y + 0.03;
    const maxY = bb.max.y - 0.03;
    const all3D: number[] = [];
    const allFloor: number[] = [];
    const yStaticFloor = this.yFloor + 0.025;

    for (let i = 0; i < numNiveles; i++) {
      const t = numNiveles === 1 ? 0.5 : i / (numNiveles - 1);
      const levelY = minY + t * (maxY - minY);
      const { seg3D, segFloor } = extraerCurvaNivelEnPlano(surfaceGeo, levelY, yStaticFloor);
      for (let k = 0; k < seg3D.length; k++) all3D.push(seg3D[k]);
      for (let k = 0; k < segFloor.length; k++) allFloor.push(segFloor[k]);
    }

    this.static3DLines.geometry.dispose();
    const g3 = new THREE.BufferGeometry();
    if (all3D.length > 0) {
      g3.setAttribute('position', new THREE.BufferAttribute(new Float32Array(all3D), 3));
    }
    this.static3DLines.geometry = g3;

    this.staticFloorLines.geometry.dispose();
    const gf = new THREE.BufferGeometry();
    if (allFloor.length > 0) {
      gf.setAttribute('position', new THREE.BufferAttribute(new Float32Array(allFloor), 3));
    }
    this.staticFloorLines.geometry = gf;
  }

  public updateCursorFrame(
    surfaceGeo: THREE.BufferGeometry,
    frame: LocalSurfaceFrame,
    state: DiffGeomState
  ): void {
    const p = frame.pThree;
    const yActiveFloor = this.yFloor + 0.045;

    this.cursorPointMesh.position.copy(p);
    this.floorPointMesh.position.set(p.x, yActiveFloor, p.z);
    this.slicePlaneMesh.position.set(0, p.y, 0);

    // Línea vertical punteada entre p(x,y,z) y p_suelo(x,y,0)
    const dropPos = this.dropLine.geometry.attributes.position as THREE.BufferAttribute;
    dropPos.setXYZ(0, p.x, p.y, p.z);
    dropPos.setXYZ(1, p.x, yActiveFloor, p.z);
    dropPos.needsUpdate = true;
    this.dropLine.computeLineDistances();

    // Curva de nivel exacta correspondiente a la altura del cursor
    const { seg3D, segFloor } = extraerCurvaNivelEnPlano(surfaceGeo, p.y, yActiveFloor);
    this.active3DLine.geometry.dispose();
    const ga3 = new THREE.BufferGeometry();
    if (seg3D.length > 0) {
      ga3.setAttribute('position', new THREE.BufferAttribute(seg3D, 3));
    }
    this.active3DLine.geometry = ga3;

    this.activeFloorLine.geometry.dispose();
    const gaf = new THREE.BufferGeometry();
    if (segFloor.length > 0) {
      gaf.setAttribute('position', new THREE.BufferAttribute(segFloor, 3));
    }
    this.activeFloorLine.geometry = gaf;

    // Trayectorias de máximo descenso (-∇f) y ascenso (+∇f)
    if (state.modo === 'curvas_nivel' && state.mostrarLineaDescenso) {
      const { descenso3D, descensoFloor, ascenso3D, ascensoFloor } = calcularLineasMaximoDescenso(
        state.superficie,
        state.parametro,
        frame.pMath,
        yActiveFloor + 0.008
      );

      this.descent3DMesh.geometry.dispose();
      this.descent3DMesh.geometry =
        crearGeometriaTuboOEmpty(descenso3D, 0.014) ?? new THREE.BufferGeometry();

      this.descentFloorMesh.geometry.dispose();
      this.descentFloorMesh.geometry =
        crearGeometriaTuboOEmpty(descensoFloor, 0.011) ?? new THREE.BufferGeometry();

      this.ascent3DMesh.geometry.dispose();
      this.ascent3DMesh.geometry =
        crearGeometriaTuboOEmpty(ascenso3D, 0.013) ?? new THREE.BufferGeometry();

      this.ascentFloorMesh.geometry.dispose();
      this.ascentFloorMesh.geometry =
        crearGeometriaTuboOEmpty(ascensoFloor, 0.01) ?? new THREE.BufferGeometry();
    }

    // Normal unitaria y plano tangente
    this.normalArrow.position.copy(p);
    this.normalArrow.setDirection(frame.normalThree);

    this.tangentPlaneMesh.position.copy(p);
    const basis = new THREE.Matrix4().makeBasis(
      frame.tangent1Three,
      frame.tangent2Three,
      frame.normalThree
    );
    this.tangentPlaneMesh.quaternion.setFromRotationMatrix(basis);

    // Vector gradiente ∇f en el suelo (en coordenadas Three.js: (gx, 0, -gy))
    const [gx, gy] = frame.grad2DMath;
    const gThree = new THREE.Vector3(gx, 0, -gy);
    const gLen = gThree.length();
    if (gLen > 1e-4) {
      gThree.divideScalar(gLen);
      this.gradFloorArrow.position.set(p.x, yActiveFloor + 0.006, p.z);
      this.gradFloorArrow.setDirection(gThree);
      this.gradFloorArrow.setLength(
        THREE.MathUtils.clamp(0.35 + 0.25 * gLen, 0.35, 0.95),
        0.15,
        0.08
      );
    }

    this.syncVisibility(state);
  }

  public updateFrenetFrame(
    pos: THREE.Vector3,
    T: THREE.Vector3,
    N: THREE.Vector3,
    B: THREE.Vector3,
    showOsculating: boolean
  ): void {
    this.frenetPointMesh.position.copy(pos);
    this.frenetTArrow.position.copy(pos);
    this.frenetTArrow.setDirection(T);
    this.frenetNArrow.position.copy(pos);
    this.frenetNArrow.setDirection(N);
    this.frenetBArrow.position.copy(pos);
    this.frenetBArrow.setDirection(B);

    this.osculatingPlaneMesh.visible = showOsculating;
    this.osculatingPlaneMesh.position.copy(pos);
    const basis = new THREE.Matrix4().makeBasis(T, N, B);
    this.osculatingPlaneMesh.quaternion.setFromRotationMatrix(basis);
  }

  public syncVisibility(state: DiffGeomState): void {
    const isContour = state.modo === 'curvas_nivel';
    const isTangent = state.modo === 'plano_tangente';
    const isFrenet = state.modo === 'frenet_interseccion';
    const showSteepest = isContour && state.mostrarLineaDescenso;

    this.static3DGroup.visible = isContour;
    this.static3DLines.visible = isContour && tieneVertices(this.static3DLines.geometry);
    this.floorGroup.visible = isContour && state.mostrarProyeccionSuelo;
    this.staticFloorLines.visible =
      isContour && state.mostrarProyeccionSuelo && tieneVertices(this.staticFloorLines.geometry);

    this.cursorGroup.visible = isContour || isTangent;
    this.slicePlaneMesh.visible = isContour && state.mostrarPlanoCorte;
    this.active3DLine.visible = isContour && tieneVertices(this.active3DLine.geometry);
    this.activeFloorLine.visible =
      isContour && state.mostrarProyeccionSuelo && tieneVertices(this.activeFloorLine.geometry);

    this.descent3DMesh.visible = showSteepest && tieneVertices(this.descent3DMesh.geometry);
    this.ascent3DMesh.visible = showSteepest && tieneVertices(this.ascent3DMesh.geometry);
    this.descentFloorMesh.visible =
      showSteepest &&
      state.mostrarProyeccionSuelo &&
      tieneVertices(this.descentFloorMesh.geometry);
    this.ascentFloorMesh.visible =
      showSteepest &&
      state.mostrarProyeccionSuelo &&
      tieneVertices(this.ascentFloorMesh.geometry);

    this.floorPointMesh.visible = isContour && state.mostrarProyeccionSuelo;
    this.dropLine.visible = isContour && state.mostrarProyeccionSuelo;
    this.gradFloorArrow.visible =
      isContour && state.mostrarProyeccionSuelo && state.mostrarGradienteSuelo;

    this.normalArrow.visible = isTangent;
    this.tangentPlaneMesh.visible = isTangent;

    this.frenetGroup.visible = isFrenet;
  }

  public dispose(): void {
    this.floorPlaneMesh.geometry.dispose();
    (this.floorPlaneMesh.material as THREE.Material).dispose();
    this.slicePlaneMesh.geometry.dispose();
    (this.slicePlaneMesh.material as THREE.Material).dispose();
    this.static3DLines.geometry.dispose();
    this.staticFloorLines.geometry.dispose();
    this.active3DLine.geometry.dispose();
    this.activeFloorLine.geometry.dispose();
    this.descent3DMesh.geometry.dispose();
    (this.descent3DMesh.material as THREE.Material).dispose();
    this.descentFloorMesh.geometry.dispose();
    this.ascent3DMesh.geometry.dispose();
    (this.ascent3DMesh.material as THREE.Material).dispose();
    this.ascentFloorMesh.geometry.dispose();
    this.dropLine.geometry.dispose();
    this.tangentPlaneMesh.geometry.dispose();
    this.osculatingPlaneMesh.geometry.dispose();
  }
}