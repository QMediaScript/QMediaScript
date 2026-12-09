/**
 * QPS Runtime v3.1 (Quail Play & Script)
 * Canales soportados:
 *   Multimedia: (call:video), (call:audio), (call:image)
 *   Interfaz:   (call:html), (call:css), (call:cdn), (call:favicon), (call:vectorials)
 *   Código/Red: (call:js), (call:wasm), (call:other), (call:api), (call:math)
 */

const TokenType = {
  LPAREN: 'LPAREN', RPAREN: 'RPAREN',
  LBRACE: 'LBRACE', RBRACE: 'RBRACE',
  COLON: 'COLON', DOT: 'DOT', EQUALS: 'EQUALS',
  COMMA: 'COMMA', SEMI: 'SEMI',
  OP: 'OP',
  NUMBER: 'NUMBER', TIME: 'TIME', STRING: 'STRING',
  BOOL: 'BOOL', IDENT: 'IDENT',
  EOF: 'EOF'
};

class Lexer {
  constructor(source) {
    this.src = source;
    this.pos = 0;
    this.line = 1;
  }

  tokenize() {
    const tokens = [];
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];

      if (ch === ' ' || ch === '\t' || ch === '\r') {
        this.pos++;
        continue;
      }
      if (ch === '\n') {
        tokens.push({ type: TokenType.SEMI, value: '\n', line: this.line });
        this.line++;
        this.pos++;
        continue;
      }

      // Comentarios (# o //)
      if (ch === '#' || (ch === '/' && this.src[this.pos + 1] === '/')) {
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') this.pos++;
        continue;
      }

      const singles = {
        '(': TokenType.LPAREN, ')': TokenType.RPAREN,
        '{': TokenType.LBRACE, '}': TokenType.RBRACE,
        ':': TokenType.COLON,  '.': TokenType.DOT,
        ',': TokenType.COMMA,  ';': TokenType.SEMI
      };
      if (singles[ch]) {
        tokens.push({ type: singles[ch], value: ch, line: this.line });
        this.pos++;
        continue;
      }

      if ('=!<>+-*/%'.includes(ch)) {
        const two = this.src.slice(this.pos, this.pos + 2);
        if (['==', '!=', '<=', '>=', '**'].includes(two)) {
          tokens.push({ type: TokenType.OP, value: two, line: this.line });
          this.pos += 2;
        } else if (ch === '=') {
          tokens.push({ type: TokenType.EQUALS, value: '=', line: this.line });
          this.pos++;
        } else {
          tokens.push({ type: TokenType.OP, value: ch, line: this.line });
          this.pos++;
        }
        continue;
      }

      // Cadenas: "...", '...' o multilínea `...`
      if (ch === '"' || ch === "'" || ch === '`') {
        const quote = ch;
        this.pos++;
        let str = '';
        while (this.pos < this.src.length && this.src[this.pos] !== quote) {
          if (this.src[this.pos] === '\\' && this.src[this.pos + 1] === quote) {
            this.pos++;
          }
          if (this.src[this.pos] === '\n') this.line++;
          str += this.src[this.pos++];
        }
        if (this.pos >= this.src.length) {
          throw new SyntaxError(`[Línea ${this.line}] Cadena sin cerrar`);
        }
        this.pos++;
        tokens.push({ type: TokenType.STRING, value: str, line: this.line });
        continue;
      }

      // Números y tiempos (500ms, 3s, 01:25)
      if (/[0-9]/.test(ch)) {
        let numStr = '';
        while (this.pos < this.src.length && /[0-9.:]/.test(this.src[this.pos])) {
          numStr += this.src[this.pos++];
        }
        if (this.src.slice(this.pos, this.pos + 2) === 'ms') {
          this.pos += 2;
          tokens.push({ type: TokenType.TIME, value: parseFloat(numStr) / 1000, line: this.line });
        } else if (this.src[this.pos] === 's') {
          this.pos++;
          tokens.push({ type: TokenType.TIME, value: parseFloat(numStr), line: this.line });
        } else if (numStr.includes(':')) {
          const p = numStr.split(':').map(Number);
          const secs = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
          tokens.push({ type: TokenType.TIME, value: secs, line: this.line });
        } else {
          tokens.push({ type: TokenType.NUMBER, value: parseFloat(numStr), line: this.line });
        }
        continue;
      }

      // Identificadores
      if (/[a-zA-Z_]/.test(ch)) {
        let ident = '';
        while (this.pos < this.src.length && /[a-zA-Z0-9_-]/.test(this.src[this.pos])) {
          ident += this.src[this.pos++];
        }
        if (ident === 'true' || ident === 'false') {
          tokens.push({ type: TokenType.BOOL, value: ident === 'true', line: this.line });
        } else {
          tokens.push({ type: TokenType.IDENT, value: ident, line: this.line });
        }
        continue;
      }

      throw new SyntaxError(`[Línea ${this.line}] Carácter inesperado: '${ch}'`);
    }

    tokens.push({ type: TokenType.EOF, value: null, line: this.line });
    return tokens;
  }
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.pos + offset] || { type: TokenType.EOF };
  }

  consume(type, msg) {
    const tok = this.peek();
    if (type && tok.type !== type) {
      throw new SyntaxError(`[Línea ${tok.line}] ${msg || `Se esperaba ${type}, llegó ${tok.type}`}`);
    }
    this.pos++;
    return tok;
  }

  skipSemis() {
    while (this.peek().type === TokenType.SEMI) this.pos++;
  }

  parseProgram() {
    const body = [];
    this.skipSemis();
    while (this.peek().type !== TokenType.EOF) {
      body.push(this.parseStatement());
      this.skipSemis();
    }
    return { type: 'Program', body };
  }

  parseBlock() {
    this.consume(TokenType.LBRACE, "Se esperaba '{'");
    const body = [];
    this.skipSemis();
    while (this.peek().type !== TokenType.RBRACE && this.peek().type !== TokenType.EOF) {
      body.push(this.parseStatement());
      this.skipSemis();
    }
    this.consume(TokenType.RBRACE, "Se esperaba '}'");
    return body;
  }

  parseStatement() {
    const tok = this.peek();

    // (call:tipo ["src"] [as alias])
    if (tok.type === TokenType.LPAREN && this.peek(1).value === 'call') {
      return this.parseCallExpression();
    }

    // ready for <estado>
    if (tok.type === TokenType.IDENT && tok.value === 'ready') {
      this.consume();
      if (this.peek().value === 'for') this.consume();
      const state = this.consume(TokenType.IDENT, "Se esperaba estado después de 'ready for'").value;
      return { type: 'ReadyStmt', state, line: tok.line };
    }

    // select <canal>
    if (tok.type === TokenType.IDENT && tok.value === 'select') {
      this.consume();
      const target = this.consume(TokenType.IDENT, "Se esperaba nombre de canal").value;
      return { type: 'SelectStmt', target, line: tok.line };
    }

    // wait <tiempo>
    if (tok.type === TokenType.IDENT && tok.value === 'wait') {
      this.consume();
      const duration = this.parseExpression();
      return { type: 'WaitStmt', duration, line: tok.line };
    }

    // let <var> = <expr>
    if (tok.type === TokenType.IDENT && tok.value === 'let') {
      this.consume();
      const name = this.consume(TokenType.IDENT, "Se esperaba nombre de variable").value;
      this.consume(TokenType.EQUALS, "Se esperaba '='");
      const value = this.parseExpression();
      return { type: 'VarDecl', name, value, line: tok.line };
    }

    // on <canal>.<evento> { ... }
    if (tok.type === TokenType.IDENT && tok.value === 'on') {
      this.consume();
      const target = this.consume(TokenType.IDENT, "Se esperaba canal en 'on'").value;
      this.consume(TokenType.DOT, "Se esperaba '.'");
      const event = this.consume(TokenType.IDENT, "Se esperaba evento").value;
      const body = this.parseBlock();
      return { type: 'EventListener', target, event, body, line: tok.line };
    }

    // bind("#selector", "click") { ... }
    if (tok.type === TokenType.IDENT && tok.value === 'bind') {
      this.consume();
      this.consume(TokenType.LPAREN, "Se esperaba '('");
      const selector = this.parseExpression();
      this.consume(TokenType.COMMA, "Se esperaba ','");
      const event = this.parseExpression();
      this.consume(TokenType.RPAREN, "Se esperaba ')'");
      const body = this.parseBlock();
      return { type: 'DomBindStmt', selector, event, body, line: tok.line };
    }

    // if <cond> { ... } [else { ... }]
    if (tok.type === TokenType.IDENT && tok.value === 'if') {
      this.consume();
      const test = this.parseExpression();
      const consequent = this.parseBlock();
      let alternate = null;
      if (this.peek().value === 'else') {
        this.consume();
        alternate = this.parseBlock();
      }
      return { type: 'IfStmt', test, consequent, alternate, line: tok.line };
    }

    // repeat <veces> { ... }
    if (tok.type === TokenType.IDENT && tok.value === 'repeat') {
      this.consume();
      const count = this.parseExpression();
      const body = this.parseBlock();
      return { type: 'RepeatStmt', count, body, line: tok.line };
    }

    // canal.prop = expr  O  canal.metodo(args)
    if (tok.type === TokenType.IDENT && this.peek(1).type === TokenType.DOT) {
      const target = this.consume().value;
      this.consume(TokenType.DOT);
      const prop = this.consume(TokenType.IDENT, "Se esperaba propiedad o método").value;

      if (this.peek().type === TokenType.EQUALS) {
        this.consume();
        const value = this.parseExpression();
        return { type: 'PropAssign', target, prop, value, line: tok.line };
      }
      if (this.peek().type === TokenType.LPAREN) {
        const args = this.parseArgList();
        return { type: 'MethodCall', target, method: prop, args, line: tok.line };
      }
    }

    // Asignación simple o llamada a función nativa
    if (tok.type === TokenType.IDENT) {
      if (this.peek(1).type === TokenType.EQUALS) {
        const name = this.consume().value;
        this.consume();
        const value = this.parseExpression();
        return { type: 'AssignStmt', name, value, line: tok.line };
      }
      if (this.peek(1).type === TokenType.LPAREN) {
        const name = this.consume().value;
        const args = this.parseArgList();
        return { type: 'FuncCall', name, args, line: tok.line };
      }
    }

    throw new SyntaxError(`[Línea ${tok.line}] Sentencia no reconocida cerca de '${tok.value}'`);
  }

  parseCallExpression() {
    const start = this.consume(TokenType.LPAREN);
    this.consume(TokenType.IDENT); // call
    this.consume(TokenType.COLON, "Se esperaba ':' en (call:tipo)");
    const callType = this.consume(
      TokenType.IDENT,
      "Se esperaba tipo (video, audio, image, html, css, cdn, js, favicon, wasm, vectorials, other, api, math)"
    ).value;

    let src = null;
    if (
      this.peek().type === TokenType.STRING ||
      (this.peek().type === TokenType.IDENT && this.peek().value !== 'as')
    ) {
      src = this.parsePrimary();
    }

    let alias = callType;
    if (this.peek().type === TokenType.IDENT && this.peek().value === 'as') {
      this.consume();
      alias = this.consume(TokenType.IDENT, "Se esperaba alias después de 'as'").value;
    }

    this.consume(TokenType.RPAREN, "Se esperaba ')' cerrando (call:...)");
    return { type: 'CallNode', callType, src, alias, line: start.line };
  }

  parseArgList() {
    this.consume(TokenType.LPAREN);
    const args = [];
    if (this.peek().type !== TokenType.RPAREN) {
      args.push(this.parseExpression());
      while (this.peek().type === TokenType.COMMA) {
        this.consume();
        args.push(this.parseExpression());
      }
    }
    this.consume(TokenType.RPAREN, "Se esperaba ')'");
    return args;
  }

  parseExpression() {
    return this.parseAdditive();
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.peek().type === TokenType.OP && ['+', '-', '==', '!=', '<', '>', '<=', '>='].includes(this.peek().value)) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      left = { type: 'BinaryExpr', op, left, right };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parsePrimary();
    while (this.peek().type === TokenType.OP && ['*', '/', '%', '**'].includes(this.peek().value)) {
      const op = this.consume().value;
      const right = this.parsePrimary();
      left = { type: 'BinaryExpr', op, left, right };
    }
    return left;
  }

  parsePrimary() {
    const tok = this.peek();

    // Expresiones entre paréntesis (a + b)
    if (tok.type === TokenType.LPAREN) {
      this.consume();
      const expr = this.parseExpression();
      this.consume(TokenType.RPAREN, "Se esperaba ')'");
      return expr;
    }

    if (
      tok.type === TokenType.NUMBER || tok.type === TokenType.TIME ||
      tok.type === TokenType.STRING || tok.type === TokenType.BOOL
    ) {
      this.consume();
      return { type: 'Literal', value: tok.value };
    }

    if (tok.type === TokenType.IDENT) {
      const name = this.consume().value;
      if (this.peek().type === TokenType.DOT) {
        this.consume();
        const prop = this.consume(TokenType.IDENT).value;
        if (this.peek().type === TokenType.LPAREN) {
          const args = this.parseArgList();
          return { type: 'MemberCallExpr', object: name, method: prop, args };
        }
        return { type: 'MemberExpr', object: name, prop };
      }
      if (this.peek().type === TokenType.LPAREN) {
        const args = this.parseArgList();
        return { type: 'FuncExpr', name, args };
      }
      return { type: 'Identifier', name };
    }

    throw new SyntaxError(`[Línea ${tok.line}] Expresión inesperada: '${tok.value}'`);
  }
}

class QPSRuntime {
  constructor(options = {}) {
    this.channels = new Map();
    this.vars = new Map();
    this.selected = null;
    this.readyState = 'idle';
    this.logger = options.logger || console.log;
    this.container = options.container || (typeof document !== 'undefined' ? document.body : null);
    this.audioCtx = null;
    this.pendingLoads = [];
    this.languageRunners = new Map();
  }

  log(tag, msg) {
    this.logger(`[QPS:${tag}] ${msg}`);
  }

  registerLanguage(langName, runnerFn) {
    this.languageRunners.set(langName.toLowerCase(), runnerFn);
  }

  async loadFile(url) {
    this.log('FILE', `Cargando script: ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo cargar el archivo .qps (${res.status}): ${url}`);
    const code = await res.text();
    return await this.execute(code);
  }

  async execute(sourceCode) {
    const tokens = new Lexer(sourceCode).tokenize();
    const ast = new Parser(tokens).parseProgram();
    for (const node of ast.body) {
      await this.evalNode(node);
    }
    return this;
  }

  async evalNode(node) {
    switch (node.type) {
      case 'CallNode': {
        const src = node.src ? await this.evalExpr(node.src) : null;
        const multiTypes = ['cdn', 'js', 'wasm', 'other', 'api', 'vectorials', 'math'];
        const key = (multiTypes.includes(node.callType) && node.alias === node.callType && this.channels.has(node.callType))
          ? `${node.callType}_${this.channels.size + 1}`
          : node.alias;

        const ch = this.createChannel(key, node.callType, src);
        this.channels.set(key, ch);
        this.selected = key;
        this.log('CALL', `(${node.callType}) -> canal '${key}' | selected = '${this.selected}'`);
        return ch;
      }

      case 'ReadyStmt': {
        this.readyState = node.state;
        this.log('STATE', `ready for ${node.state}`);
        if (this.pendingLoads.length) {
          await Promise.all(this.pendingLoads);
          this.pendingLoads = [];
        }
        return;
      }

      case 'SelectStmt': {
        if (!this.channels.has(node.target)) {
          throw new Error(`[Línea ${node.line}] Canal '${node.target}' no existe`);
        }
        this.selected = node.target;
        this.log('SELECT', `selected = '${this.selected}'`);
        return;
      }

      case 'WaitStmt': {
        const sec = await this.evalExpr(node.duration);
        await new Promise(r => setTimeout(r, sec * 1000));
        return;
      }

      case 'VarDecl':
      case 'AssignStmt': {
        const val = await this.evalExpr(node.value);
        if (node.name === 'selected') this.selected = val;
        else this.vars.set(node.name, val);
        return val;
      }

      case 'PropAssign': {
        const ch = this.getChannel(node.target, node.line);
        if (node.prop === 'ps' && node.value.type === 'FuncExpr') {
          const action = node.value.name;
          const args = [];
          for (const a of node.value.args) args.push(await this.evalExpr(a));
          return await this.runChannelCommand(ch, action, args);
        }
        const val = await this.evalExpr(node.value);
        await this.setChannelProp(ch, node.prop, val);
        return val;
      }

      case 'MethodCall': {
        const ch = this.getChannel(node.target, node.line);
        const args = [];
        for (const a of node.args) args.push(await this.evalExpr(a));
        return await this.runChannelCommand(ch, node.method, args);
      }

      case 'FuncCall': {
        const args = [];
        for (const a of node.args) args.push(await this.evalExpr(a));
        return await this.callBuiltin(node.name, args, node.line);
      }

      case 'EventListener': {
        const ch = this.getChannel(node.target, node.line);
        if (ch.element) {
          ch.element.addEventListener(node.event, async () => {
            for (const stmt of node.body) await this.evalNode(stmt);
          });
        }
        this.log('EVENT', `Escuchando '${node.target}.${node.event}'`);
        return;
      }

      case 'DomBindStmt': {
        const selector = await this.evalExpr(node.selector);
        const event = await this.evalExpr(node.event);
        if (typeof document !== 'undefined') {
          const targets = (this.container || document).querySelectorAll(selector);
          targets.forEach(el => {
            el.addEventListener(event, async () => {
              for (const stmt of node.body) await this.evalNode(stmt);
            });
          });
          this.log('BIND', `Conectado '${selector}' al evento '${event}' (${targets.length} elementos)`);
        }
        return;
      }

      case 'IfStmt': {
        const cond = await this.evalExpr(node.test);
        const branch = cond ? node.consequent : node.alternate;
        if (branch) {
          for (const stmt of branch) await this.evalNode(stmt);
        }
        return;
      }

      case 'RepeatStmt': {
        const count = await this.evalExpr(node.count);
        for (let i = 0; i < count; i++) {
          for (const stmt of node.body) await this.evalNode(stmt);
        }
        return;
      }
    }
  }

  async evalExpr(expr) {
    switch (expr.type) {
      case 'Literal':
        return expr.value;

      case 'Identifier':
        if (expr.name === 'selected') return this.selected;
        if (this.vars.has(expr.name)) return this.vars.get(expr.name);
        if (this.channels.has(expr.name)) return expr.name;
        return expr.name;

      case 'MemberExpr': {
        const ch = this.getChannel(expr.object);
        if (expr.prop === 'time' && ch.element) return ch.element.currentTime || 0;
        if (expr.prop === 'duration' && ch.element) return ch.element.duration || 0;
        return ch.props[expr.prop];
      }

      case 'MemberCallExpr': {
        const ch = this.getChannel(expr.object);
        const args = [];
        for (const a of expr.args) args.push(await this.evalExpr(a));
        return await this.runChannelCommand(ch, expr.method, args);
      }

      case 'FuncExpr': {
        const args = [];
        for (const a of expr.args) args.push(await this.evalExpr(a));
        return await this.callBuiltin(expr.name, args);
      }

      case 'BinaryExpr': {
        const l = await this.evalExpr(expr.left);
        const r = await this.evalExpr(expr.right);
        switch (expr.op) {
          case '+': return l + r;
          case '-': return l - r;
          case '*': return l * r;
          case '/': return l / r;
          case '%': return l % r;
          case '**': return l ** r;
          case '==': return l === r;
          case '!=': return l !== r;
          case '<': return l < r;
          case '>': return l > r;
          case '<=': return l <= r;
          case '>=': return l >= r;
        }
      }
    }
  }

  async callBuiltin(name, args, line = '?') {
    switch (name) {
      case 'print':
        this.log('OUT', args.map(v => typeof v === 'object' ? JSON.stringify(v) : v).join(' '));
        return args[0];

      case 'alert':
        if (typeof alert !== 'undefined') alert(args.join(' '));
        return;

      case 'json': {
        let obj = typeof args[0] === 'string' ? JSON.parse(args[0]) : args[0];
        if (args[1]) {
          for (const key of String(args[1]).split('.')) {
            obj = obj?.[key];
          }
        }
        return obj;
      }

      case 'random': {
        const min = args[0] ?? 0;
        const max = args[1] ?? 100;
        return Math.floor(Math.random() * (max - min + 1)) + min;
      }

      case 'time': {
        const ch = this.getChannel(args[0] || this.selected, line);
        return ch.element ? ch.element.currentTime : 0;
      }

      case 'snapshot': {
        const ch = this.getChannel(args[0] || this.selected, line);
        if (ch.element && ch.mediaType === 'video') {
          const canvas = document.createElement('canvas');
          canvas.width = ch.element.videoWidth || 640;
          canvas.height = ch.element.videoHeight || 360;
          canvas.getContext('2d').drawImage(ch.element, 0, 0);
          return canvas.toDataURL('image/png');
        }
        return '';
      }

      case 'fade': {
        const ch = this.getChannel(args[0], line);
        const targetVol = args[1] ?? 0;
        const dur = (args[2] ?? 1) * 1000;
        const startVol = ch.props.volume ?? 100;
        const steps = 20;
        const stepTime = dur / steps;
        for (let i = 1; i <= steps; i++) {
          const current = startVol + ((targetVol - startVol) * (i / steps));
          await this.setChannelProp(ch, 'volume', Math.round(current));
          await new Promise(r => setTimeout(r, stepTime));
        }
        return;
      }

      case 'play':
      case 'pause':
      case 'stop':
        return { __action: name, args };

      default:
        throw new Error(`[Línea ${line}] Función nativa desconocida: '${name}'`);
    }
  }

  getChannel(name, line = '?') {
    const ch = this.channels.get(name);
    if (!ch) throw new Error(`[Línea ${line}] Canal '${name}' no ha sido invocado con (call:...)`);
    return ch;
  }

  createChannel(alias, callType, src) {
    const channel = {
      alias,
      mediaType: callType,
      src,
      element: null,
      gainNode: null,
      wasmExports: null,
      props: {
        ps: 'stopped',
        volume: 100,
        speed: 1,
        loop: false,
        muted: false,
        seek: 0,
        html: '',
        code: '',
        method: 'GET',
        headers: '{}',
        body: null,
        data: null,
        status: 0,
        lang: src || 'plaintext',
        expr: '',
        result: 0,
        ans: 0,
        pi: Math.PI,
        e: Math.E
      }
    };

    if (callType === 'math' && src) {
      channel.props.expr = String(src);
      const val = this.evaluateMathExpr(channel, String(src));
      channel.props.result = val;
      channel.props.ans = val;
      return channel;
    }

    if (typeof document === 'undefined' && !['wasm', 'api', 'js', 'other', 'math'].includes(callType)) {
      return channel;
    }

    if (['video', 'audio', 'image'].includes(callType)) {
      const tag = callType === 'image' ? 'img' : callType;
      const el = document.createElement(tag);
      el.dataset.qpsChannel = alias;
      if (callType === 'video') el.controls = true;
      if (src) {
        el.src = src;
        this.pendingLoads.push(new Promise(res => {
          el.addEventListener('loadedmetadata', res, { once: true });
          el.addEventListener('load', res, { once: true });
          el.addEventListener('error', res, { once: true });
        }));
      }
      if (this.container) this.container.appendChild(el);
      channel.element = el;
    } else if (callType === 'html') {
      const div = document.createElement('div');
      div.dataset.qpsUi = alias;
      if (src) div.innerHTML = src;
      if (this.container) this.container.appendChild(div);
      channel.element = div;
    } else if (callType === 'css') {
      const style = document.createElement('style');
      style.dataset.qpsStyle = alias;
      if (src) style.textContent = src;
      document.head.appendChild(style);
      channel.element = style;
    } else if (callType === 'cdn' && src) {
      const isCss = src.split('?')[0].endsWith('.css');
      const el = document.createElement(isCss ? 'link' : 'script');
      if (isCss) {
        el.rel = 'stylesheet';
        el.href = src;
      } else {
        el.src = src;
      }
      this.pendingLoads.push(new Promise(res => {
        el.onload = res;
        el.onerror = res;
      }));
      document.head.appendChild(el);
      channel.element = el;
    } else if (callType === 'js') {
      if (src) {
        channel.props.code = src;
        this.executeJS(channel, src);
      }
    } else if (callType === 'favicon') {
      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      if (src) {
        link.href = src;
        channel.props.src = src;
      }
      channel.element = link;
    } else if (callType === 'wasm') {
      if (src) {
        this.pendingLoads.push(this.loadWasmModule(channel, src));
      }
    } else if (callType === 'vectorials') {
      const wrapper = document.createElement('div');
      wrapper.dataset.qpsVectorial = alias;
      if (src) {
        if (src.trim().startsWith('<svg')) wrapper.innerHTML = src;
        else wrapper.innerHTML = `<img src="${src}" alt="${alias}" />`;
      }
      if (this.container) this.container.appendChild(wrapper);
      channel.element = wrapper;
    } else if (callType === 'other') {
      channel.props.lang = src || 'plaintext';
    } else if (callType === 'api') {
      channel.src = src;
    }

    return channel;
  }

  evaluateMathExpr(ch, rawExpr) {
    // Reemplaza ^ por ** y permite funciones seguras de Math y variables del usuario
    const normalized = String(rawExpr).replace(/\^/g, '**');
    const allowedTokens = /^[0-9+\-*/%().\s,a-zA-Z_]+$/;
    if (!allowedTokens.test(normalized)) {
      throw new Error(`Expresión matemática no válida: '${rawExpr}'`);
    }

    const scopeVars = Object.fromEntries(this.vars.entries());
    const helperScope = {
      ...scopeVars,
      ans: ch.props.ans ?? 0,
      result: ch.props.result ?? 0,
      pi: Math.PI,
      PI: Math.PI,
      e: Math.E,
      E: Math.E,
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      asin: Math.asin,
      acos: Math.acos,
      atan: Math.atan,
      sqrt: Math.sqrt,
      cbrt: Math.cbrt,
      pow: Math.pow,
      abs: Math.abs,
      floor: Math.floor,
      ceil: Math.ceil,
      round: Math.round,
      log: Math.log,
      log10: Math.log10,
      min: Math.min,
      max: Math.max,
      clamp: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
      map: (v, inMin, inMax, outMin, outMax) => ((v - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin,
      lerp: (a, b, t) => a + (b - a) * t
    };

    const keys = Object.keys(helperScope);
    const values = Object.values(helperScope);
    const fn = new Function(...keys, `"use strict"; return (${normalized});`);
    const value = fn(...values);

    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new Error(`La expresión matemática '${rawExpr}' no produjo un número válido`);
    }

    ch.props.result = value;
    ch.props.ans = value;
    this.log('MATH', `${rawExpr} = ${value}`);
    return value;
  }

  async loadWasmModule(ch, url) {
    try {
      const response = await fetch(url);
      const bytes = await response.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {
        env: {
          print: (val) => this.log('WASM', val)
        }
      });
      ch.wasmExports = instance.exports;
      this.log('WASM', `Módulo cargado (${Object.keys(ch.wasmExports).join(', ')})`);
    } catch (err) {
      this.log('WARN', `Error cargando WASM '${url}': ${err.message}`);
    }
  }

  executeJS(ch, code) {
    try {
      const fn = new Function('qps', 'channels', 'vars', code);
      const res = fn(this, this.channels, this.vars);
      ch.props.result = res;
      this.log('JS', `Código JS ejecutado en '${ch.alias}'`);
      return res;
    } catch (err) {
      this.log('ERROR', `Error en (call:js): ${err.message}`);
      throw err;
    }
  }

  async executeOtherLanguage(ch, code) {
    const lang = String(ch.props.lang || 'plaintext').toLowerCase();
    const runner = this.languageRunners.get(lang);

    if (runner) {
      const out = await runner(code, this);
      ch.props.result = out;
      this.log('OTHER', `Ejecutado bloque '${lang}' mediante motor registrado`);
      return out;
    }

    if (lang === 'python' && typeof window !== 'undefined' && window.pyodide) {
      const out = await window.pyodide.runPythonAsync(code);
      ch.props.result = out;
      this.log('OTHER', `Ejecutado Python vía Pyodide`);
      return out;
    }

    if (typeof document !== 'undefined') {
      const script = document.createElement('script');
      script.type = `text/${lang}`;
      script.dataset.qpsOther = ch.alias;
      script.textContent = code;
      document.body.appendChild(script);
      ch.element = script;
      this.log('OTHER', `Bloque '${lang}' incrustado en DOM (<script type="text/${lang}">)`);
    }
  }

  async fetchApi(ch, overrideUrl) {
    const url = overrideUrl || ch.src;
    if (!url) throw new Error(`Canal API '${ch.alias}' no tiene URL asignada`);

    const method = (ch.props.method || 'GET').toUpperCase();
    const headers = typeof ch.props.headers === 'string'
      ? JSON.parse(ch.props.headers || '{}')
      : (ch.props.headers || {});

    const fetchOpts = { method, headers };
    if (method !== 'GET' && method !== 'HEAD' && ch.props.body != null) {
      fetchOpts.body = typeof ch.props.body === 'object'
        ? JSON.stringify(ch.props.body)
        : String(ch.props.body);
    }

    const res = await fetch(url, fetchOpts);
    ch.props.status = res.status;
    const contentType = res.headers.get('content-type') || '';
    ch.props.data = contentType.includes('application/json')
      ? await res.json()
      : await res.text();

    this.log('API', `${method} ${url} -> HTTP ${res.status}`);
    return ch.props.data;
  }

  async setChannelProp(ch, prop, value) {
    ch.props[prop] = value;
    const el = ch.element;

    if (ch.mediaType === 'math' && prop === 'expr') {
      return this.evaluateMathExpr(ch, value);
    }

    if (ch.mediaType === 'js' && prop === 'code') {
      this.executeJS(ch, value);
      return;
    }

    if (ch.mediaType === 'other' && prop === 'code') {
      await this.executeOtherLanguage(ch, value);
      return;
    }

    if (ch.mediaType === 'favicon') {
      if (prop === 'src' && el) el.href = value;
      if (prop === 'svg' && el) {
        el.href = 'data:image/svg+xml,' + encodeURIComponent(value);
      }
      this.log('FAVICON', `Favicon actualizado`);
      return;
    }

    if (ch.mediaType === 'vectorials' && el) {
      if (prop === 'svg' || prop === 'html') el.innerHTML = value;
      else if (prop === 'src' || prop === 'data') el.innerHTML = `<img src="${value}" alt="${ch.alias}" />`;
      else if (prop === 'class') el.className = value;
      this.log('VECTOR', `${ch.alias}.${prop} actualizado`);
      return;
    }

    if (ch.mediaType === 'wasm' && prop === 'src') {
      ch.src = value;
      await this.loadWasmModule(ch, value);
      return;
    }

    if (prop === 'src') {
      ch.src = value;
      if (el) el.src = value;
    } else if (prop === 'html' && el) {
      el.innerHTML = value;
    } else if (prop === 'append' && el) {
      el.insertAdjacentHTML('beforeend', value);
    } else if (prop === 'code' && el) {
      el.textContent = value;
    } else if (prop === 'class' && el) {
      el.className = value;
    } else if (prop === 'volume' && el) {
      if (value <= 100) {
        el.volume = Math.max(0, value / 100);
        if (ch.gainNode) ch.gainNode.gain.value = 1;
      } else {
        el.volume = 1;
        this.ensureGainNode(ch).gain.value = value / 100;
      }
    } else if (prop === 'speed' && el) {
      el.playbackRate = value;
    } else if (prop === 'loop' && el) {
      el.loop = Boolean(value);
    } else if (prop === 'muted' && el) {
      el.muted = Boolean(value);
    } else if (prop === 'seek' && el) {
      el.currentTime = value;
    }

    this.log('PROP', `${ch.alias}.${prop} actualizado`);
  }

  ensureGainNode(ch) {
    if (!ch.gainNode && typeof AudioContext !== 'undefined' && ch.element) {
      this.audioCtx = this.audioCtx || new AudioContext();
      const source = this.audioCtx.createMediaElementSource(ch.element);
      const gain = this.audioCtx.createGain();
      source.connect(gain);
      gain.connect(this.audioCtx.destination);
      ch.gainNode = gain;
    }
    return ch.gainNode;
  }

  async runChannelCommand(ch, command, args) {
    const targetRef = args[0] || ch.alias;
    ch.props.ps = command;

    // Comandos Math: calc.eval("2 + 2") o calc.clamp(150, 0, 100) o calc.sqrt(16)
    if (ch.mediaType === 'math') {
      if (command === 'eval' || command === 'calc') {
        return this.evaluateMathExpr(ch, args[0]);
      }
      const mathExpr = `${command}(${args.map(a => typeof a === 'string' ? `"${a}"` : a).join(', ')})`;
      return this.evaluateMathExpr(ch, mathExpr);
    }

    if (ch.mediaType === 'wasm') {
      if (!ch.wasmExports) throw new Error(`Módulo WASM '${ch.alias}' aún no está instanciado`);
      if (command === 'call') {
        const fnName = args[0];
        const fnArgs = args.slice(1);
        if (typeof ch.wasmExports[fnName] !== 'function') {
          throw new Error(`Función WASM '${fnName}' no exportada en '${ch.alias}'`);
        }
        return ch.wasmExports[fnName](...fnArgs);
      }
      if (typeof ch.wasmExports[command] === 'function') {
        return ch.wasmExports[command](...args);
      }
    }

    if (ch.mediaType === 'api') {
      if (command === 'fetch' || command === 'send') {
        return await this.fetchApi(ch, args[0]);
      }
      if (command === 'get') {
        ch.props.method = 'GET';
        return await this.fetchApi(ch, args[0]);
      }
      if (command === 'post') {
        ch.props.method = 'POST';
        if (args[0] !== undefined) ch.props.body = args[0];
        return await this.fetchApi(ch);
      }
    }

    if (ch.mediaType === 'js' && command === 'run') {
      return this.executeJS(ch, args[0] || ch.props.code);
    }
    if (ch.mediaType === 'other' && command === 'run') {
      return await this.executeOtherLanguage(ch, args[0] || ch.props.code);
    }

    if (command === 'play') {
      if (ch.element?.play) {
        try { await ch.element.play(); } catch (e) { this.log('WARN', e.message); }
      }
      this.log('EXEC', `${ch.alias}.ps = play(${targetRef})`);
    } else if (command === 'pause') {
      if (ch.element?.pause) ch.element.pause();
      this.log('EXEC', `${ch.alias}.ps = pause(${targetRef})`);
    } else if (command === 'stop') {
      if (ch.element) {
        if (ch.element.pause) ch.element.pause();
        if ('currentTime' in ch.element) ch.element.currentTime = 0;
      }
      this.log('EXEC', `${ch.alias}.ps = stop(${targetRef})`);
    } else if (command === 'clear' && ch.element) {
      ch.element.innerHTML = '';
    } else if (command === 'load' && args[0]) {
      await this.setChannelProp(ch, 'src', args[0]);
    } else {
      throw new Error(`Comando no soportado en '${ch.alias}': '${command}'`);
    }
  }
}

if (typeof document !== 'undefined') {
  window.QPSRuntime = QPSRuntime;
  document.addEventListener('DOMContentLoaded', async () => {
    const scripts = document.querySelectorAll('script[type="text/qps"]');
    for (const s of scripts) {
      const rt = new QPSRuntime();
      if (s.src) await rt.loadFile(s.src);
      else if (s.textContent.trim()) await rt.execute(s.textContent);
    }
  });
}