import 'mathlive';

export interface LagrangeMathField extends HTMLElement {
  value: string;
  mathVirtualKeyboardPolicy: 'auto' | 'manual' | 'sandboxed';
  getValue(format?: 'ascii-math' | 'latex' | 'plain-text'): string;
}

export function normalizarAsciiMath(raw: string): string {
  return raw
    .replace(/\\cdot|\\times/g, '*')
    .replace(/\\left|\\right/g, '')
    .replace(/\\pi/g, 'pi')
    .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
    .replace(/\s+/g, ' ')
    .trim();
}

export function configurarMathField(
  el: HTMLElement | null,
  initialValue: string,
  onEnter?: () => void
): LagrangeMathField {
  const mf = el as LagrangeMathField;
  mf.value = initialValue;
  mf.mathVirtualKeyboardPolicy = 'manual';

  if (onEnter) {
    mf.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        onEnter();
      }
    });
  }

  return mf;
}

export function leerExpresionMathField(mf: LagrangeMathField): {
  ascii: string;
  latex: string;
} {
  const rawAscii = mf.getValue('ascii-math') || mf.value;
  return {
    ascii: normalizarAsciiMath(rawAscii),
    latex: mf.getValue('latex') || mf.value
  };
}