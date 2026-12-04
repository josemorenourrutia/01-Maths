import * as THREE from 'three/webgpu';
import { DOMAIN_MAX, type PrimitivaImplicita, type Pt3, toThree } from './types';

const GHOST_U = 48;
const GHOST_V = 32;
const GHOST_MAX_VERTS = (GHOST_U + 1) * (GHOST_V + 1) * 6;

export interface GhostLayer {
  pos: Float32Array;
  norm: Float32Array;
  geo: THREE.BufferGeometry;
  mesh: THREE.Mesh;
}

export function crearGhostLayer(
  parent: THREE.Object3D,
  colorHex: number,
  opacity: number,
  order: number
): GhostLayer {
  const pos = new Float32Array(GHOST_MAX_VERTS * 3);
  const norm = new Float32Array(GHOST_MAX_VERTS * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.45
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  parent.add(mesh);
  return { pos, norm, geo, mesh };
}

export function actualizarGhostLayer(
  target: GhostLayer,
  tipo: PrimitivaImplicita,
  r: number,
  ox: number,
  oy: number,
  oz: number
): void {
  const L = DOMAIN_MAX;

  const evalUV = (u: number, v: number): Pt3 => {
    const th = u * Math.PI * 2;
    const ph = v * Math.PI;
    switch (tipo) {
      case 'esfera':
        return [
          ox + r * Math.sin(ph) * Math.cos(th),
          oy + r * Math.sin(ph) * Math.sin(th),
          oz + r * Math.cos(ph)
        ];
      case 'cilindro_z':
        return [ox + r * Math.cos(th), oy + r * Math.sin(th), oz + (2 * v - 1) * L];
      case 'cilindro_x':
        return [ox + (2 * v - 1) * L, oy + r * Math.cos(th), oz + r * Math.sin(th)];
      case 'cubo_suave': {
        const sx = Math.sin(ph) * Math.cos(th);
        const sy = Math.sin(ph) * Math.sin(th);
        const sz = Math.cos(ph);
        const norm4 = Math.pow(sx ** 4 + sy ** 4 + sz ** 4, 0.25) || 1;
        return [ox + (r * sx) / norm4, oy + (r * sy) / norm4, oz + (r * sz) / norm4];
      }
      case 'toro': {
        const tube = r * 0.38;
        const psi = v * Math.PI * 2;
        const rad = r + tube * Math.cos(psi);
        return [ox + rad * Math.cos(th), oy + rad * Math.sin(th), oz + tube * Math.sin(psi)];
      }
      case 'paraboloide': {
        const rad = v * Math.sqrt(2 * L);
        const x = rad * Math.cos(th);
        const y = rad * Math.sin(th);
        return [ox + x, oy + y, oz - r * 0.6 + x * x + y * y];
      }
    }
  };

  const stride = GHOST_V + 1;
  const grid = new Float32Array((GHOST_U + 1) * stride * 3);
  for (let i = 0; i <= GHOST_U; i++) {
    for (let j = 0; j <= GHOST_V; j++) {
      const p3 = toThree(evalUV(i / GHOST_U, j / GHOST_V));
      const idx = (i * stride + j) * 3;
      grid[idx] = p3[0];
      grid[idx + 1] = p3[1];
      grid[idx + 2] = p3[2];
    }
  }

  let ptr = 0;
  const pushTri = (iA: number, iB: number, iC: number) => {
    if (ptr + 3 > GHOST_MAX_VERTS) return;
    const ax = grid[iA], ay = grid[iA + 1], az = grid[iA + 2];
    const bx = grid[iB], by = grid[iB + 1], bz = grid[iB + 2];
    const cx = grid[iC], cy = grid[iC + 1], cz = grid[iC + 2];

    if (
      Math.abs(ax) > L || Math.abs(ay) > L || Math.abs(az) > L ||
      Math.abs(bx) > L || Math.abs(by) > L || Math.abs(bz) > L ||
      Math.abs(cx) > L || Math.abs(cy) > L || Math.abs(cz) > L
    ) return;

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    for (const [px, py, pz] of [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]) {
      const o = ptr * 3;
      target.pos[o] = px; target.pos[o + 1] = py; target.pos[o + 2] = pz;
      target.norm[o] = nx; target.norm[o + 1] = ny; target.norm[o + 2] = nz;
      ptr++;
    }
  };

  for (let i = 0; i < GHOST_U; i++) {
    for (let j = 0; j < GHOST_V; j++) {
      const a = (i * stride + j) * 3;
      const b = ((i + 1) * stride + j) * 3;
      const c = ((i + 1) * stride + (j + 1)) * 3;
      const d = (i * stride + (j + 1)) * 3;
      pushTri(a, b, d);
      pushTri(b, c, d);
    }
  }

  target.geo.setDrawRange(0, ptr);
  target.geo.attributes.position.needsUpdate = true;
  target.geo.attributes.normal.needsUpdate = true;
}