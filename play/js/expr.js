/* 小表达式语言：四则、幂、比较、逻辑、if/min/max/exp/log/step/pulse/ramp/smooth/delay/lookup 等。
 * 自己写的递归下降解析器 + 闭包求值，不用 eval / new Function。
 *
 *   Expr.parse(src)            -> AST（出错抛 {message, pos}）
 *   Expr.names(ast)            -> 引用到的标识符（去重，不含函数名）
 *   Expr.calls(ast)            -> 所有函数调用 [{name, args(ast[]), node}]
 *   Expr.compile(ast, env)     -> function(ctx) -> number
 *       env.get(name)          -> function(ctx) 读取变量；返回 undefined 表示未知变量（抛错）
 *       env.func(name, argFns, node, argAsts) -> function(ctx) 或 undefined（undefined 时用内置函数）
 *   Expr.format(ast)           -> 规范化回字符串
 *   ctx: {v: {id: value}, t: time, dt: step, n: step index}
 */
(function (root) {
  'use strict';

  var KEYWORDS = { and: '&&', or: '||', not: '!' };

  function tokenize(src) {
    var toks = [], i = 0, n = src.length;
    var reNum = /^(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/;
    var reId = /^[A-Za-z_À-￿][A-Za-z0-9_À-￿]*/;
    while (i < n) {
      var c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '　') { i++; continue; }
      var uni = { '≤': '<=', '≥': '>=', '≠': '!=', '×': '*', '÷': '/', '−': '-', '（': '(', '）': ')', '，': ',' };
      if (uni[c]) { toks.push({ t: 'op', v: uni[c], pos: i }); i++; continue; }
      var rest = src.slice(i), m;
      if ((m = reNum.exec(rest))) { toks.push({ t: 'num', v: parseFloat(m[0]), pos: i }); i += m[0].length; continue; }
      if ((m = reId.exec(rest))) {
        var w = m[0];
        if (KEYWORDS[w]) toks.push({ t: 'op', v: KEYWORDS[w], pos: i });
        else toks.push({ t: 'id', v: w, pos: i });
        i += w.length; continue;
      }
      var two = rest.slice(0, 2);
      if (two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '&&' || two === '||' || two === '**') {
        toks.push({ t: 'op', v: two === '**' ? '^' : two, pos: i }); i += 2; continue;
      }
      if ('+-*/^(),<>=!'.indexOf(c) >= 0) { toks.push({ t: 'op', v: c === '=' ? '==' : c, pos: i }); i++; continue; }
      throw { message: '看不懂的字符「' + c + '」', pos: i };
    }
    toks.push({ t: 'end', pos: n });
    return toks;
  }

  function parse(src) {
    if (typeof src === 'number') return { k: 'num', v: src };
    src = String(src == null ? '' : src);
    if (!src.trim()) throw { message: '方程是空的', pos: 0 };
    var toks = tokenize(src), p = 0;
    function peek() { return toks[p]; }
    function isOp(v) { return toks[p].t === 'op' && toks[p].v === v; }
    function expect(v) { if (!isOp(v)) throw { message: '这里应该是「' + v + '」', pos: toks[p].pos }; p++; }

    function parseOr() {
      var a = parseAnd();
      while (isOp('||')) { p++; a = { k: 'bin', op: '||', a: a, b: parseAnd() }; }
      return a;
    }
    function parseAnd() {
      var a = parseNot();
      while (isOp('&&')) { p++; a = { k: 'bin', op: '&&', a: a, b: parseNot() }; }
      return a;
    }
    function parseNot() {
      if (isOp('!')) { p++; return { k: 'un', op: '!', a: parseNot() }; }
      return parseCmp();
    }
    function parseCmp() {
      var a = parseAdd();
      while (toks[p].t === 'op' && ['<', '<=', '>', '>=', '==', '!='].indexOf(toks[p].v) >= 0) {
        var op = toks[p].v; p++;
        a = { k: 'bin', op: op, a: a, b: parseAdd() };
      }
      return a;
    }
    function parseAdd() {
      var a = parseMul();
      while (isOp('+') || isOp('-')) { var op = toks[p].v; p++; a = { k: 'bin', op: op, a: a, b: parseMul() }; }
      return a;
    }
    function parseMul() {
      var a = parseUnary();
      while (isOp('*') || isOp('/')) { var op = toks[p].v; p++; a = { k: 'bin', op: op, a: a, b: parseUnary() }; }
      return a;
    }
    function parseUnary() {
      if (isOp('-')) { p++; return { k: 'un', op: '-', a: parseUnary() }; }
      if (isOp('+')) { p++; return parseUnary(); }
      return parsePow();
    }
    function parsePow() {
      var a = parsePrimary();
      if (isOp('^')) { p++; return { k: 'bin', op: '^', a: a, b: parseUnary() }; }   // 右结合：2^3^2 = 2^(3^2)
      return a;
    }
    function parsePrimary() {
      var tk = peek();
      if (tk.t === 'num') { p++; return { k: 'num', v: tk.v }; }
      if (tk.t === 'id') {
        p++;
        if (isOp('(')) {
          p++;
          var args = [];
          if (!isOp(')')) {
            args.push(parseOr());
            while (isOp(',')) { p++; args.push(parseOr()); }
          }
          expect(')');
          return { k: 'call', name: tk.v, args: args, pos: tk.pos };
        }
        return { k: 'id', name: tk.v, pos: tk.pos };
      }
      if (isOp('(')) { p++; var e = parseOr(); expect(')'); return e; }
      if (tk.t === 'end') throw { message: '方程没写完', pos: tk.pos };
      throw { message: '这里不该出现「' + tk.v + '」', pos: tk.pos };
    }
    var ast = parseOr();
    if (toks[p].t !== 'end') throw { message: '多余的「' + toks[p].v + '」', pos: toks[p].pos };
    return ast;
  }

  function walk(ast, fn) {
    fn(ast);
    if (ast.k === 'bin') { walk(ast.a, fn); walk(ast.b, fn); }
    else if (ast.k === 'un') walk(ast.a, fn);
    else if (ast.k === 'call') ast.args.forEach(function (a) { walk(a, fn); });
  }

  function names(ast) {
    var out = [], seen = {};
    walk(ast, function (n) { if (n.k === 'id' && !seen[n.name]) { seen[n.name] = 1; out.push(n.name); } });
    return out;
  }

  function calls(ast) {
    var out = [];
    walk(ast, function (n) { if (n.k === 'call') out.push({ name: n.name, args: n.args, node: n }); });
    return out;
  }

  // 内置函数：不依赖状态的
  var CONST = { pi: Math.PI, e: Math.E, inf: Infinity };
  var PURE = {
    abs: Math.abs, exp: Math.exp, sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, tanh: Math.tanh,
    ln: Math.log, log: Math.log, log10: Math.log10, log2: Math.log2,
    min: Math.min, max: Math.max, pow: Math.pow, mod: function (a, b) { return a - Math.floor(a / b) * b; },
    sign: Math.sign,
    clip: function (x, lo, hi) { return Math.min(hi, Math.max(lo, x)); },
    sigmoid: function (x) { return 1 / (1 + Math.exp(-Math.min(60, Math.max(-60, x)))); },
    logistic: function (x) { return 1 / (1 + Math.exp(-Math.min(60, Math.max(-60, x)))); },
  };
  var ARITY = { abs: 1, exp: 1, sqrt: 1, floor: 1, ceil: 1, round: 1, sin: 1, cos: 1, tan: 1, atan: 1, tanh: 1, ln: 1, log: 1,
                log10: 1, log2: 1, pow: 2, mod: 2, sign: 1, clip: 3, sigmoid: 1, logistic: 1, 'if': 3, step: 2, pulse: 2,
                ramp: 3, smooth: [2, 3], delay1: [2, 3], delay3: [2, 3], delayn: [3, 4], delayfixed: [2, 3], lookup: 2 };
  var STATEFUL = { smooth: 1, delay1: 1, delay3: 1, delayn: 1, delayfixed: 1 };
  var TIMEFN = {
    step: function (ctx, h, start) { return ctx.t >= start - 1e-12 ? h : 0; },
    pulse: function (ctx, start, width) { return (ctx.t >= start - 1e-12 && ctx.t < start + width - 1e-12) ? 1 : 0; },
    ramp: function (ctx, slope, start, end) { var t = ctx.t; if (t <= start) return 0; return slope * (Math.min(t, end) - start); },
  };

  function checkArity(name, n, pos) {
    var a = ARITY[name];
    if (a == null) return;
    var ok = Array.isArray(a) ? a.indexOf(n) >= 0 : a === n || (name === 'min' || name === 'max');
    if (name === 'min' || name === 'max') ok = n >= 1;
    if (!ok) throw { message: '函数 ' + name + ' 的参数个数不对（给了 ' + n + ' 个）', pos: pos };
  }

  function compile(ast, env) {
    env = env || {};
    function c(n) {
      switch (n.k) {
        case 'num': { var v = n.v; return function () { return v; }; }
        case 'id': {
          if (n.name === 'time' || n.name === 't' && !(env.get && env.get('t'))) return function (ctx) { return ctx.t; };
          if (n.name === 'dt' && !(env.get && env.get('dt'))) return function (ctx) { return ctx.dt; };
          var g = env.get ? env.get(n.name) : undefined;
          if (g) return g;
          if (CONST.hasOwnProperty(n.name)) { var cv = CONST[n.name]; return function () { return cv; }; }
          throw { message: '不认识的变量「' + n.name + '」', pos: n.pos };
        }
        case 'un': {
          var a = c(n.a);
          if (n.op === '-') return function (ctx) { return -a(ctx); };
          return function (ctx) { return a(ctx) ? 0 : 1; };
        }
        case 'bin': {
          var x = c(n.a), y = c(n.b);
          switch (n.op) {
            case '+': return function (ctx) { return x(ctx) + y(ctx); };
            case '-': return function (ctx) { return x(ctx) - y(ctx); };
            case '*': return function (ctx) { return x(ctx) * y(ctx); };
            case '/': return function (ctx) { return x(ctx) / y(ctx); };
            case '^': return function (ctx) { return Math.pow(x(ctx), y(ctx)); };
            case '<': return function (ctx) { return x(ctx) < y(ctx) ? 1 : 0; };
            case '<=': return function (ctx) { return x(ctx) <= y(ctx) ? 1 : 0; };
            case '>': return function (ctx) { return x(ctx) > y(ctx) ? 1 : 0; };
            case '>=': return function (ctx) { return x(ctx) >= y(ctx) ? 1 : 0; };
            case '==': return function (ctx) { return x(ctx) === y(ctx) ? 1 : 0; };
            case '!=': return function (ctx) { return x(ctx) !== y(ctx) ? 1 : 0; };
            case '&&': return function (ctx) { return (x(ctx) && y(ctx)) ? 1 : 0; };
            case '||': return function (ctx) { return (x(ctx) || y(ctx)) ? 1 : 0; };
          }
          throw { message: '未知运算符 ' + n.op, pos: 0 };
        }
        case 'call': {
          var name = n.name;
          checkArity(name, n.args.length, n.pos);
          var argFns = n.args.map(function (a, i) { return (name === 'lookup' && i === 0 && a.k === 'id') ? function () { return NaN; } : c(a); });
          if (env.func) { var f = env.func(name, argFns, n, n.args); if (f) return f; }
          if (STATEFUL[name]) throw { message: '函数 ' + name + ' 只能用在模型方程里', pos: n.pos };
          if (name === 'if') {
            var cond = argFns[0], ta = argFns[1], fb = argFns[2];
            return function (ctx) { return cond(ctx) ? ta(ctx) : fb(ctx); };
          }
          if (TIMEFN[name]) {
            var tf = TIMEFN[name];
            return function (ctx) { return tf.apply(null, [ctx].concat(argFns.map(function (g) { return g(ctx); }))); };
          }
          var pf = PURE[name];
          if (!pf) throw { message: '不认识的函数「' + name + '」', pos: n.pos };
          if (argFns.length === 1) { var a1 = argFns[0]; return function (ctx) { return pf(a1(ctx)); }; }
          if (argFns.length === 2) { var b1 = argFns[0], b2 = argFns[1]; return function (ctx) { return pf(b1(ctx), b2(ctx)); }; }
          return function (ctx) { return pf.apply(null, argFns.map(function (g) { return g(ctx); })); };
        }
      }
      throw { message: '内部错误：未知节点 ' + n.k, pos: 0 };
    }
    return c(ast);
  }

  var PREC = { '||': 1, '&&': 2, '<': 4, '<=': 4, '>': 4, '>=': 4, '==': 4, '!=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '^': 8 };
  function format(n, parentPrec) {
    parentPrec = parentPrec || 0;
    var s;
    switch (n.k) {
      case 'num': s = String(n.v); break;
      case 'id': s = n.name; break;
      case 'un': s = (n.op === '-' ? '-' : '!') + format(n.a, 7); break;
      case 'bin': {
        var pr = PREC[n.op];
        s = format(n.a, pr) + ' ' + n.op + ' ' + format(n.b, n.op === '^' ? pr - 1 : pr + 1);
        if (pr < parentPrec) s = '(' + s + ')';
        break;
      }
      case 'call': s = n.name + '(' + n.args.map(function (a) { return format(a, 0); }).join(', ') + ')'; break;
    }
    return s;
  }

  root.Expr = { parse: parse, names: names, calls: calls, compile: compile, format: format, walk: walk,
                STATEFUL: STATEFUL, PURE: PURE, CONST: CONST, TIMEFN: TIMEFN,
                FUNCTION_LIST: ['+ - * / ^', 'min max abs exp ln log10 sqrt pow', 'if(条件, 是, 否)', '比较 < <= > >= == !=，and or not',
                                'step(高度, 起始时刻)', 'pulse(起始, 宽度)', 'ramp(斜率, 起始, 结束)', 'clip(x, 下限, 上限)', 'sigmoid(x)',
                                'smooth(x, τ[, 初值])', 'delay1(x, τ[, 初值])', 'delay3(x, τ[, 初值])', 'delayn(x, τ, n[, 初值])',
                                'delayfixed(x, 延迟[, 初值])', 'lookup(表名, x) 或 表名(x)', 'time（当前时刻）, dt（步长）'] };
})(typeof window !== 'undefined' ? window : this);
