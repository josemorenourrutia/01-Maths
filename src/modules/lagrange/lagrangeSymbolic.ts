import nerdamer from 'nerdamer';

function prepararExpresion(raw: string): string {
  const parts = raw.split('=');
  const expr = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : raw;
  return expr.replace(/\*\*/g, '^').trim();
}

function limpiarFraccionesLargas(tex: string, maxDigitos = 4, decimales = 3): string {
  // 1. Convierte \frac{123456}{789012} en decimal si numerador o denominador exceden maxDigitos
  let limpio = tex.replace(/\\frac\{(\d+)\}\{(\d+)\}/g, (match, numStr, denStr) => {
    if (numStr.length > maxDigitos || denStr.length > maxDigitos) {
      const val = Number(numStr) / Number(denStr);
      return Number.isFinite(val) ? Number(val.toFixed(decimales)).toString() : match;
    }
    return match;
  });

  // 2. También limpia enteros sueltos con demasiados dígitos (por ejemplo coeficientes expandidos)
  limpio = limpio.replace(/\b\d{6,}\b/g, (numStr) => {
    const val = Number(numStr);
    return Number.isFinite(val) ? val.toExponential(2) : numStr;
  });

  return limpio;
}

export function expresionALatex(rawExpr: string): string {
  try {
    const parts = rawExpr.split('=');
    if (parts.length === 2) {
      const lhs = limpiarFraccionesLargas(nerdamer(parts[0].replace(/\*\*/g, '^')).toTeX());
      const rhs = limpiarFraccionesLargas(nerdamer(parts[1].replace(/\*\*/g, '^')).toTeX());
      return `${lhs} = ${rhs}`;
    }
    return limpiarFraccionesLargas(nerdamer(rawExpr.replace(/\*\*/g, '^')).toTeX());
  } catch {
    return rawExpr;
  }
}

export function gradienteSimbolico2D(rawExpr: string): {
  dfx: string;
  dfy: string;
  latexGrad: string;
} {
  try {
    const expr = prepararExpresion(rawExpr);
    const dfx = limpiarFraccionesLargas(nerdamer(`simplify(diff(${expr}, x))`).toTeX());
    const dfy = limpiarFraccionesLargas(nerdamer(`simplify(diff(${expr}, y))`).toTeX());

    return {
      dfx,
      dfy,
      latexGrad: `\\left(${dfx},\\; ${dfy}\\right)`
    };
  } catch {
    return {
      dfx: '\\partial_x',
      dfy: '\\partial_y',
      latexGrad: '\\left(\\frac{\\partial}{\\partial x},\\; \\frac{\\partial}{\\partial y}\\right)'
    };
  }
}

export function gradienteSimbolico3D(rawExpr: string): {
  dfx: string;
  dfy: string;
  dfz: string;
  latexGrad: string;
} {
  try {
    const expr = prepararExpresion(rawExpr);
    const dfx = limpiarFraccionesLargas(nerdamer(`simplify(diff(${expr}, x))`).toTeX());
    const dfy = limpiarFraccionesLargas(nerdamer(`simplify(diff(${expr}, y))`).toTeX());
    const dfz = limpiarFraccionesLargas(nerdamer(`simplify(diff(${expr}, z))`).toTeX());

    return {
      dfx,
      dfy,
      dfz,
      latexGrad: `\\left(${dfx},\\; ${dfy},\\; ${dfz}\\right)`
    };
  } catch {
    return {
      dfx: '\\partial_x',
      dfy: '\\partial_y',
      dfz: '\\partial_z',
      latexGrad: '\\left(\\partial_x,\\; \\partial_y,\\; \\partial_z\\right)'
    };
  }
}