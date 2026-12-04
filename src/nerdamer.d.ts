declare module 'mathlive';

declare module 'nerdamer' {
  export interface NerdamerExpression {
    toString(): string;
    toTeX(): string;
    buildFunction(vars: string[]): (...args: number[]) => number;
  }

  interface NerdamerStatic {
    (expr: string): NerdamerExpression;
    convertFromLaTeX(latex: string): NerdamerExpression;
    diff(expr: string | NerdamerExpression, variable: string): NerdamerExpression;
  }

  const nerdamer: NerdamerStatic;
  export default nerdamer;
}