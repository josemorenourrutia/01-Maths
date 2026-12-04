import * as THREE from 'three/webgpu';
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg';
import { evalPrimitiva } from '../implicitCsg/implicitMath';
import {
  DOMAIN_MAX,
  fromThreePt,
  type Module9State,
  type PrimitivaImplicita,
  type Pt3
} from '../implicitCsg/types';

export interface BvhCsgResult {
  geometry: THREE.BufferGeometry;
  segA: Pt3[];
  segB: Pt3[];
  engineLabel: string;
}

function crearGeometriaPrimitiva(
  tipo: PrimitivaImplicita,
  r: number,
  highQuality: boolean
): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry;
  const radSegs = highQuality ? 72 : 40;
  const heightSegs = highQuality ? 48 : 28;

  switch (tipo) {
    case 'esfera':
      geo = new THREE.SphereGeometry(r, radSegs, heightSegs);
      break;
    case 'cilindro_z':
      geo = new THREE.CylinderGeometry(r, r, DOMAIN_MAX * 2.1, radSegs, 1, false);
      break;
    case 'cilindro_x':
      geo = new THREE.CylinderGeometry(r, r, DOMAIN_MAX * 2.1, radSegs, 1, false);
      geo.rotateZ(Math.PI * 0.5);
      break;
    case 'cubo_suave': {
      const side = r * 1.72;
      const boxSegs = highQuality ? 6 : 3;
      geo = new THREE.BoxGeometry(side, side, side, boxSegs, boxSegs, boxSegs);
      break;
    }
    case 'toro': {
      const tubular = highQuality ? 84 : 48;
      const radial = highQuality ? 48 : 28;
      geo = new THREE.TorusGeometry(r, r * 0.38, radial, tubular);
      geo.rotateX(-Math.PI * 0.5);
      break;
    }
    case 'paraboloide': {
      const pts: THREE.Vector2[] = [];
      const maxRad = Math.sqrt(DOMAIN_MAX + r * 0.6);
      const steps = highQuality ? 48 : 28;
      for (let i = 0; i <= steps; i++) {
        const rad = (i / steps) * maxRad;
        const yThree = rad * rad - r * 0.6;
        pts.push(new THREE.Vector2(rad, yThree));
      }
      pts.push(new THREE.Vector2(0, maxRad * maxRad - r * 0.6));
      geo = new THREE.LatheGeometry(pts, radSegs);
      break;
    }
  }

  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  geo.computeVertexNormals();
  return geo;
}

function distSuperficieExacta(
  tipo: PrimitivaImplicita,
  r: number,
  x: number,
  y: number,
  z: number
): number {
  if (tipo === 'cubo_suave') {
    const half = r * 0.86;
    const dx = Math.abs(x) - half;
    const dy = Math.abs(y) - half;
    const dz = Math.abs(z) - half;
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
    const inside = Math.min(Math.max(dx, dy, dz), 0);
    return outside + inside;
  }
  if (tipo === 'cilindro_z') {
    const dRad = Math.hypot(x, y) - r;
    const dCap = Math.abs(z) - DOMAIN_MAX * 1.05;
    return Math.max(dRad, dCap);
  }
  if (tipo === 'cilindro_x') {
    const dRad = Math.hypot(y, z) - r;
    const dCap = Math.abs(x) - DOMAIN_MAX * 1.05;
    return Math.max(dRad, dCap);
  }
  return evalPrimitiva(tipo, r, x, y, z);
}

// Empaqueta una coordenada cuantizada [-16384..16383] en 15 bits (total 45 bits <= MAX_SAFE_INTEGER)
function packPt(x: number, y: number, z: number): number {
  const ix = (Math.round(x * 1e3) + 16384) & 0x7fff;
  const iy = (Math.round(y * 1e3) + 16384) & 0x7fff;
  const iz = (Math.round(z * 1e3) + 16384) & 0x7fff;
  return ix * 1073741824 + iy * 32768 + iz;
}

function extraerSegmentosInterseccionBvh(
  geo: THREE.BufferGeometry,
  state: Module9State,
  highQuality: boolean
): {
  segA: Pt3[];
  segB: Pt3[];
} {
  const pos = geo.attributes.position;
  const index = geo.index;
  if (!pos) return { segA: [], segB: [] };

  const vertCount = pos.count;
  const onCurve = new Uint8Array(vertCount);
  const tol = highQuality ? 0.022 : 0.032;

  for (let i = 0; i < vertCount; i++) {
    const [mx, my, mz] = fromThreePt([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    if (Math.abs(distSuperficieExacta(state.s1Tipo, state.r1, mx, my, mz)) > tol) continue;

    if (
      Math.abs(
        distSuperficieExacta(state.s2Tipo, state.r2, mx - state.tx, my - state.ty, mz - state.tz)
      ) <= tol
    ) {
      onCurve[i] = 1;
    }
  }

  const triCount = index ? index.count / 3 : vertCount / 3;
  const seenEdges = new Set<bigint>();
  const segA: Pt3[] = [];
  const segB: Pt3[] = [];

  const probarArista = (ia: number, ib: number) => {
    if (onCurve[ia] === 0 || onCurve[ib] === 0) return;

    const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia);
    const bx = pos.getX(ib), by = pos.getY(ib), bz = pos.getZ(ib);

    const dx = bx - ax, dy = by - ay, dz = bz - az;
    if (dx * dx + dy * dy + dz * dz < 1e-8) return;

    const ka = packPt(ax, ay, az);
    const kb = packPt(bx, by, bz);
    if (ka === kb) return;

    const lo = ka < kb ? BigInt(ka) : BigInt(kb);
    const hi = ka < kb ? BigInt(kb) : BigInt(ka);
    const eKey = (lo << 45n) | hi;
    if (seenEdges.has(eKey)) return;

    const [mx, my, mz] = fromThreePt([
      (ax + bx) * 0.5,
      (ay + by) * 0.5,
      (az + bz) * 0.5
    ]);
    if (Math.abs(distSuperficieExacta(state.s1Tipo, state.r1, mx, my, mz)) > tol) return;
    if (
      Math.abs(
        distSuperficieExacta(state.s2Tipo, state.r2, mx - state.tx, my - state.ty, mz - state.tz)
      ) > tol
    ) {
      return;
    }

    seenEdges.add(eKey);
    segA.push([ax, ay, az]);
    segB.push([bx, by, bz]);
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    probarArista(i0, i1);
    probarArista(i1, i2);
    probarArista(i2, i0);
  }

  return { segA, segB };
}

export class HybridBvhCsgEngine {
  private readonly evaluator = new Evaluator();
  private readonly mat1 = new THREE.MeshStandardMaterial();
  private readonly mat2 = new THREE.MeshStandardMaterial();

  private cache1: { key: string; brush: Brush } | null = null;
  private cache2: { key: string; brush: Brush } | null = null;

  constructor() {
    this.evaluator.useGroups = true;
  }

  private getBrush1(tipo: PrimitivaImplicita, r: number, highQuality: boolean): Brush {
    const key = `${tipo}_${r.toFixed(3)}_${highQuality ? 1 : 0}`;
    if (!this.cache1 || this.cache1.key !== key) {
      this.cache1?.brush.geometry.dispose();
      const geo = crearGeometriaPrimitiva(tipo, r, highQuality);
      this.cache1 = { key, brush: new Brush(geo, this.mat1) };
    }
    return this.cache1.brush;
  }

  private getBrush2(tipo: PrimitivaImplicita, r: number, highQuality: boolean): Brush {
    const key = `${tipo}_${r.toFixed(3)}_${highQuality ? 1 : 0}`;
    if (!this.cache2 || this.cache2.key !== key) {
      this.cache2?.brush.geometry.dispose();
      const geo = crearGeometriaPrimitiva(tipo, r, highQuality);
      this.cache2 = { key, brush: new Brush(geo, this.mat2) };
    }
    return this.cache2.brush;
  }

  public evaluate(state: Module9State, highQuality = true): BvhCsgResult {
    const brush1 = this.getBrush1(state.s1Tipo, state.r1, highQuality);
    const brush2 = this.getBrush2(state.s2Tipo, state.r2, highQuality);

    brush2.position.set(state.tx, state.tz, -state.ty);
    brush2.updateMatrixWorld();

    const op =
      state.operacion === 'union'
        ? ADDITION
        : state.operacion === 'interseccion'
          ? INTERSECTION
          : SUBTRACTION;

    const resultBrush = this.evaluator.evaluate(brush1, brush2, op);
    const geometry = resultBrush.geometry;
    const { segA, segB } = state.mostrarAristaCorte
      ? extraerSegmentosInterseccionBvh(geometry, state, highQuality)
      : { segA: [], segB: [] };

    return {
      geometry,
      segA,
      segB,
      engineLabel: 'Poligonal Exacto (BVH-CSG)'
    };
  }

  public dispose(): void {
    this.cache1?.brush.geometry.dispose();
    this.cache2?.brush.geometry.dispose();
    this.mat1.dispose();
    this.mat2.dispose();
  }
}