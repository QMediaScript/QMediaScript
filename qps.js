/**
 * QMediaScript (QPS) Runtime & Interpreter — v3.2.0-SE
 * Lenguaje declarativo multimedia para navegador
 * © Quail Software
 *
 * v3.3 = v3.2 (sin cambios de sintaxis rotos) + funciones restauradas:
 *   - Canales:  call:wasm, call:api, call:other (documentados en el README, faltaban en v3.2-PE)
 *   - call:audio con fuente (<audio>) como en v3.0:  (call:audio "cancion.mp3" as music)
 *   - call:vectorials con SVG incrustado como en v3.0
 *   - call:cdn con hojas de estilo (.css)
 *   - Lenguaje v3.0: select, wait, let, on canal.evento { }, bind(...) { }, if/else, repeat,
 *     canal.metodo(), canal.ps = play(), expresiones, tiempos (500ms, 3s, 01:25),
 *     funciones nativas print/alert/json/random/time/snapshot/fade
 *   - Runtime v3.0: registerLanguage, loadFile, execute, window.QPSRuntime
 */
(function (global) {
  'use strict';

  const QPS_VERSION = '3.2.0-SE';
  const hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  /* Registro global de lenguajes para (call:other), disponible antes del arranque automático */
  const GlobalLanguages = new Map();

  /* ==========================================================================
     1. LEXER
     ========================================================================== */
  const TokenType = {
    LPAREN: 'LPAREN',
    RPAREN: 'RPAREN',
    LBRACE: 'LBRACE',
    RBRACE: 'RBRACE',
    COLON: 'COLON',
    DOT: 'DOT',
    EQUALS: 'EQUALS',
    SEMI: 'SEMI',
    COMMA: 'COMMA',
    OP: 'OP',
    IDENT: 'IDENT',
    STRING: 'STRING',
    NUMBER: 'NUMBER',
    TIME: 'TIME',
    BOOL: 'BOOL',
    EOF: 'EOF'
  };

  const VALUE_TOKENS = [
    TokenType.NUMBER, TokenType.TIME, TokenType.IDENT,
    TokenType.STRING, TokenType.BOOL, TokenType.RPAREN
  ];

  class QPSLexer {
    constructor(source) {
      this.src = String(source || '');
      this.pos = 0;
      this.line = 1;
      this.nl = false; // hubo salto de línea desde el último token
    }

    peek(offset) {
      return this.src[this.pos + (offset || 0)] || '';
    }

    advance() {
      const ch = this.src[this.pos++];
      if (ch === '\n') {
        this.line++;
        this.nl = true;
      }
      return ch;
    }

    tokenize() {
      const tokens = [];

      while (this.pos < this.src.length) {
        const ch = this.peek();

        // Espacios en blanco y saltos de línea
        if (/\s/.test(ch)) {
          this.advance();
          continue;
        }

        // Comentarios de línea con # o //
        if (ch === '#' || (ch === '/' && this.peek(1) === '/')) {
          while (this.pos < this.src.length && this.peek() !== '\n') {
            this.advance();
          }
          continue;
        }

        // Comentarios de bloque /* ... */
        if (ch === '/' && this.peek(1) === '*') {
          this.advance();
          this.advance();
          while (this.pos < this.src.length && !(this.peek() === '*' && this.peek(1) === '/')) {
            this.advance();
          }
          if (this.pos < this.src.length) {
            this.advance();
            this.advance();
          }
          continue;
        }

        // A partir de aquí empieza un token: recordamos si hubo salto de línea antes
        const nlBefore = this.nl;
        this.nl = false;
        const mk = function (type, value, line) {
          return { type: type, value: value, line: line, nl: nlBefore };
        };

        // Símbolos estructurales
        if (ch === '(') { tokens.push(mk(TokenType.LPAREN, '(', this.line)); this.advance(); continue; }
        if (ch === ')') { tokens.push(mk(TokenType.RPAREN, ')', this.line)); this.advance(); continue; }
        if (ch === '{') { tokens.push(mk(TokenType.LBRACE, '{', this.line)); this.advance(); continue; }
        if (ch === '}') { tokens.push(mk(TokenType.RBRACE, '}', this.line)); this.advance(); continue; }
        if (ch === ':') { tokens.push(mk(TokenType.COLON, ':', this.line)); this.advance(); continue; }
        if (ch === '.') { tokens.push(mk(TokenType.DOT, '.', this.line)); this.advance(); continue; }
        if (ch === ';') { tokens.push(mk(TokenType.SEMI, ';', this.line)); this.advance(); continue; }
        if (ch === ',') { tokens.push(mk(TokenType.COMMA, ',', this.line)); this.advance(); continue; }

        // Cadenas de texto (", ', `)
        if (ch === '"' || ch === "'" || ch === '`') {
          const quote = this.advance();
          const startLine = this.line;
          let value = '';
          while (this.pos < this.src.length && this.peek() !== quote) {
            const c = this.advance();
            if (c === '\\' && this.pos < this.src.length) {
              const next = this.advance();
              if (next === 'n') value += '\n';
              else if (next === 'r') value += '\r';
              else if (next === 't') value += '\t';
              else if (next === '\\') value += '\\';
              else if (next === quote) value += quote;
              else value += '\\' + next;
            } else {
              value += c;
            }
          }
          if (this.peek() !== quote) {
            throw new SyntaxError('[Línea ' + startLine + '] Cadena sin cerrar (' + quote + ')');
          }
          this.advance();
          this.nl = false;
          tokens.push(mk(TokenType.STRING, value, startLine));
          continue;
        }

        // Números, negativos y tiempos (500ms, 3s, 01:25)
        const prev = tokens[tokens.length - 1];
        const prevIsValue = prev && !nlBefore && VALUE_TOKENS.indexOf(prev.type) !== -1;
        if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(this.peek(1)) && !prevIsValue)) {
          const startLine = this.line;
          let numStr = '';
          if (this.peek() === '-') numStr += this.advance();
          while (this.pos < this.src.length && /[0-9.]/.test(this.peek())) {
            numStr += this.advance();
          }
          // formato reloj mm:ss o hh:mm:ss
          while (this.peek() === ':' && /[0-9]/.test(this.peek(1))) {
            numStr += this.advance();
            while (this.pos < this.src.length && /[0-9.]/.test(this.peek())) {
              numStr += this.advance();
            }
          }

          const after = this.src.slice(this.pos, this.pos + 3);
          if (after.slice(0, 2) === 'ms' && !/[a-zA-Z0-9_$]/.test(after[2] || '')) {
            this.advance(); this.advance();
            tokens.push(mk(TokenType.TIME, parseFloat(numStr) / 1000, startLine));
          } else if (after[0] === 's' && !/[a-zA-Z0-9_$]/.test(after[1] || '')) {
            this.advance();
            tokens.push(mk(TokenType.TIME, parseFloat(numStr), startLine));
          } else if (numStr.indexOf(':') !== -1) {
            const p = numStr.split(':').map(Number);
            const secs = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
            tokens.push(mk(TokenType.TIME, secs, startLine));
          } else {
            tokens.push(mk(TokenType.NUMBER, Number(numStr), startLine));
          }
          continue;
        }

        // Identificadores (incluye a-z, A-Z, _, $, -)
        if (/[a-zA-Z_$]/.test(ch)) {
          const startLine = this.line;
          let ident = '';
          while (this.pos < this.src.length && /[a-zA-Z0-9_$-]/.test(this.peek())) {
            ident += this.advance();
          }
          if (ident === 'true' || ident === 'false') {
            tokens.push(mk(TokenType.BOOL, ident === 'true', startLine));
          } else {
            tokens.push(mk(TokenType.IDENT, ident, startLine));
          }
          continue;
        }

        // Operadores y asignación
        const two = this.src.slice(this.pos, this.pos + 2);
        if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
          tokens.push(mk(TokenType.OP, two, this.line));
          this.advance(); this.advance();
          continue;
        }
        if (ch === '=') { tokens.push(mk(TokenType.EQUALS, '=', this.line)); this.advance(); continue; }
        if ('!<>+-*/'.indexOf(ch) !== -1) {
          tokens.push(mk(TokenType.OP, ch, this.line));
          this.advance();
          continue;
        }

        throw new SyntaxError('[Línea ' + this.line + "] Carácter inesperado: '" + ch + "'");
      }

      tokens.push({ type: TokenType.EOF, value: null, line: this.line, nl: true });
      return tokens;
    }
  }

  /* ==========================================================================
     2. PARSER (AST)
     ========================================================================== */
  const PRECEDENCE = {
    '||': 1, '&&': 2,
    '==': 3, '!=': 3,
    '<': 4, '>': 4, '<=': 4, '>=': 4,
    '+': 5, '-': 5,
    '*': 6, '/': 6
  };

  class QPSParser {
    constructor(tokens) {
      this.tokens = tokens;
      this.pos = 0;
    }

    current() {
      return this.tokens[this.pos] || { type: TokenType.EOF, value: null, line: 0, nl: true };
    }

    peek(offset) {
      return this.tokens[this.pos + (offset || 0)] || { type: TokenType.EOF, value: null, line: 0, nl: true };
    }

    consume(type, expectedMsg) {
      const tok = this.current();
      if (tok.type !== type) {
        throw new SyntaxError('[Línea ' + tok.line + '] Se esperaba ' + (expectedMsg || type) + ', se encontró ' + tok.type);
      }
      this.pos++;
      return tok;
    }

    skipSemis() {
      while (this.current().type === TokenType.SEMI) this.pos++;
    }

    parse() {
      return this.parseStatements(false);
    }

    parseStatements(untilBrace) {
      const out = [];
      for (;;) {
        this.skipSemis();
        const tok = this.current();
        if (tok.type === TokenType.EOF) {
          if (untilBrace) throw new SyntaxError("[Línea " + tok.line + "] Se esperaba '}'");
          break;
        }
        if (untilBrace && tok.type === TokenType.RBRACE) break;
        out.push(this.parseStatement());
      }
      return out;
    }

    parseBlock() {
      this.consume(TokenType.LBRACE, "'{'");
      const body = this.parseStatements(true);
      this.consume(TokenType.RBRACE, "'}'");
      return body;
    }

    parseStatement() {
      const tok = this.current();

      // Directiva: (call:canal ["arg1", ...] [as alias])
      if (tok.type === TokenType.LPAREN) {
        return this.parseCallDirective();
      }

      if (tok.type === TokenType.IDENT) {
        const n1 = this.peek(1);
        const n2 = this.peek(2);
        const isAssignOrMember = n1.type === TokenType.EQUALS || n1.type === TokenType.DOT;

        switch (tok.value) {
          case 'ready':
            if (n1.type === TokenType.IDENT) return this.parseReadyDirective();
            break;
          case 'select':
            if (n1.type === TokenType.IDENT) {
              this.pos++;
              const target = this.consume(TokenType.IDENT, 'nombre de canal').value;
              if (this.current().type === TokenType.SEMI) this.pos++;
              return { type: 'SelectStmt', target: target, line: tok.line };
            }
            break;
          case 'wait':
            if (!isAssignOrMember) {
              this.pos++;
              const duration = this.parseExpression(0);
              if (this.current().type === TokenType.SEMI) this.pos++;
              return { type: 'WaitStmt', duration: duration, line: tok.line };
            }
            break;
          case 'let':
            if (n1.type === TokenType.IDENT && n2.type === TokenType.EQUALS) {
              this.pos++;
              const name = this.consume(TokenType.IDENT, 'nombre de variable').value;
              this.consume(TokenType.EQUALS, "'='");
              const value = this.parseExpression(0);
              if (this.current().type === TokenType.SEMI) this.pos++;
              return { type: 'VarDecl', name: name, expr: value, line: tok.line };
            }
            break;
          case 'on':
            if (n1.type === TokenType.IDENT && n2.type === TokenType.DOT) {
              this.pos++;
              const target = this.consume(TokenType.IDENT, 'canal').value;
              this.consume(TokenType.DOT, "'.'");
              const event = this.consume(TokenType.IDENT, 'evento').value;
              const body = this.parseBlock();
              return { type: 'EventListener', target: target, event: event, body: body, line: tok.line };
            }
            break;
          case 'bind':
            if (n1.type === TokenType.LPAREN) {
              this.pos++;
              this.consume(TokenType.LPAREN, "'('");
              const selector = this.parseExpression(0);
              this.consume(TokenType.COMMA, "','");
              const event = this.parseExpression(0);
              this.consume(TokenType.RPAREN, "')'");
              const body = this.parseBlock();
              return { type: 'DomBindStmt', selector: selector, event: event, body: body, line: tok.line };
            }
            break;
          case 'if':
            if (!isAssignOrMember) {
              this.pos++;
              const test = this.parseExpression(0);
              const consequent = this.parseBlock();
              let alternate = null;
              if (this.current().type === TokenType.IDENT && this.current().value === 'else') {
                this.pos++;
                alternate = this.parseBlock();
              }
              return { type: 'IfStmt', test: test, consequent: consequent, alternate: alternate, line: tok.line };
            }
            break;
          case 'repeat':
            if (!isAssignOrMember) {
              this.pos++;
              const count = this.parseExpression(0);
              const body = this.parseBlock();
              return { type: 'RepeatStmt', count: count, body: body, line: tok.line };
            }
            break;
          default:
            break;
        }

        return this.parsePathStatement();
      }

      throw new SyntaxError('[Línea ' + tok.line + '] Instrucción no reconocida: ' + tok.value);
    }

    parseCallDirective() {
      const startTok = this.consume(TokenType.LPAREN, "'('");
      const callKw = this.consume(TokenType.IDENT, "'call'");
      if (callKw.value !== 'call') {
        throw new SyntaxError('[Línea ' + callKw.line + "] Se esperaba 'call', se encontró '" + callKw.value + "'");
      }
      this.consume(TokenType.COLON, "':'");
      const channelTok = this.consume(TokenType.IDENT, 'nombre del canal');

      const args = [];
      let alias = channelTok.value;

      while (this.current().type !== TokenType.RPAREN && this.current().type !== TokenType.EOF) {
        const cur = this.current();

        if (cur.type === TokenType.IDENT && cur.value === 'as') {
          this.pos++;
          const aliasTok = this.consume(TokenType.IDENT, 'nombre de alias');
          alias = aliasTok.value;
          break;
        }

        if (
          cur.type === TokenType.STRING || cur.type === TokenType.NUMBER ||
          cur.type === TokenType.BOOL || cur.type === TokenType.TIME
        ) {
          args.push(cur.value);
          this.pos++;
          if (this.current().type === TokenType.COMMA) this.pos++;
          continue;
        }

        // v3.0: (call:video miVariable) -> se resuelve en ejecución
        if (cur.type === TokenType.IDENT) {
          args.push({ __ident: cur.value });
          this.pos++;
          if (this.current().type === TokenType.COMMA) this.pos++;
          continue;
        }

        throw new SyntaxError('[Línea ' + cur.line + '] Argumento inválido en llamada a canal: ' + cur.value);
      }

      this.consume(TokenType.RPAREN, "')'");
      if (this.current().type === TokenType.SEMI) this.pos++;

      return {
        type: 'CallDirective',
        channel: channelTok.value,
        args: args,
        alias: alias,
        line: startTok.line
      };
    }

    parseReadyDirective() {
      const readyTok = this.consume(TokenType.IDENT, "'ready'");
      if (this.current().type === TokenType.IDENT && this.current().value === 'for') this.pos++;
      const stateTok = this.consume(TokenType.IDENT, "estado después de 'ready for'");
      if (this.current().type === TokenType.SEMI) this.pos++;

      return {
        type: 'ReadyDirective',
        state: stateTok.value,
        line: readyTok.line
      };
    }

    // destino[.prop[.prop]] = expr   |   canal.metodo(args)   |   funcion(args)
    parsePathStatement() {
      const first = this.consume(TokenType.IDENT, 'identificador');
      const path = [first.value];

      while (this.current().type === TokenType.DOT) {
        this.pos++;
        path.push(this.consume(TokenType.IDENT, 'propiedad').value);
      }

      const cur = this.current();

      if (cur.type === TokenType.EQUALS) {
        this.pos++;
        const expr = this.parseExpression(0);
        if (this.current().type === TokenType.SEMI) this.pos++;
        return {
          type: 'Assignment',
          target: path[0],
          property: path.slice(1).join('.') || 'value',
          isVar: path.length === 1,
          expr: expr,
          line: first.line
        };
      }

      if (cur.type === TokenType.LPAREN && !cur.nl) {
        const args = this.parseArgList();
        if (this.current().type === TokenType.SEMI) this.pos++;
        if (path.length === 1) {
          return { type: 'FuncCall', name: path[0], args: args, line: first.line };
        }
        return {
          type: 'MethodCall',
          target: path[0],
          method: path.slice(1).join('.'),
          args: args,
          line: first.line
        };
      }

      throw new SyntaxError('[Línea ' + first.line + "] Sentencia no reconocida cerca de '" + path.join('.') + "'");
    }

    parseArgList() {
      this.consume(TokenType.LPAREN, "'('");
      const args = [];
      if (this.current().type !== TokenType.RPAREN) {
        args.push(this.parseExpression(0));
        while (this.current().type === TokenType.COMMA) {
          this.pos++;
          args.push(this.parseExpression(0));
        }
      }
      this.consume(TokenType.RPAREN, "')'");
      return args;
    }

    parseExpression(minPrec) {
      let left = this.parseUnary();
      for (;;) {
        const cur = this.current();
        if (cur.type !== TokenType.OP || PRECEDENCE[cur.value] === undefined || PRECEDENCE[cur.value] < minPrec) break;
        const op = cur.value;
        this.pos++;
        const right = this.parseExpression(PRECEDENCE[op] + 1);
        left = { type: 'BinaryExpr', op: op, left: left, right: right };
      }
      return left;
    }

    parseUnary() {
      const cur = this.current();
      if (cur.type === TokenType.OP && (cur.value === '-' || cur.value === '!')) {
        this.pos++;
        return { type: 'UnaryExpr', op: cur.value, arg: this.parseUnary() };
      }
      return this.parsePrimary();
    }

    parsePrimary() {
      const tok = this.current();

      if (
        tok.type === TokenType.NUMBER || tok.type === TokenType.TIME ||
        tok.type === TokenType.STRING || tok.type === TokenType.BOOL
      ) {
        this.pos++;
        return { type: 'Literal', value: tok.value };
      }

      if (tok.type === TokenType.LPAREN) {
        this.pos++;
        const inner = this.parseExpression(0);
        this.consume(TokenType.RPAREN, "')'");
        return inner;
      }

      if (tok.type === TokenType.IDENT) {
        this.pos++;
        const path = [tok.value];
        while (this.current().type === TokenType.DOT && this.peek(1).type === TokenType.IDENT) {
          this.pos++;
          path.push(this.consume(TokenType.IDENT, 'propiedad').value);
        }
        const nxt = this.current();
        if (nxt.type === TokenType.LPAREN && !nxt.nl) {
          const args = this.parseArgList();
          if (path.length === 1) return { type: 'FuncExpr', name: path[0], args: args };
          return { type: 'MemberCallExpr', object: path[0], method: path.slice(1).join('.'), args: args };
        }
        if (path.length === 1) return { type: 'Identifier', name: path[0] };
        return { type: 'MemberExpr', object: path[0], prop: path.slice(1).join('.') };
      }

      throw new SyntaxError('[Línea ' + tok.line + '] Expresión inesperada: ' + (tok.value === null ? 'fin de archivo' : tok.value));
    }
  }

  /* ==========================================================================
     3. UTILIDADES DE CANALES
     ========================================================================== */
  function applyMixin(target, mixin) {
    Object.defineProperties(target, Object.getOwnPropertyDescriptors(mixin));
    return target;
  }

  function isPlainPayload(v) {
    return Array.isArray(v) || Object.prototype.toString.call(v) === '[object Object]';
  }

  // Propiedades y métodos comunes de <video> y <audio> (compatibles v3.0 y v3.2)
  function mediaMixin(runtime, getEl, state) {
    function setSource(url) {
      if (!url) return;
      const el = getEl();
      el.src = String(url);
      runtime.pendingPromises.push(new Promise(function (resolve) {
        el.addEventListener('loadedmetadata', resolve, { once: true });
        el.addEventListener('error', resolve, { once: true });
      }));
    }

    function ensureGain() {
      if (!state.gain) {
        try {
          const ctx = runtime.getAudioContext();
          const node = ctx.createMediaElementSource(getEl());
          const gain = ctx.createGain();
          node.connect(gain);
          gain.connect(ctx.destination);
          state.gain = gain;
          if (ctx.state === 'suspended') ctx.resume().catch(function () {});
        } catch (err) {
          console.warn('[QPS] No se pudo amplificar el volumen: ' + err.message);
        }
      }
      return state.gain;
    }

    // Volumen: 0..1 (v3.2), 2..100 = porcentaje (v3.0), >100 = amplificación con Web Audio (v3.0)
    function applyVolume(raw) {
      let v = Number(raw);
      if (!isFinite(v)) return;
      v = Math.max(0, v);
      let level = v;
      let boost = 1;
      if (v > 100) { level = 1; boost = v / 100; }
      else if (v > 1) { level = v / 100; }
      getEl().volume = level;
      state.boost = boost;
      if (boost > 1) {
        const g = ensureGain();
        if (g) g.gain.value = boost;
      } else if (state.gain) {
        state.gain.gain.value = 1;
      }
    }

    return {
      get element() { return getEl(); },
      set src(url) { setSource(url); },
      get src() { return getEl().src; },
      set volume(val) { applyVolume(val); },
      get volume() { return state.boost > 1 ? state.boost : getEl().volume; },
      set loop(flag) { getEl().loop = Boolean(flag); },
      get loop() { return getEl().loop; },
      set muted(flag) { getEl().muted = Boolean(flag); },
      get muted() { return getEl().muted; },
      set speed(val) { getEl().playbackRate = Number(val) || 1; },
      get speed() { return getEl().playbackRate; },
      set controls(flag) { getEl().controls = Boolean(flag); },
      get controls() { return getEl().controls; },
      set time(val) { getEl().currentTime = Number(val) || 0; },
      get time() { return getEl().currentTime || 0; },
      get duration() {
        const d = getEl().duration;
        return isFinite(d) ? d : 0;
      },
      get paused() { return getEl().paused; },
      set class(name) { getEl().className = String(name || ''); },
      get class() { return getEl().className; },
      play() { return getEl().play(); },
      pause() { getEl().pause(); },
      stop() {
        const el = getEl();
        el.pause();
        el.currentTime = 0;
      },
      seek(seconds) {
        getEl().currentTime = Number(seconds || 0);
      }
    };
  }

  /* ==========================================================================
     4. REGISTRO DE CANALES NATIVOS
     ========================================================================== */
  const ChannelFactories = {
    /* --- Canal: favicon --- */
    favicon: function (runtime, args) {
      function applyFaviconHref(href) {
        let link = document.querySelector('link[rel="icon"]') || document.querySelector("link[rel~='icon']");
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = href;
        return link;
      }

      if (args && args[0]) {
        applyFaviconHref(args[0]);
      }

      return {
        set svg(svgCode) {
          const encoded = 'data:image/svg+xml,' + encodeURIComponent(String(svgCode).trim());
          applyFaviconHref(encoded);
        },
        set href(url) {
          applyFaviconHref(String(url));
        },
        set url(url) {
          applyFaviconHref(String(url));
        },
        set src(url) { // v3.0
          applyFaviconHref(String(url));
        }
      };
    },

    /* --- Canal: cdn (scripts .js y hojas de estilo .css) --- */
    cdn: function (runtime, args) {
      const loadedUrls = runtime.loadedScripts;

      function loadScript(url) {
        const cleanUrl = String(url || '').trim();
        if (!cleanUrl) return Promise.resolve();
        if (loadedUrls.has(cleanUrl)) return Promise.resolve();

        const isCss = /\.css(\?|#|$)/i.test(cleanUrl);

        return new Promise(function (resolve, reject) {
          const all = document.querySelectorAll(isCss ? 'link[rel="stylesheet"]' : 'script[src]');
          for (let i = 0; i < all.length; i++) {
            const attr = isCss ? all[i].getAttribute('href') : all[i].getAttribute('src');
            if (attr === cleanUrl) {
              loadedUrls.add(cleanUrl);
              return resolve();
            }
          }

          let el;
          if (isCss) {
            el = document.createElement('link');
            el.rel = 'stylesheet';
            el.href = cleanUrl;
          } else {
            el = document.createElement('script');
            el.src = cleanUrl;
            el.async = false;
          }
          el.onload = function () {
            loadedUrls.add(cleanUrl);
            resolve();
          };
          el.onerror = function () {
            reject(new Error('[QPS:CDN] No se pudo cargar: ' + cleanUrl));
          };
          document.head.appendChild(el);
        });
      }

      if (args && args.length > 0) {
        for (let i = 0; i < args.length; i++) {
          runtime.pendingPromises.push(loadScript(args[i]));
        }
      }

      return {
        set src(url) {
          runtime.pendingPromises.push(loadScript(url));
        },
        load: loadScript
      };
    },

    /* --- Canal: css --- */
    css: function (runtime, args) {
      const styleEl = document.createElement('style');
      styleEl.setAttribute('data-qps-style', 'true');
      document.head.appendChild(styleEl);

      if (args && args[0]) {
        styleEl.textContent = String(args[0]);
      }

      return {
        element: styleEl,
        set code(cssText) {
          styleEl.textContent = String(cssText);
        },
        append(cssText) {
          styleEl.textContent += '\n' + String(cssText);
        }
      };
    },

    /* --- Canal: html --- */
    html: function (runtime, args) {
      const container = document.createElement('div');
      container.setAttribute('data-qps-mount', 'true');
      container.style.display = 'contents';
      document.body.appendChild(container);

      if (args && args[0]) {
        container.innerHTML = String(args[0]);
      }

      return {
        element: container,
        set html(markup) {
          container.innerHTML = String(markup);
        },
        set code(markup) {
          container.innerHTML = String(markup);
        },
        set class(name) { // v3.0
          container.className = String(name || '');
        },
        append(markup) {
          container.insertAdjacentHTML('beforeend', String(markup));
        },
        clear() {
          container.innerHTML = '';
        }
      };
    },

    /* --- Canal: video --- */
    video: function (runtime, args) {
      const el = document.createElement('video');
      el.setAttribute('data-qps-video', 'true');
      el.controls = true;
      el.playsInline = true;

      if (runtime.container) {
        runtime.container.appendChild(el);
      } else {
        document.body.appendChild(el);
      }

      const api = applyMixin({}, mediaMixin(runtime, function () { return el; }, { boost: 1, gain: null }));
      if (args && args[0]) api.src = args[0];
      return api;
    },

    /* --- Canal: image --- */
    image: function (runtime, args) {
      const el = document.createElement('img');
      el.setAttribute('data-qps-image', 'true');

      function setSource(url) {
        if (!url) return;
        el.src = String(url);
        runtime.pendingPromises.push(new Promise(function (resolve) {
          el.addEventListener('load', resolve, { once: true });
          el.addEventListener('error', resolve, { once: true });
        }));
      }

      if (args && args[0]) {
        setSource(args[0]);
      }

      if (runtime.container) {
        runtime.container.appendChild(el);
      } else {
        document.body.appendChild(el);
      }

      return {
        element: el,
        set src(url) { setSource(url); },
        get src() { return el.src; },
        set alt(text) { el.alt = String(text || ''); },
        get alt() { return el.alt; },
        set class(name) { el.className = String(name || ''); }
      };
    },

    /* --- Canal: js --- */
    js: function (runtime, args) {
      const state = { result: undefined, source: '' };

      function executeCode(jsCode) {
        const cleanCode = String(jsCode || '');
        if (!cleanCode.trim()) return undefined;
        // 'qps' = runtime completo (compatibilidad v3.0)
        const runner = new Function('QPS', 'channels', 'vars', 'qps', cleanCode);
        const res = runner(runtime.api, runtime.channels, runtime.vars, runtime);
        runtime.lastAsync = null;
        state.result = res;
        return res;
      }

      if (args && args[0]) {
        state.source = String(args[0]);
        runtime.scheduleAfterReady(function () {
          executeCode(args[0]);
        });
      }

      return {
        set code(jsCode) {
          state.source = String(jsCode);
          runtime.scheduleAfterReady(function () {
            executeCode(jsCode);
          });
        },
        get code() { return state.source; },
        get result() { return state.result; },
        run: executeCode
      };
    },

    /* --- Canal: math --- */
    math: function () {
      const api = {
        clamp(val, min, max) {
          return Math.min(Math.max(Number(val), Number(min)), Number(max));
        },
        lerp(a, b, t) {
          return Number(a) + (Number(b) - Number(a)) * Number(t);
        },
        map(val, inMin, inMax, outMin, outMax) {
          return ((Number(val) - Number(inMin)) * (Number(outMax) - Number(outMin))) / (Number(inMax) - Number(inMin) || 1) + Number(outMin);
        },
        rms(samples) {
          if (!samples || !samples.length) return 0;
          let sum = 0;
          for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
          return Math.sqrt(sum / samples.length);
        },
        peak(samples) {
          if (!samples || !samples.length) return 0;
          let maxVal = 0;
          for (let i = 0; i < samples.length; i++) {
            const abs = Math.abs(samples[i]);
            if (abs > maxVal) maxVal = abs;
          }
          return maxVal;
        },
        dbToGain(db) {
          return Math.pow(10, Number(db) / 20);
        },
        gainToDb(gain) {
          return 20 * Math.log10(Math.max(1e-6, Number(gain)));
        },
        smooth(prev, next, factor) {
          const f = api.clamp(factor === undefined ? 0.5 : factor, 0, 1);
          return prev * f + next * (1 - f);
        }
      };
      return api;
    },

    /* --- Canal: vectorials (SVG dinámico + SVG/imagen incrustada de v3.0) --- */
    vectorials: function (runtime, args) {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      let wrapper = null;

      function ensureWrapper() {
        if (!wrapper) {
          wrapper = document.createElement('div');
          wrapper.setAttribute('data-qps-vectorial', 'true');
          const host = (runtime && runtime.container) || document.body;
          host.appendChild(wrapper);
        }
        return wrapper;
      }

      function setMarkup(markup) {
        ensureWrapper().innerHTML = String(markup);
      }

      function setImage(url) {
        const w = ensureWrapper();
        w.innerHTML = '';
        const img = document.createElement('img');
        img.src = String(url);
        img.alt = 'vectorial';
        w.appendChild(img);
      }

      if (args && args[0]) {
        const first = String(args[0]);
        if (first.trim().indexOf('<svg') === 0) setMarkup(first);
        else setImage(first);
      }

      return {
        /* v3.0: contenedor con SVG / imagen */
        get element() { return wrapper; },
        set svg(markup) { setMarkup(markup); },
        set html(markup) { setMarkup(markup); },
        set src(url) { setImage(url); },
        set data(url) { setImage(url); },
        set class(name) { ensureWrapper().className = String(name || ''); },

        /* v3.2: utilidades de dibujo */
        createSVG(width, height, parent) {
          const svg = document.createElementNS(SVG_NS, 'svg');
          svg.setAttribute('width', String(width || 300));
          svg.setAttribute('height', String(height || 150));
          svg.setAttribute('viewBox', '0 0 ' + (width || 300) + ' ' + (height || 150));
          if (parent) {
            const host = typeof parent === 'string' ? document.querySelector(parent) : parent;
            if (host) host.appendChild(svg);
          }
          return svg;
        },

        shape(svg, tag, attrs) {
          const el = document.createElementNS(SVG_NS, tag);
          const map = attrs || {};
          Object.keys(map).forEach(function (k) {
            el.setAttribute(k, String(map[k]));
          });
          if (svg) svg.appendChild(el);
          return el;
        },

        renderBars(svg, values, opts) {
          if (!svg || !values) return;
          const options = opts || {};
          const w = Number(options.width || svg.getAttribute('width') || 300);
          const h = Number(options.height || svg.getAttribute('height') || 120);
          const color = options.color || '#e8a33d';
          const gap = Number(options.gap || 2);

          svg.innerHTML = '';
          const count = values.length || 1;
          const barW = Math.max(1, (w / count) - gap);

          for (let i = 0; i < count; i++) {
            const norm = Math.max(0, Math.min(1, Number(values[i] || 0)));
            const barH = Math.max(2, norm * h);
            const rect = document.createElementNS(SVG_NS, 'rect');
            rect.setAttribute('x', String(i * (barW + gap)));
            rect.setAttribute('y', String(h - barH));
            rect.setAttribute('width', String(barW));
            rect.setAttribute('height', String(barH));
            rect.setAttribute('fill', color);
            rect.setAttribute('rx', '2');
            svg.appendChild(rect);
          }
        },

        renderWave(svg, samples, opts) {
          if (!svg || !samples || !samples.length) return;
          const options = opts || {};
          const w = Number(options.width || svg.getAttribute('width') || 300);
          const h = Number(options.height || svg.getAttribute('height') || 120);
          const color = options.color || '#e8a33d';
          const strokeWidth = Number(options.strokeWidth || 2);

          svg.innerHTML = '';
          const mid = h / 2;
          const step = w / Math.max(1, samples.length - 1);
          let d = '';

          for (let i = 0; i < samples.length; i++) {
            const x = i * step;
            const y = mid - (Number(samples[i] || 0) * mid * 0.9);
            d += (i === 0 ? 'M ' : ' L ') + x.toFixed(2) + ' ' + y.toFixed(2);
          }

          const path = document.createElementNS(SVG_NS, 'path');
          path.setAttribute('d', d);
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', color);
          path.setAttribute('stroke-width', String(strokeWidth));
          path.setAttribute('stroke-linecap', 'round');
          svg.appendChild(path);
        }
      };
    },

    /* --- Canal: wasm (WebAssembly) --- */
    wasm: function (runtime, args) {
      let moduleExports = null;
      let srcUrl = null;
      let extraImports = {};

      async function load(url) {
        try {
          srcUrl = String(url);
          const res = await window.fetch(srcUrl);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const bytes = await res.arrayBuffer();
          const imports = {
            env: Object.assign({
              print: function (val) { runtime.out('WASM', val); }
            }, extraImports.env || {})
          };
          Object.keys(extraImports).forEach(function (k) {
            if (k !== 'env') imports[k] = extraImports[k];
          });
          const result = await WebAssembly.instantiate(bytes, imports);
          moduleExports = result.instance.exports;
          runtime.log('WASM', 'Módulo cargado (' + Object.keys(moduleExports).join(', ') + ')');
        } catch (err) {
          console.warn('[QPS:WASM] Error cargando WASM \'' + url + '\': ' + err.message);
        }
      }

      if (args && args[0]) {
        runtime.pendingPromises.push(load(args[0]));
      }

      return {
        get exports() { return moduleExports; },
        get src() { return srcUrl; },
        set src(url) {
          const p = load(url);
          runtime.pendingPromises.push(p);
          runtime.awaitNext(p);
        },
        set imports(obj) { extraImports = obj && typeof obj === 'object' ? obj : {}; },
        get imports() { return extraImports; },
        call(fnName) {
          if (!moduleExports) throw new Error("[QPS:WASM] El módulo aún no está instanciado");
          const fn = moduleExports[fnName];
          if (typeof fn !== 'function') {
            throw new Error("[QPS:WASM] Función '" + fnName + "' no exportada");
          }
          return fn.apply(null, Array.prototype.slice.call(arguments, 1));
        }
      };
    },

    /* --- Canal: api (HTTP / REST / JSON) --- */
    api: function (runtime, args) {
      let baseUrl = (args && args[0]) ? String(args[0]) : '';
      let method = 'GET';
      let headers = {};
      let body = null;
      let data = null;
      let status = 0;
      let ok = false;

      function parseHeaders(h) {
        if (h === null || h === undefined) return {};
        if (typeof h === 'string') {
          try { return JSON.parse(h || '{}'); } catch (_) { return {}; }
        }
        return Object.assign({}, h);
      }

      function looksLikeUrl(v) {
        return typeof v === 'string' && /^(https?:\/\/|\/|\.\.?\/|\?)/i.test(v.trim());
      }

      function resolveUrl(pathOrUrl, params) {
        let url;
        const p = pathOrUrl ? String(pathOrUrl) : '';
        if (!p) url = baseUrl;
        else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p) || p.indexOf('//') === 0) url = p;
        else if (!baseUrl) url = p;
        else if (p.charAt(0) === '?') url = baseUrl + p;
        else url = baseUrl.replace(/\/+$/, '') + '/' + p.replace(/^\/+/, '');

        if (url && params && typeof params === 'object') {
          const qs = new URLSearchParams();
          Object.keys(params).forEach(function (k) {
            if (params[k] !== null && params[k] !== undefined) qs.append(k, String(params[k]));
          });
          const s = qs.toString();
          if (s) url += (url.indexOf('?') === -1 ? '?' : '&') + s;
        }
        return url;
      }

      async function request(opts) {
        const o = opts || {};
        const url = resolveUrl(o.url, o.params);
        if (!url) throw new Error('[QPS:API] No hay URL asignada');

        const m = String(o.method || method || 'GET').toUpperCase();
        const h = Object.assign({}, headers, parseHeaders(o.headers));
        const init = { method: m, headers: h };

        const payload = o.body !== undefined ? o.body : body;
        if (m !== 'GET' && m !== 'HEAD' && payload !== null && payload !== undefined) {
          if (isPlainPayload(payload)) {
            init.body = JSON.stringify(payload);
            const hasCT = Object.keys(h).some(function (k) { return k.toLowerCase() === 'content-type'; });
            if (!hasCT) h['Content-Type'] = 'application/json';
          } else if (typeof payload === 'number' || typeof payload === 'boolean') {
            init.body = String(payload);
          } else {
            init.body = payload; // string, FormData, Blob, URLSearchParams...
          }
        }

        const res = await window.fetch(url, init);
        status = res.status;
        ok = res.ok;
        const ct = res.headers.get('content-type') || '';
        data = ct.indexOf('application/json') !== -1 ? await res.json() : await res.text();
        runtime.log('API', m + ' ' + url + ' -> HTTP ' + res.status);
        return data;
      }

      return {
        get url() { return baseUrl; },
        set url(v) { baseUrl = String(v || ''); },
        get endpoint() { return baseUrl; },
        set endpoint(v) { baseUrl = String(v || ''); },
        get src() { return baseUrl; },
        set src(v) { baseUrl = String(v || ''); },
        get method() { return method; },
        set method(v) { method = String(v || 'GET').toUpperCase(); },
        get headers() { return headers; },
        set headers(v) { headers = parseHeaders(v); },
        get body() { return body; },
        set body(v) { body = v; },
        get data() { return data; },
        get status() { return status; },
        get ok() { return ok; },

        request: request,

        get(pathOrUrl, params) {
          return request({ method: 'GET', url: pathOrUrl, params: params });
        },

        // post(pathOrUrl, payload)  |  post(payload)  [v3.0]  |  post()  [usa api.body]
        post(a, b) {
          let target;
          let payload;
          if (arguments.length >= 2) {
            target = a;
            payload = b;
          } else if (arguments.length === 1) {
            if (looksLikeUrl(a)) target = a;
            else payload = a;
          }
          return request({ method: 'POST', url: target, body: payload });
        },

        // v3.0: api.fetch() / api.send() usan el método configurado
        fetch(url) { return request({ url: url }); },
        send(url) { return request({ url: url }); }
      };
    },

    /* --- Canal: other (lenguajes externos: python, lua, ...) --- */
    other: function (runtime, args) {
      let lang = (args && args[0]) ? String(args[0]) : 'plaintext';
      let source = '';
      let result;
      let element = null;

      async function execute(code, runnerFn) {
        const lng = lang.toLowerCase();
        const runner = typeof runnerFn === 'function' ? runnerFn : runtime.languageRunners.get(lng);

        if (runner) {
          result = await runner(code, runtime);
          runtime.log('OTHER', "Ejecutado bloque '" + lng + "' mediante motor registrado");
          return result;
        }

        if (lng === 'python' && typeof window !== 'undefined' && window.pyodide) {
          result = await window.pyodide.runPythonAsync(code);
          runtime.log('OTHER', 'Ejecutado Python vía Pyodide');
          return result;
        }

        // Respaldo: incrusta <script type="text/lenguaje"> para motores externos
        const script = document.createElement('script');
        script.type = 'text/' + lng;
        script.setAttribute('data-qps-other', lng);
        script.textContent = code;
        document.body.appendChild(script);
        element = script;
        runtime.log('OTHER', "Bloque '" + lng + "' incrustado en el DOM (<script type=\"text/" + lng + "\">)");
        return undefined;
      }

      return {
        get lang() { return lang; },
        set lang(v) { lang = String(v || 'plaintext'); },
        get code() { return source; },
        set code(v) {
          source = String(v);
          runtime.awaitNext(execute(source));
        },
        get result() { return result; },
        get element() { return element; },
        run(customCode, runnerFn) {
          const code = customCode !== undefined && customCode !== null ? String(customCode) : source;
          return execute(code, runnerFn);
        }
      };
    },

    /* --- Canal: audio (Web Audio + elemento <audio> opcional de v3.0) --- */
    audio: function (runtime, args) {
      let audioCtx = null;
      let analyser = null;
      let masterGain = null;
      let freqData = null;
      let timeData = null;
      const activeNodes = new Set();
      const connectedMedia = new WeakSet();

      function ensureContext() {
        if (!audioCtx) {
          audioCtx = runtime.getAudioContext();
          masterGain = audioCtx.createGain();
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 2048;
          analyser.smoothingTimeConstant = 0.82;
          freqData = new Uint8Array(analyser.frequencyBinCount);
          timeData = new Uint8Array(analyser.fftSize);
          masterGain.connect(analyser);
          analyser.connect(audioCtx.destination);
        }
        if (audioCtx.state === 'suspended') {
          audioCtx.resume().catch(function () {});
        }
        return audioCtx;
      }

      const api = {
        get context() {
          return ensureContext();
        },

        connectSource(mediaOrNode) {
          const ctx = ensureContext();
          let src = mediaOrNode;
          if (mediaOrNode instanceof HTMLMediaElement) {
            if (connectedMedia.has(mediaOrNode)) return null;
            src = ctx.createMediaElementSource(mediaOrNode);
            connectedMedia.add(mediaOrNode);
          }
          if (src && typeof src.connect === 'function') {
            src.connect(masterGain);
          }
          return src;
        },

        getDestinationNode() {
          ensureContext();
          return masterGain;
        },

        tone(opts) {
          const options = opts || {};
          const ctx = ensureContext();
          const now = ctx.currentTime;
          const duration = Number(options.duration || 0.35);
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = options.type || 'sine';
          osc.frequency.setValueAtTime(Number(options.freq || 440), now);
          if (options.endFreq) {
            osc.frequency.exponentialRampToValueAtTime(Number(options.endFreq), now + duration);
          }

          const peak = Number(options.gain || 0.25);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), now + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

          osc.connect(gain);
          gain.connect(masterGain);

          activeNodes.add(osc);
          osc.onended = function () {
            activeNodes.delete(osc);
          };

          osc.start(now);
          osc.stop(now + duration + 0.02);
          return osc;
        },

        getFFT(bins) {
          if (!analyser || !freqData) return [];
          analyser.getByteFrequencyData(freqData);
          const targetCount = Number(bins || 64);
          const out = [];
          const step = Math.max(1, Math.floor(freqData.length / targetCount));
          for (let i = 0; i < targetCount; i++) {
            const idx = Math.min(freqData.length - 1, i * step);
            out.push(freqData[idx] / 255);
          }
          runtime.vars['audio.fft'] = out;
          return out;
        },

        getWaveform(samples) {
          if (!analyser || !timeData) return [];
          analyser.getByteTimeDomainData(timeData);
          const count = Number(samples || 128);
          const out = [];
          const step = Math.max(1, Math.floor(timeData.length / count));
          for (let i = 0; i < count; i++) {
            const idx = Math.min(timeData.length - 1, i * step);
            out.push((timeData[idx] - 128) / 128);
          }
          runtime.vars['audio.waveform'] = out;
          return out;
        },

        pipeToMath(transformFn) {
          const samples = api.getWaveform(128);
          const mathCh = runtime.channels.math || ChannelFactories.math(runtime);
          const fn = typeof transformFn === 'function'
            ? transformFn
            : function (vals) {
                return {
                  rms: mathCh.rms(vals),
                  peak: mathCh.peak(vals),
                  samples: vals
                };
              };
          const result = fn(samples, mathCh);
          runtime.vars['audio.math'] = result;
          return result;
        },

        drawSpectrum(target, opts) {
          const options = opts || {};
          const bins = api.getFFT(Number(options.bars || 48));
          const color = options.color || '#e8a33d';
          const width = Number(options.width || 320);
          const height = Number(options.height || 80);

          const el = typeof target === 'string' ? document.querySelector(target) : target;
          if (!el) return bins;

          if (el.tagName === 'CANVAS') {
            const g = el.getContext('2d');
            el.width = width;
            el.height = height;
            g.clearRect(0, 0, width, height);
            const barW = width / Math.max(1, bins.length);
            g.fillStyle = color;
            for (let i = 0; i < bins.length; i++) {
              const h = Math.max(2, bins[i] * height);
              g.fillRect(i * barW + 1, height - h, Math.max(1, barW - 2), h);
            }
            return bins;
          }

          if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
            const vecCh = runtime.channels.vectorials || ChannelFactories.vectorials(runtime);
            vecCh.renderBars(el, bins, { width: width, height: height, color: color });
            return bins;
          }

          return bins;
        },

        setMasterGain(val) {
          ensureContext();
          masterGain.gain.value = Number(val);
        },

        stopAll() {
          activeNodes.forEach(function (node) {
            try { node.stop(); } catch (_) {}
          });
          activeNodes.clear();
        }
      };

      /* v3.0: (call:audio "cancion.mp3" as music) -> también controla un <audio>.
         El elemento se crea de forma diferida, así el uso solo como motor Web Audio no cambia. */
      let mediaEl = null;
      function getMediaEl() {
        if (!mediaEl) {
          mediaEl = document.createElement('audio');
          mediaEl.setAttribute('data-qps-audio', 'true');
          (runtime.container || document.body).appendChild(mediaEl);
        }
        return mediaEl;
      }
      applyMixin(api, mediaMixin(runtime, getMediaEl, { boost: 1, gain: null }));
      if (args && args[0]) api.src = args[0];

      return api;
    },

    /* --- Canal: storage --- */
    storage: function (runtime, args) {
      const prefix = (args && args[0]) ? String(args[0]) : 'qps_store';
      const ns = prefix + ':';
      const DB_NAME = 'QMediaScriptStorageDB_v32';
      const STORE_NAME = 'blobs';

      function openDB() {
        return new Promise(function (resolve, reject) {
          if (!window.indexedDB) return reject(new Error('[QPS:Storage] IndexedDB no disponible'));
          const req = window.indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = function (e) {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME);
            }
          };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
        });
      }

      return {
        set(key, value) {
          try {
            window.localStorage.setItem(ns + key, JSON.stringify(value));
            return true;
          } catch (_) {
            return false;
          }
        },

        get(key, fallback) {
          try {
            const raw = window.localStorage.getItem(ns + key);
            if (raw === null) return fallback !== undefined ? fallback : null;
            return JSON.parse(raw);
          } catch (_) {
            return fallback !== undefined ? fallback : null;
          }
        },

        remove(key) {
          try { window.localStorage.removeItem(ns + key); } catch (_) {}
        },

        clearNamespace() {
          try {
            const toDelete = [];
            for (let i = 0; i < window.localStorage.length; i++) {
              const k = window.localStorage.key(i);
              if (k && k.indexOf(ns) === 0) toDelete.push(k);
            }
            toDelete.forEach(function (k) { window.localStorage.removeItem(k); });
          } catch (_) {}
        },

        async putBinary(key, data) {
          const db = await openDB();
          return new Promise(function (resolve, reject) {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(data, ns + key);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { reject(tx.error); };
          });
        },

        async getBinary(key) {
          const db = await openDB();
          return new Promise(function (resolve, reject) {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(ns + key);
            req.onsuccess = function () { resolve(req.result || null); };
            req.onerror = function () { reject(req.error); };
          });
        },

        async deleteBinary(key) {
          const db = await openDB();
          return new Promise(function (resolve, reject) {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(ns + key);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { reject(tx.error); };
          });
        }
      };
    },

    /* --- Canal: net --- */
    net: function () {
      return {
        async fetchJSON(url, init) {
          const res = await window.fetch(url, init);
          if (!res.ok) throw new Error('[QPS:Net] HTTP ' + res.status);
          return res.json();
        },

        async fetchText(url, init) {
          const res = await window.fetch(url, init);
          if (!res.ok) throw new Error('[QPS:Net] HTTP ' + res.status);
          return res.text();
        },

        async fetchBlob(url, init) {
          const res = await window.fetch(url, init);
          if (!res.ok) throw new Error('[QPS:Net] HTTP ' + res.status);
          return res.blob();
        },

        socket(url, handlers) {
          const h = handlers || {};
          const ws = new window.WebSocket(url);
          ws.addEventListener('open', function (ev) { if (h.onOpen) h.onOpen(ev, ws); });
          ws.addEventListener('message', function (ev) { if (h.onMessage) h.onMessage(ev.data, ws); });
          ws.addEventListener('close', function (ev) { if (h.onClose) h.onClose(ev, ws); });
          ws.addEventListener('error', function (ev) { if (h.onError) h.onError(ev, ws); });
          return {
            raw: ws,
            send(payload) {
              if (ws.readyState === window.WebSocket.OPEN) {
                ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
              }
            },
            close() {
              ws.close();
            }
          };
        }
      };
    },

    /* --- Canal: stream --- */
    stream: function (runtime) {
      const pipes = [];
      const subscribers = [];

      const api = {
        pipe(fn) {
          if (typeof fn === 'function') pipes.push(fn);
          return api;
        },

        subscribe(fn) {
          if (typeof fn === 'function') subscribers.push(fn);
          return api;
        },

        clearPipes() {
          pipes.length = 0;
        },

        push(chunk) {
          let current = chunk;
          for (let i = 0; i < pipes.length; i++) {
            current = pipes[i](current);
            if (current === undefined || current === null) return null;
          }
          runtime.vars['stream.last'] = current;
          for (let j = 0; j < subscribers.length; j++) {
            subscribers[j](current);
          }
          return current;
        },

        attachMedia(qplayInstance, source) {
          if (!qplayInstance || typeof qplayInstance.loadPlaylist !== 'function') return null;
          const list = Array.isArray(source) ? source : [source];
          return qplayInstance.loadPlaylist(list, 0);
        }
      };

      return api;
    },

    /* --- Canal: input --- */
    input: function (runtime, args) {
      const selector = args && args[0] ? String(args[0]) : null;
      const targetEl = selector ? document.querySelector(selector) : null;
      const root = targetEl || window;
      const touchRoot = targetEl || document;

      const keysDown = new Set();
      const keyListeners = new Map();
      const gestureListeners = [];

      root.addEventListener('keydown', function (e) {
        const code = e.code || e.key;
        keysDown.add(code);
        const list = keyListeners.get(code) || [];
        for (let i = 0; i < list.length; i++) list[i](e);
      });

      root.addEventListener('keyup', function (e) {
        keysDown.delete(e.code || e.key);
      });

      let touchStartX = 0;
      let touchStartY = 0;
      let touchStartTime = 0;

      touchRoot.addEventListener('touchstart', function (e) {
        if (!e.touches || !e.touches.length) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      }, { passive: true });

      touchRoot.addEventListener('touchend', function (e) {
        if (!e.changedTouches || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        const dt = Date.now() - touchStartTime;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        let gesture = null;
        if (absX < 12 && absY < 12 && dt < 260) {
          gesture = { type: 'tap', x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
        } else if (absX > 45 && absX > absY) {
          gesture = { type: dx > 0 ? 'swipe-right' : 'swipe-left', dx: dx, dy: dy };
        } else if (absY > 45 && absY > absX) {
          gesture = { type: dy > 0 ? 'swipe-down' : 'swipe-up', dx: dx, dy: dy };
        }

        if (gesture) {
          for (let i = 0; i < gestureListeners.length; i++) gestureListeners[i](gesture, e);
        }
      }, { passive: true });

      return {
        onKey(code, cb) {
          if (!keyListeners.has(code)) keyListeners.set(code, []);
          keyListeners.get(code).push(cb);
        },

        isDown(code) {
          return keysDown.has(code);
        },

        onGesture(cb) {
          if (typeof cb === 'function') gestureListeners.push(cb);
        },

        getGamepad(index) {
          const pads = navigator.getGamepads ? navigator.getGamepads() : [];
          const pad = pads[Number(index || 0)];
          if (!pad) return null;
          return {
            id: pad.id,
            axes: Array.prototype.slice.call(pad.axes),
            buttons: Array.prototype.map.call(pad.buttons, function (b) {
              return { pressed: b.pressed, value: b.value };
            })
          };
        }
      };
    },

    /* --- Canal: recording --- */
    recording: function () {
      let recorder = null;
      let chunks = [];
      let activeStream = null;
      let isRecording = false;

      function pickMimeType(hasVideo) {
        const candidates = hasVideo
          ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
          : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
        if (!window.MediaRecorder || !window.MediaRecorder.isTypeSupported) return '';
        for (let i = 0; i < candidates.length; i++) {
          if (window.MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
        }
        return '';
      }

      return {
        startFromStream(mediaStream, opts) {
          const options = opts || {};
          if (!mediaStream) throw new Error('[QPS:Recording] No hay MediaStream disponible.');
          if (isRecording) return false;

          chunks = [];
          activeStream = mediaStream;
          const hasVideo = mediaStream.getVideoTracks().length > 0;
          const mimeType = options.mimeType || pickMimeType(hasVideo);

          recorder = mimeType
            ? new window.MediaRecorder(mediaStream, { mimeType: mimeType })
            : new window.MediaRecorder(mediaStream);

          recorder.ondataavailable = function (ev) {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.start(Number(options.timeslice || 250));
          isRecording = true;
          return true;
        },

        startFromElement(el, extraAudioStream) {
          const target = typeof el === 'string' ? document.querySelector(el) : el;
          if (!target) throw new Error('[QPS:Recording] Elemento no encontrado.');

          const stream = typeof target.captureStream === 'function'
            ? target.captureStream()
            : (typeof target.mozCaptureStream === 'function' ? target.mozCaptureStream() : null);

          if (!stream) throw new Error('[QPS:Recording] captureStream no soportado en este elemento.');

          if (extraAudioStream && extraAudioStream.getAudioTracks) {
            extraAudioStream.getAudioTracks().forEach(function (t) {
              stream.addTrack(t);
            });
          }
          return this.startFromStream(stream);
        },

        stop() {
          return new Promise(function (resolve, reject) {
            if (!recorder || !isRecording) {
              return reject(new Error('[QPS:Recording] No hay grabación activa.'));
            }
            recorder.onstop = function () {
              const type = recorder.mimeType || 'video/webm';
              const blob = new Blob(chunks, { type: type });
              chunks = [];
              isRecording = false;
              recorder = null;
              resolve(blob);
            };
            recorder.onerror = function (err) {
              isRecording = false;
              reject(err);
            };
            recorder.stop();
          });
        },

        downloadBlob(blob, filename) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename || 'qps-recording.webm';
          a.click();
          setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        },

        status() {
          return {
            recording: isRecording,
            hasStream: Boolean(activeStream)
          };
        }
      };
    }
  };

  /* ==========================================================================
     5. RUNTIME E INTÉRPRETE (QPSRuntime)
     ========================================================================== */

  // Permite channels.get('x') / vars.get('x') como en v3.0 (no enumerables)
  function addMapHelpers(obj) {
    const helpers = {
      get: function (k) { return obj[k]; },
      set: function (k, v) { obj[k] = v; return obj; },
      has: function (k) { return hasOwn(obj, k); },
      delete: function (k) { return delete obj[k]; }
    };
    Object.keys(helpers).forEach(function (name) {
      Object.defineProperty(obj, name, {
        value: helpers[name],
        enumerable: false,
        writable: true,
        configurable: true
      });
    });
    return obj;
  }

  class QPSRuntime {
    constructor(options) {
      const opts = options || {};
      this.version = QPS_VERSION;
      this.container = opts.container || null;
      this.logger = opts.logger || (opts.debug ? console.log : null);
      this.channels = addMapHelpers({});
      this.vars = addMapHelpers({});
      this.loadedScripts = new Set();
      this.pendingPromises = [];
      this.postReadyQueue = [];
      this.isReady = false;
      this.readyState = 'idle';
      this.selected = null;
      this.audioCtx = null;
      this.lastAsync = null;
      this.languageRunners = new Map();

      GlobalLanguages.forEach((fn, name) => { this.languageRunners.set(name, fn); });
      if (opts.languages && typeof opts.languages === 'object') {
        Object.keys(opts.languages).forEach((name) => this.registerLanguage(name, opts.languages[name]));
      }

      const self = this;
      this.api = {
        version: QPS_VERSION,
        runtime: self,
        getChannel: function (name) {
          return self.channels[name] || null;
        },
        use: function (name, args) {
          if (!hasOwn(ChannelFactories, name)) throw new Error('[QPS] Canal desconocido: ' + name);
          if (!self.channels[name]) {
            self.channels[name] = ChannelFactories[name](self, args || []);
          }
          return self.channels[name];
        },
        setVar: function (k, v) {
          self.vars[k] = v;
        },
        getVar: function (k) {
          return self.vars[k];
        },
        registerLanguage: function (name, fn) {
          self.registerLanguage(name, fn);
        }
      };
    }

    /* ---------- utilidades ---------- */
    log(tag, msg) {
      if (this.logger) this.logger('[QPS:' + tag + '] ' + msg);
    }

    // Salida visible siempre (print, wasm env.print)
    out(tag, msg) {
      (this.logger || console.log)('[QPS:' + tag + '] ' + msg);
    }

    registerLanguage(langName, runnerFn) {
      this.languageRunners.set(String(langName).toLowerCase(), runnerFn);
    }

    getAudioContext() {
      if (!this.audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) throw new Error('[QPS] Web Audio API no disponible');
        this.audioCtx = new Ctx();
      }
      return this.audioCtx;
    }

    scheduleAfterReady(fn) {
      if (this.isReady) {
        fn();
      } else {
        this.postReadyQueue.push(fn);
      }
    }

    // Registra una promesa que la siguiente sentencia declarativa espera (set de wasm.src, other.code...)
    awaitNext(promise) {
      promise.catch(function () {});
      this.lastAsync = promise;
      return promise;
    }

    async flushAsync() {
      if (this.lastAsync) {
        const p = this.lastAsync;
        this.lastAsync = null;
        await p;
      }
    }

    async finishReady(state) {
      if (state) this.readyState = state;
      if (this.pendingPromises.length > 0) {
        const list = this.pendingPromises;
        this.pendingPromises = [];
        await Promise.all(list);
      }
      this.isReady = true;
      while (this.postReadyQueue.length > 0) {
        const task = this.postReadyQueue.shift();
        task();
      }
    }

    getChannel(name, line) {
      const ch = this.channels[name];
      if (!ch) {
        throw new Error('[Línea ' + (line || '?') + "] Canal '" + name + "' no ha sido invocado con (call:...)");
      }
      return ch;
    }

    /* ---------- ejecución ---------- */
    async execBlock(stmts) {
      for (let i = 0; i < stmts.length; i++) {
        await this.evalNode(stmts[i]);
      }
    }

    async executeAST(ast) {
      await this.execBlock(ast);
      if (!this.isReady) {
        await this.finishReady();
      }
    }

    async runSource(source) {
      const lexer = new QPSLexer(source);
      const tokens = lexer.tokenize();
      const parser = new QPSParser(tokens);
      const ast = parser.parse();
      await this.executeAST(ast);
      return this.api;
    }

    // Compatibilidad v3.0
    async execute(source) {
      await this.runSource(source);
      return this;
    }

    async loadFile(url) {
      this.log('FILE', 'Cargando script: ' + url);
      const res = await fetch(url);
      if (!res.ok) throw new Error('[QPS:FILE] Error HTTP ' + res.status + ' al cargar ' + url);
      const code = await res.text();
      return this.execute(code);
    }

    async resolveArg(a) {
      if (a && typeof a === 'object' && hasOwn(a, '__ident')) {
        return hasOwn(this.vars, a.__ident) ? this.vars[a.__ident] : a.__ident;
      }
      return a;
    }

    async evalArgs(list) {
      const out = [];
      for (let i = 0; i < list.length; i++) out.push(await this.evalExpr(list[i]));
      return out;
    }

    async setProp(ch, propPath, value) {
      const parts = String(propPath).split('.');
      let obj = ch;
      for (let i = 0; i < parts.length - 1; i++) {
        obj = obj[parts[i]];
        if (obj === null || obj === undefined) {
          throw new Error("[QPS] Propiedad inexistente en la ruta '" + propPath + "'");
        }
      }
      const last = parts[parts.length - 1];
      // canal.seek = 30 / ui.append = "<b>" -> si es método, se invoca con el valor
      if (typeof obj[last] === 'function') {
        return obj[last](value);
      }
      obj[last] = value;
      return value;
    }

    async runCommand(ch, command, args, line) {
      const fn = ch[command];

      if (typeof fn === 'function') {
        if (command === 'play') {
          try {
            const r = fn.call(ch);
            if (r && typeof r.then === 'function') await r;
          } catch (e) {
            console.warn('[QPS] ' + e.message);
          }
          return undefined;
        }
        if (command === 'pause' || command === 'stop') {
          return fn.call(ch);
        }
        return await fn.apply(ch, args);
      }

      // WASM: modulo.sumar(2, 3)
      if (ch.exports && typeof ch.exports[command] === 'function') {
        return ch.exports[command].apply(null, args);
      }

      if (command === 'load' && args[0] !== undefined) {
        return this.setProp(ch, 'src', args[0]);
      }

      if (command === 'clear' && ch.element) {
        ch.element.innerHTML = '';
        return undefined;
      }

      throw new Error('[Línea ' + (line || '?') + "] Comando no soportado: '" + command + "'");
    }

    async evalNode(node) {
      switch (node.type) {
        case 'CallDirective': {
          if (!hasOwn(ChannelFactories, node.channel)) {
            throw new Error('[Línea ' + node.line + '] Canal no soportado: ' + node.channel);
          }
          const args = [];
          for (let i = 0; i < node.args.length; i++) args.push(await this.resolveArg(node.args[i]));
          const instance = ChannelFactories[node.channel](this, args);
          this.channels[node.alias] = instance;
          if (!this.channels[node.channel]) {
            this.channels[node.channel] = instance;
          }
          this.selected = node.alias;
          this.log('CALL', '(' + node.channel + ") -> canal '" + node.alias + "'");
          return instance;
        }

        case 'ReadyDirective': {
          this.log('STATE', 'ready for ' + node.state);
          await this.finishReady(node.state);
          return undefined;
        }

        case 'SelectStmt': {
          if (!this.channels[node.target]) {
            throw new Error('[Línea ' + node.line + "] Canal '" + node.target + "' no existe");
          }
          this.selected = node.target;
          return undefined;
        }

        case 'WaitStmt': {
          const sec = await this.evalExpr(node.duration);
          await new Promise(function (r) { setTimeout(r, Number(sec) * 1000); });
          return undefined;
        }

        case 'VarDecl': {
          const v = await this.evalExpr(node.expr);
          if (node.name === 'selected') this.selected = v;
          else this.vars[node.name] = v;
          return v;
        }

        case 'Assignment': {
          // Variable simple: x = valor
          if (node.isVar) {
            if (node.target === 'selected') {
              this.selected = await this.evalExpr(node.expr);
              return undefined;
            }
            const v = await this.evalExpr(node.expr);
            this.vars[node.target] = v;
            this.vars[node.target + '.value'] = v;
            const chv = this.channels[node.target];
            if (chv && typeof chv === 'object') chv.value = v;
            return v;
          }

          const ch = this.channels[node.target];

          // canal.ps = play()
          if (ch && node.property === 'ps' && node.expr.type === 'FuncExpr') {
            const cmdArgs = await this.evalArgs(node.expr.args);
            const r = await this.runCommand(ch, node.expr.name, cmdArgs, node.line);
            await this.flushAsync();
            return r;
          }

          const value = await this.evalExpr(node.expr);

          if (!ch) {
            this.vars[node.target + '.' + node.property] = value;
            return value;
          }

          await this.setProp(ch, node.property, value);
          await this.flushAsync();
          return value;
        }

        case 'MethodCall': {
          const ch = this.getChannel(node.target, node.line);
          const args = await this.evalArgs(node.args);
          const r = await this.runCommand(ch, node.method, args, node.line);
          await this.flushAsync();
          return r;
        }

        case 'FuncCall': {
          const args = await this.evalArgs(node.args);
          return this.callBuiltin(node.name, args, node.line);
        }

        case 'EventListener': {
          const ch = this.getChannel(node.target, node.line);
          const el = ch.element;
          if (el && typeof el.addEventListener === 'function') {
            const self = this;
            el.addEventListener(node.event, function () {
              self.execBlock(node.body).catch(function (err) { console.error(err); });
            });
            this.log('EVENT', "Escuchando '" + node.target + '.' + node.event + "'");
          } else {
            console.warn("[QPS] El canal '" + node.target + "' no tiene elemento DOM para escuchar '" + node.event + "'");
          }
          return undefined;
        }

        case 'DomBindStmt': {
          const selector = await this.evalExpr(node.selector);
          const event = await this.evalExpr(node.event);
          const root = this.container || document;
          const targets = root.querySelectorAll(selector);
          const self = this;
          targets.forEach(function (el) {
            el.addEventListener(event, function () {
              self.execBlock(node.body).catch(function (err) { console.error(err); });
            });
          });
          this.log('BIND', "Conectado '" + selector + "' al evento '" + event + "' (" + targets.length + ' elementos)');
          return undefined;
        }

        case 'IfStmt': {
          const cond = await this.evalExpr(node.test);
          const branch = cond ? node.consequent : node.alternate;
          if (branch) await this.execBlock(branch);
          return undefined;
        }

        case 'RepeatStmt': {
          const count = await this.evalExpr(node.count);
          for (let i = 0; i < count; i++) {
            await this.execBlock(node.body);
          }
          return undefined;
        }

        default:
          return undefined;
      }
    }

    async evalExpr(expr) {
      switch (expr.type) {
        case 'Literal':
          return expr.value;

        case 'Identifier':
          if (expr.name === 'selected') return this.selected;
          if (hasOwn(this.vars, expr.name)) return this.vars[expr.name];
          return expr.name; // canal o texto sin comillas

        case 'MemberExpr': {
          const key = expr.object + '.' + expr.prop;
          const ch = this.channels[expr.object];
          if (!ch) return this.vars[key];
          const parts = expr.prop.split('.');
          let val = ch;
          for (let i = 0; i < parts.length; i++) {
            if (val === null || val === undefined) break;
            val = val[parts[i]];
          }
          if (val === undefined && hasOwn(this.vars, key)) return this.vars[key];
          if (val === undefined && ch.element) {
            if (expr.prop === 'time') return ch.element.currentTime || 0;
            if (expr.prop === 'duration') return ch.element.duration || 0;
          }
          return val;
        }

        case 'MemberCallExpr': {
          const ch = this.getChannel(expr.object);
          const args = await this.evalArgs(expr.args);
          return this.runCommand(ch, expr.method, args);
        }

        case 'FuncExpr': {
          const args = await this.evalArgs(expr.args);
          return this.callBuiltin(expr.name, args);
        }

        case 'UnaryExpr': {
          const v = await this.evalExpr(expr.arg);
          return expr.op === '-' ? -v : !v;
        }

        case 'BinaryExpr': {
          if (expr.op === '&&') {
            const l = await this.evalExpr(expr.left);
            return l ? this.evalExpr(expr.right) : l;
          }
          if (expr.op === '||') {
            const l = await this.evalExpr(expr.left);
            return l ? l : this.evalExpr(expr.right);
          }
          const l = await this.evalExpr(expr.left);
          const r = await this.evalExpr(expr.right);
          switch (expr.op) {
            case '+': return l + r;
            case '-': return l - r;
            case '*': return l * r;
            case '/': return l / r;
            case '==': return l === r;
            case '!=': return l !== r;
            case '<': return l < r;
            case '>': return l > r;
            case '<=': return l <= r;
            case '>=': return l >= r;
            default: return undefined;
          }
        }

        default:
          return undefined;
      }
    }

    async callBuiltin(name, args, line) {
      switch (name) {
        case 'print':
          this.out('OUT', args.map(function (v) { return typeof v === 'object' ? JSON.stringify(v) : v; }).join(' '));
          return args[0];

        case 'alert':
          if (typeof alert !== 'undefined') alert(args.join(' '));
          return undefined;

        case 'json': {
          // json(objeto, "ruta.prop") -> extrae campos anidados de respuestas de call:api
          let obj = typeof args[0] === 'string' ? JSON.parse(args[0]) : args[0];
          if (args[1]) {
            const keys = String(args[1]).split('.');
            for (let i = 0; i < keys.length; i++) {
              obj = obj === null || obj === undefined ? undefined : obj[keys[i]];
            }
          }
          return obj;
        }

        case 'random': {
          const min = args[0] !== undefined ? Number(args[0]) : 0;
          const max = args[1] !== undefined ? Number(args[1]) : 100;
          return Math.floor(Math.random() * (max - min + 1)) + min;
        }

        case 'time': {
          const ch = this.getChannel(args[0] || this.selected, line);
          if (typeof ch.time === 'number') return ch.time;
          return ch.element && ch.element.currentTime ? ch.element.currentTime : 0;
        }

        case 'snapshot': {
          const ch = this.getChannel(args[0] || this.selected, line);
          const el = ch.element;
          if (el && el.tagName === 'VIDEO') {
            const canvas = document.createElement('canvas');
            canvas.width = el.videoWidth || 640;
            canvas.height = el.videoHeight || 360;
            canvas.getContext('2d').drawImage(el, 0, 0);
            return canvas.toDataURL('image/png');
          }
          return '';
        }

        case 'fade': {
          // fade(canal, volumenDestino%, segundos)
          const ch = this.getChannel(args[0], line);
          const target = Number(args[1] !== undefined ? args[1] : 0);
          const dur = Number(args[2] !== undefined ? args[2] : 1) * 1000;
          const startPct = (Number(ch.volume) || 0) * 100;
          const steps = 20;
          const stepTime = dur / steps;
          for (let i = 1; i <= steps; i++) {
            const p = startPct + (target - startPct) * (i / steps);
            ch.volume = p > 100 ? p : Math.max(0, p) / 100;
            await new Promise(function (r) { setTimeout(r, stepTime); });
          }
          return undefined;
        }

        case 'play':
        case 'pause':
        case 'stop':
          return { __action: name, args: args };

        default:
          throw new Error('[Línea ' + (line || '?') + "] Función nativa desconocida: '" + name + "'");
      }
    }
  }

  /* ==========================================================================
     6. AUTO-INICIALIZADOR PARA <script type="text/qps">
     ========================================================================== */
  async function bootQPS() {
    const scripts = document.querySelectorAll('script[type="text/qps"]');
    for (let i = 0; i < scripts.length; i++) {
      const tag = scripts[i];
      const runtime = new QPSRuntime();
      global.QPS = runtime.api;
      global.QPSChannels = runtime.channels;

      if (tag.src) {
        runtime.log('FILE', 'Cargando script: ' + tag.src);
        const response = await fetch(tag.src);
        if (!response.ok) {
          throw new Error('[QPS:FILE] Error HTTP ' + response.status + ' al cargar ' + tag.src);
        }
        const code = await response.text();
        await runtime.runSource(code);
      } else {
        await runtime.runSource(tag.textContent || '');
      }
    }
  }

  global.QPSRuntime = QPSRuntime; // compatibilidad v3.0 (new QPSRuntime().execute(...))
  global.QMediaScript = {
    version: QPS_VERSION,
    Lexer: QPSLexer,
    Parser: QPSParser,
    Runtime: QPSRuntime,
    Channels: ChannelFactories,
    registerLanguage: function (name, fn) {
      GlobalLanguages.set(String(name).toLowerCase(), fn);
    },
    run: async function (code, options) {
      const rt = new QPSRuntime(options);
      global.QPS = rt.api;
      global.QPSChannels = rt.channels;
      return rt.runSource(code);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      bootQPS().catch(function (err) { console.error(err); });
    });
  } else {
    bootQPS().catch(function (err) { console.error(err); });
  }
})(window);
