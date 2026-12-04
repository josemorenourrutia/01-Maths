export type OperacionCSG = 'union' | 'interseccion' | 'diferencia' | 'smooth';
export type PrimitivaImplicita =
  | 'esfera'
  | 'cilindro_z'
  | 'cilindro_x'
  | 'cubo_suave'
  | 'toro'
  | 'paraboloide';

export type Pt3 = [number, number, number];

export interface Module9State {
  operacion: OperacionCSG;
  s1Tipo: PrimitivaImplicita;
  s2Tipo: PrimitivaImplicita;
  r1: number;
  r2: number;
  smoothK: number;
  tx: number;
  ty: number;
  tz: number;
  mostrarSolido: boolean;
  mostrarGhostS1: boolean;
  mostrarGhostS2: boolean;
  mostrarWireframe: boolean;
  mostrarAristaCorte: boolean;
  mostrarGizmo: boolean;
}

export interface CsgInfoUI {
  titulo: string;
  detalle: string;
  latexOp: string;
  latexF1: string;
  latexF2: string;
  color: string;
}

export interface ImplicitEvaluator {
  evalF1: (x: number, y: number, z: number) => number;
  evalF2: (x: number, y: number, z: number) => number;
  combinarCSG: (f1: number, f2: number) => number;
  evalNormalSuperficie: (
    x: number,
    y: number,
    z: number,
    surfId: 0 | 1 | 2,
    eps: number,
    boxLimit: number
  ) => Pt3;
  proyectarSobreInterseccion: (p: Pt3, eps: number, maxStep: number) => Pt3;
  proyectarSobreRamaPropia: (p: Pt3, eps: number, boxLimit: number, maxStep: number) => Pt3;
  proyectarSobrePuntoCritico: (p: Pt3, eps: number, maxStep: number) => Pt3;
}

export const DOMAIN_MAX = 3.8;
export const MAX_N = 72;
export const MAX_TRIS = 1_500_000;

export const toThree = (p: Pt3): Pt3 => [p[0], p[2], -p[1]];
export const fromThreePt = (p: Pt3): Pt3 => [p[0], -p[2], p[1]];