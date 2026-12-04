export type MathPoint3D = [number, number, number];
export type Vector3D = [number, number, number];
export type Matrix3x3 = [
  [number, number, number],
  [number, number, number],
  [number, number, number]
];
export type MatrixNxN = number[][];

export type ScalarField3D = (x: number, y: number, z: number) => number;
export type VectorField3D = (x: number, y: number, z: number) => Vector3D;

export type CriticalNature = 'max' | 'min' | 'saddle';

export interface CriticalPointBase {
  x: number;
  y: number;
  z: number;
  nature: CriticalNature;
  label: string;
  colorHex: number;
  detHB: number;
}