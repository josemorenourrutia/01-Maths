import nerdamer, { type NerdamerExpression } from 'nerdamer';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import 'mathlive';

export function latexANerdamer(latexStr: string): string {
  const preLimpio = latexStr
    .replace(/\\left/g, '')
    .replace(/\\right/g, '')
    .replace(/\\mathrm\{([^}]+)\}/g, '$1')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\,/g, '')
    .replace(/\\ /g, '');

  let expr = nerdamer.convertFromLaTeX(preLimpio).toString();
  // Separa productos implícitos de variables (ej. xyz -> x*y*z) sin tocar funciones (exp, sin, cos...)
  expr = expr.replace(/\b[xyz]{2,}\b/g, (match) => match.split('').join('*'));
  return expr;
}

export function renderLatex(
  tex: string,
  container: HTMLElement | null,
  displayMode = true
): void {
  if (!container) return;
  katex.render(tex, container, { displayMode, throwOnError: false });
}

export function exprToTeX(expr: NerdamerExpression): string {
  return expr
    .toTeX()
    .replace(/\\cdot\s*/g, ' ')
    .replace(/lambda1/g, '\\lambda_1')
    .replace(/lambda2/g, '\\lambda_2');
}

export { nerdamer };