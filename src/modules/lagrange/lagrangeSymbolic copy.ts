type ExprNode =
  | { type: 'num'; val: number }
  | { type: 'var'; name: string }
  | { type: 'neg'; arg: ExprNode }
  | { type: 'add'; left: ExprNode; right: ExprNode }
  | { type: 'sub'; left: ExprNode; right: ExprNode }
  | { type: 'mul'; left: ExprNode; right: ExprNode }
  | { type: 'div'; left: ExprNode; right: ExprNode }
  | { type: 'pow'; base: ExprNode; exp: ExprNode }
  | { type: 'call'; fn: string; arg: ExprNode };

type Token =
  | { type: 'num'; val: number }
  | { type: 'id'; val: string }
  | { type: 'op'; val: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(raw: string): Token[] {
  const s = raw
    .replace(/\*\*/g, '^')
    .replace(/(\d)([a-zA-Z(])/g, '$1*$2')
    .replace(/\)(\d|[a-zA-Z(])/g, ')*$1')
    .replace(/\b(x|y|z)\s*(x|y|z)\b/g, '$1*$2')
    .replace(/\bxy\b/g, 'x*y')
    .replace(/\bxz\b/g, 'x*z')
    .replace(/\byz\b/g, 'y*z')
    .replace(/\bxyz\b/g, 'x*y*z');

  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = '';
      while (i < s.length && /[\d.]/.test(s[i])) {
        numStr += s[i++];
      }
      tokens.push({ type: 'num', val: parseFloat(numStr) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) {
        id += s[i++];
      }
      tokens.push({ type: 'id', val: id });
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    i++;
  }
  return tokens;
}

function parseExpr(raw: string): ExprNode | null {
  try {
    const parts = raw.split('=');
    const clean = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : raw;
    const tokens = tokenize(clean);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseAddSub = (): ExprNode => {
      let node = parseMulDiv();
      while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[+-]$/)) {
        const op = (consume() as { val: string }).val;
        const right = parseMulDiv();
        node = { type: op === '+' ? 'add' : 'sub', left: node, right };
      }
      return node;
    };

    const parseMulDiv = (): ExprNode => {
      let node = parsePow();
      while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[*/]$/)) {
        const op = (consume() as { val: string }).val;
        const right = parsePow();
        node = { type: op === '*' ? 'mul' : 'div', left: node, right };
      }
      return node;
    };

    const parsePow = (): ExprNode => {
      const base = parseUnary();
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '^') {
        consume();
        const exp = parsePow();
        return { type: 'pow', base, exp };
      }
      return base;
    };

    const parseUnary = (): ExprNode => {
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '-') {
        consume();
        return { type: 'neg', arg: parseUnary() };
      }
      if (peek()?.type === 'op' && (peek() as { val: string }).val === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    };

    const parsePrimary = (): ExprNode => {
      const tok = consume();
      if (!tok) return { type: 'num', val: 0 };
      if (tok.type === 'num') return { type: 'num', val: tok.val };
      if (tok.type === 'lparen') {
        const inner = parseAddSub();
        if (peek()?.type === 'rparen') consume();
        return inner;
      }
      if (tok.type === 'id') {
        if (peek()?.type === 'lparen') {
          consume();
          const arg = parseAddSub();
          if (peek()?.type === 'rparen') consume();
          return { type: 'call', fn: tok.val, arg };
        }
        return { type: 'var', name: tok.val };
      }
      return { type: 'num', val: 0 };
    };

    return parseAddSub();
  } catch {
    return null;
  }
}

const isZero = (n: ExprNode) => n.type === 'num' && Math.abs(n.val) < 1e-12;
const isOne = (n: ExprNode) => n.type === 'num' && Math.abs(n.val - 1) < 1e-12;
const num = (val: number): ExprNode => ({ type: 'num', val });

function simplify(n: ExprNode): ExprNode {
  switch (n.type) {
    case 'neg': {
      const a = simplify(n.arg);
      if (a.type === 'num') return num(-a.val);
      if (a.type === 'neg') return a.arg;
      return { type: 'neg', arg: a };
    }
    case 'add': {
      const l = simplify(n.left);
      const r = simplify(n.right);
      if (isZero(l)) return r;
      if (isZero(r)) return l;
      if (l.type === 'num' && r.type === 'num') return num(l.val + r.val);
      if (r.type === 'neg') return simplify({ type: 'sub', left: l, right: r.arg });
      return { type: 'add', left: l, right: r };
    }
    case 'sub': {
      const l = simplify(n.left);
      const r = simplify(n.right);
      if (isZero(r)) return l;
      if (isZero(l)) return simplify({ type: 'neg', arg: r });
      if (l.type === 'num' && r.type === 'num') return num(l.val - r.val);
      if (r.type === 'neg') return simplify({ type: 'add', left: l, right: r.arg });
      return { type: 'sub', left: l, right: r };
    }
    case 'mul': {
      const l = simplify(n.left);
      const r = simplify(n.right);
      if (isZero(l) || isZero(r)) return num(0);
      if (isOne(l)) return r;
      if (isOne(r)) return l;
      if (l.type === 'num' && r.type === 'num') return num(l.val * r.val);
      if (l.type === 'num' && r.type === 'mul' && r.left.type === 'num') {
        return simplify({ type: 'mul', left: num(l.val * r.left.val), right: r.right });
      }
      if (r.type === 'num' && l.type !== 'num') {
        return simplify({ type: 'mul', left: r, right: l });
      }
      return { type: 'mul', left: l, right: r };
    }
    case 'div': {
      const l = simplify(n.left);
      const r = simplify(n.right);
      if (isZero(l)) return num(0);
      if (isOne(r)) return l;
      if (l.type === 'num' && r.type === 'num' && Math.abs(r.val) > 1e-12) {
        return num(l.val / r.val);
      }
      return { type: 'div', left: l, right: r };
    }
    case 'pow': {
      const b = simplify(n.base);
      const e = simplify(n.exp);
      if (isZero(e)) return num(1);
      if (isOne(e)) return b;
      if (b.type === 'num' && e.type === 'num') return num(Math.pow(b.val, e.val));
      return { type: 'pow', base: b, exp: e };
    }
    case 'call':
      return { type: 'call', fn: n.fn, arg: simplify(n.arg) };
    default:
      return n;
  }
}

function diffNode(n: ExprNode, v: string): ExprNode {
  switch (n.type) {
    case 'num':
      return num(0);
    case 'var':
      return num(n.name === v ? 1 : 0);
    case 'neg':
      return { type: 'neg', arg: diffNode(n.arg, v) };
    case 'add':
      return { type: 'add', left: diffNode(n.left, v), right: diffNode(n.right, v) };
    case 'sub':
      return { type: 'sub', left: diffNode(n.left, v), right: diffNode(n.right, v) };
    case 'mul':
      return {
        type: 'add',
        left: { type: 'mul', left: diffNode(n.left, v), right: n.right },
        right: { type: 'mul', left: n.left, right: diffNode(n.right, v) }
      };
    case 'div':
      if (n.right.type === 'num') {
        return { type: 'div', left: diffNode(n.left, v), right: n.right };
      }
      return {
        type: 'div',
        left: {
          type: 'sub',
          left: { type: 'mul', left: diffNode(n.left, v), right: n.right },
          right: { type: 'mul', left: n.left, right: diffNode(n.right, v) }
        },
        right: { type: 'pow', base: n.right, exp: num(2) }
      };
    case 'pow':
      if (n.exp.type === 'num') {
        const k = n.exp.val;
        return {
          type: 'mul',
          left: {
            type: 'mul',
            left: num(k),
            right: { type: 'pow', base: n.base, exp: num(k - 1) }
          },
          right: diffNode(n.base, v)
        };
      }
      return num(0);
    case 'call': {
      const du = diffNode(n.arg, v);
      let outer: ExprNode = num(0);
      if (n.fn === 'sin') outer = { type: 'call', fn: 'cos', arg: n.arg };
      else if (n.fn === 'cos') outer = { type: 'neg', arg: { type: 'call', fn: 'sin', arg: n.arg } };
      else if (n.fn === 'exp') outer = { type: 'call', fn: 'exp', arg: n.arg };
      else if (n.fn === 'log') outer = { type: 'div', left: num(1), right: n.arg };
      else if (n.fn === 'sqrt') {
        outer = {
          type: 'div',
          left: num(1),
          right: { type: 'mul', left: num(2), right: { type: 'call', fn: 'sqrt', arg: n.arg } }
        };
      }
      return { type: 'mul', left: outer, right: du };
    }
  }
}

function fmtNum(v: number): string {
  if (Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
  return Number(v.toFixed(3)).toString();
}

function toLatex(n: ExprNode, parentPrec = 0): string {
  switch (n.type) {
    case 'num':
      return fmtNum(n.val);
    case 'var':
      return n.name === 'pi' || n.name === 'PI' ? '\\pi' : n.name;
    case 'neg': {
      const s = `-${toLatex(n.arg, 3)}`;
      return parentPrec > 2 ? `(${s})` : s;
    }
    case 'add': {
      const s = `${toLatex(n.left, 1)} + ${toLatex(n.right, 1)}`;
      return parentPrec > 1 ? `(${s})` : s;
    }
    case 'sub': {
      const s = `${toLatex(n.left, 1)} - ${toLatex(n.right, 2)}`;
      return parentPrec > 1 ? `(${s})` : s;
    }
    case 'mul': {
      const lStr = toLatex(n.left, 2);
      const rStr = toLatex(n.right, 2);
      const sep = n.left.type === 'num' && n.right.type !== 'num' ? '' : ' \\cdot ';
      const s = `${lStr}${sep}${rStr}`;
      return parentPrec > 2 ? `(${s})` : s;
    }
    case 'div':
      return `\\frac{${toLatex(n.left, 0)}}{${toLatex(n.right, 0)}}`;
    case 'pow':
      return `{${toLatex(n.base, 4)}}^{${toLatex(n.exp, 0)}}`;
    case 'call':
      return `\\${n.fn}\\left(${toLatex(n.arg, 0)}\\right)`;
  }
}

export function gradienteSimbolico2D(rawExpr: string): {
  dfx: string;
  dfy: string;
  latexGrad: string;
} {
  const ast = parseExpr(rawExpr);
  if (!ast) {
    return {
      dfx: '\\partial_x',
      dfy: '\\partial_y',
      latexGrad: '\\left(\\frac{\\partial}{\\partial x},\\; \\frac{\\partial}{\\partial y}\\right)'
    };
  }
  const dx = simplify(diffNode(ast, 'x'));
  const dy = simplify(diffNode(ast, 'y'));
  const dfx = toLatex(dx);
  const dfy = toLatex(dy);
  return {
    dfx,
    dfy,
    latexGrad: `\\left(${dfx},\\; ${dfy}\\right)`
  };
}

export function gradienteSimbolico3D(rawExpr: string): {
  dfx: string;
  dfy: string;
  dfz: string;
  latexGrad: string;
} {
  const ast = parseExpr(rawExpr);
  if (!ast) {
    return {
      dfx: '\\partial_x',
      dfy: '\\partial_y',
      dfz: '\\partial_z',
      latexGrad: '\\left(\\partial_x,\\; \\partial_y,\\; \\partial_z\\right)'
    };
  }
  const dx = simplify(diffNode(ast, 'x'));
  const dy = simplify(diffNode(ast, 'y'));
  const dz = simplify(diffNode(ast, 'z'));
  const dfx = toLatex(dx);
  const dfy = toLatex(dy);
  const dfz = toLatex(dz);
  return {
    dfx,
    dfy,
    dfz,
    latexGrad: `\\left(${dfx},\\; ${dfy},\\; ${dfz}\\right)`
  };
}