/**
 * QMediaScript (QPS) Runtime & Interpreter — v3.2
 * Lenguaje declarativo multimedia para navegador
 * © Quail Software
 */
(function (global) {
  'use strict';

  const QPS_VERSION = '3.2.0';

  /* ==========================================================================
     1. LEXER (Tokenizador con soporte para comentarios, bloques ``, "", '', $)
     ========================================================================== */
  const TokenType = {
    LPAREN: 'LPAREN',
    RPAREN: 'RPAREN',
    COLON: 'COLON',
    DOT: 'DOT',
    EQUALS: 'EQUALS',
    SEMI: 'SEMI',
    COMMA: 'COMMA',
    IDENT: 'IDENT',
    STRING: 'STRING',
    NUMBER: 'NUMBER',
    BOOL: 'BOOL',
    EOF: 'EOF'
  };

  class QPSLexer {
    constructor(source) {
      this.src = String(source || '');
      this.pos = 0;
      this.line = 1;
    }

    peek(offset) {
      return this.src[this.pos + (offset || 0)] || '';
    }

    advance() {
      const ch = this.src[this.pos++];
      if (ch === '\n') this.line++;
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

        // Símbolos estructurales
        if (ch === '(') { tokens.push({ type: TokenType.LPAREN, value: '(', line: this.line }); this.advance(); continue; }
        if (ch === ')') { tokens.push({ type: TokenType.RPAREN, value: ')', line: this.line }); this.advance(); continue; }
        if (ch === ':') { tokens.push({ type: TokenType.COLON, value: ':', line: this.line }); this.advance(); continue; }
        if (ch === '.') { tokens.push({ type: TokenType.DOT, value: '.', line: this.line }); this.advance(); continue; }
        if (ch === '=') { tokens.push({ type: TokenType.EQUALS, value: '=', line: this.line }); this.advance(); continue; }
        if (ch === ';') { tokens.push({ type: TokenType.SEMI, value: ';', line: this.line }); this.advance(); continue; }
        if (ch === ',') { tokens.push({ type: TokenType.COMMA, value: ',', line: this.line }); this.advance(); continue; }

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
          tokens.push({ type: TokenType.STRING, value: value, line: startLine });
          continue;
        }

        // Números (enteros, decimales y negativos)
        if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(this.peek(1)))) {
          const startLine = this.line;
          let numStr = '';
          if (this.peek() === '-') numStr += this.advance();
          while (this.pos < this.src.length && /[0-9.]/.test(this.peek())) {
            numStr += this.advance();
          }
          tokens.push({ type: TokenType.NUMBER, value: Number(numStr), line: startLine });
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
            tokens.push({ type: TokenType.BOOL, value: ident === 'true', line: startLine });
          } else {
            tokens.push({ type: TokenType.IDENT, value: ident, line: startLine });
          }
          continue;
        }

        throw new SyntaxError('[Línea ' + this.line + "] Carácter inesperado: '" + ch + "'");
      }

      tokens.push({ type: TokenType.EOF, value: null, line: this.line });
      return tokens;
    }
  }

  /* ==========================================================================
     2. PARSER (Construcción del AST de QMediaScript)
     ========================================================================== */
  class QPSParser {
    constructor(tokens) {
      this.tokens = tokens;
      this.pos = 0;
    }

    current() {
      return this.tokens[this.pos] || { type: TokenType.EOF, value: null, line: 0 };
    }

    consume(type, expectedMsg) {
      const tok = this.current();
      if (tok.type !== type) {
        throw new SyntaxError('[Línea ' + tok.line + '] Se esperaba ' + (expectedMsg || type) + ', se encontró ' + tok.type);
      }
      this.pos++;
      return tok;
    }

    parse() {
      const statements = [];

      while (this.current().type !== TokenType.EOF) {
        const tok = this.current();

        // Ignorar puntos y comas sueltos
        if (tok.type === TokenType.SEMI) {
          this.pos++;
          continue;
        }

        // Directiva: (call:canal ["arg1", ...] [as alias])
        if (tok.type === TokenType.LPAREN) {
          statements.push(this.parseCallDirective());
          continue;
        }

        // Directiva: ready for play;
        if (tok.type === TokenType.IDENT && tok.value === 'ready') {
          statements.push(this.parseReadyDirective());
          continue;
        }

        // Asignación: destino.propiedad = valor
        if (tok.type === TokenType.IDENT) {
          statements.push(this.parseAssignment());
          continue;
        }

        throw new SyntaxError('[Línea ' + tok.line + '] Instrucción no reconocida: ' + tok.value);
      }

      return statements;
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

        if (cur.type === TokenType.STRING || cur.type === TokenType.NUMBER || cur.type === TokenType.BOOL) {
          args.push(cur.value);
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
      const forTok = this.consume(TokenType.IDENT, "'for'");
      const playTok = this.consume(TokenType.IDENT, "'play'");

      if (forTok.value !== 'for' || playTok.value !== 'play') {
        throw new SyntaxError('[Línea ' + readyTok.line + "] Sintaxis inválida, se esperaba 'ready for play;'");
      }
      if (this.current().type === TokenType.SEMI) this.pos++;

      return {
        type: 'ReadyDirective',
        line: readyTok.line
      };
    }

    parseAssignment() {
      const targetTok = this.consume(TokenType.IDENT, 'identificador');
      const path = [targetTok.value];

      while (this.current().type === TokenType.DOT) {
        this.pos++;
        const propTok = this.consume(TokenType.IDENT, 'propiedad');
        path.push(propTok.value);
      }

      this.consume(TokenType.EQUALS, "'='");

      const valTok = this.current();
      if (
        valTok.type !== TokenType.STRING &&
        valTok.type !== TokenType.NUMBER &&
        valTok.type !== TokenType.BOOL
      ) {
        throw new SyntaxError('[Línea ' + valTok.line + '] Se esperaba un valor literal después de =');
      }
      this.pos++;
      if (this.current().type === TokenType.SEMI) this.pos++;

      return {
        type: 'Assignment',
        target: path[0],
        property: path.slice(1).join('.') || 'value',
        value: valTok.value,
        line: targetTok.line
      };
    }
  }

  /* ==========================================================================
     3. REGISTRO DE CANALES NATIVOS (v3.2 — Todos los canales incluidos)
     ========================================================================== */
  const ChannelFactories = {
    /* --- Canal: favicon --- */
    favicon: function (runtime, args) {
      function applyFaviconHref(href) {
        let link = document.querySelector('link[rel="icon"]');
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = href;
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
        }
      };
    },

    /* --- Canal: cdn --- */
    cdn: function (runtime, args) {
      const loadedUrls = runtime.loadedScripts;

      function loadScript(url) {
        const cleanUrl = String(url || '').trim();
        if (!cleanUrl) return Promise.resolve();
        if (loadedUrls.has(cleanUrl)) return Promise.resolve();

        return new Promise(function (resolve, reject) {
          const existing = document.querySelector('script[src="' + cleanUrl + '"]');
          if (existing) {
            loadedUrls.add(cleanUrl);
            return resolve();
          }
          const script = document.createElement('script');
          script.src = cleanUrl;
          script.async = false;
          script.onload = function () {
            loadedUrls.add(cleanUrl);
            resolve();
          };
          script.onerror = function () {
            reject(new Error('[QPS:CDN] No se pudo cargar: ' + cleanUrl));
          };
          document.head.appendChild(script);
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

      function setSource(url) {
        if (!url) return;
        el.src = String(url);
        runtime.pendingPromises.push(new Promise(function (resolve) {
          el.addEventListener('loadedmetadata', resolve, { once: true });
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
        set volume(val) { el.volume = Math.max(0, Math.min(1, Number(val))); },
        get volume() { return el.volume; },
        set loop(flag) { el.loop = Boolean(flag); },
        get loop() { return el.loop; },
        set muted(flag) { el.muted = Boolean(flag); },
        get muted() { return el.muted; },
        play() { return el.play(); },
        pause() { el.pause(); },
        stop() {
          el.pause();
          el.currentTime = 0;
        },
        seek(seconds) {
          el.currentTime = Number(seconds || 0);
        }
      };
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
        get alt() { return el.alt; }
      };
    },

    /* --- Canal: js --- */
    js: function (runtime, args) {
      function executeCode(jsCode) {
        const cleanCode = String(jsCode || '');
        if (!cleanCode.trim()) return;
        const runner = new Function('QPS', 'channels', 'vars', cleanCode);
        runner(runtime.api, runtime.channels, runtime.vars);
      }

      if (args && args[0]) {
        runtime.scheduleAfterReady(function () {
          executeCode(args[0]);
        });
      }

      return {
        set code(jsCode) {
          runtime.scheduleAfterReady(function () {
            executeCode(jsCode);
          });
        },
        run: executeCode
      };
    },

    /* --- Canal: math (Operaciones matemáticas, DSP, vectores y rangos) --- */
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

    /* --- Canal: vectorials (Gráficos SVG dinámicos y dibujo en Canvas 2D) --- */
    vectorials: function () {
      const SVG_NS = 'http://www.w3.org/2000/svg';

      return {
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

    /* --- Canal: audio (Síntesis, FFT, forma de onda y enlace con math/vectorials) --- */
    audio: function (runtime) {
      let audioCtx = null;
      let analyser = null;
      let masterGain = null;
      let freqData = null;
      let timeData = null;
      const activeNodes = new Set();
      const connectedMedia = new WeakSet();

      function ensureContext() {
        if (!audioCtx) {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          audioCtx = new AudioContextClass();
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

      return api;
    },

    /* --- Canal: storage (Persistencia local clave-valor e IndexedDB) --- */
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

    /* --- Canal: net (HTTP fetch y WebSockets en tiempo real) --- */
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

    /* --- Canal: stream (Tuberías de datos en vivo y enlace multimedia) --- */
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

    /* --- Canal: input (Teclado, ratón, gestos táctiles y gamepads) --- */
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
            buttons: pad.buttons.map(function (b) {
              return { pressed: b.pressed, value: b.value };
            })
          };
        }
      };
    },

    /* --- Canal: recording (Grabación de flujos, elementos y canvas) --- */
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
     4. RUNTIME E INTÉRPRETE DE EJECUCIÓN (QPSRuntime)
     ========================================================================== */
  class QPSRuntime {
    constructor(options) {
      const opts = options || {};
      this.version = QPS_VERSION;
      this.container = opts.container || null;
      this.channels = {};
      this.vars = {};
      this.loadedScripts = new Set();
      this.pendingPromises = [];
      this.postReadyQueue = [];
      this.isReady = false;

      const self = this;
      this.api = {
        version: QPS_VERSION,
        getChannel: function (name) {
          return self.channels[name] || null;
        },
        use: function (name, args) {
          const factory = ChannelFactories[name];
          if (!factory) throw new Error('[QPS] Canal desconocido: ' + name);
          if (!self.channels[name]) {
            self.channels[name] = factory(self, args || []);
          }
          return self.channels[name];
        },
        setVar: function (k, v) {
          self.vars[k] = v;
        },
        getVar: function (k) {
          return self.vars[k];
        }
      };
    }

    scheduleAfterReady(fn) {
      if (this.isReady) {
        fn();
      } else {
        this.postReadyQueue.push(fn);
      }
    }

    async executeAST(ast) {
      for (let i = 0; i < ast.length; i++) {
        const node = ast[i];

        if (node.type === 'CallDirective') {
          const factory = ChannelFactories[node.channel];
          if (!factory) {
            throw new Error('[Línea ' + node.line + '] Canal no soportado: ' + node.channel);
          }
          const instance = factory(this, node.args);
          this.channels[node.alias] = instance;
          if (!this.channels[node.channel]) {
            this.channels[node.channel] = instance;
          }
          continue;
        }

        if (node.type === 'Assignment') {
          const targetObj = this.channels[node.target];
          if (!targetObj) {
            this.vars[node.target + '.' + node.property] = node.value;
            continue;
          }
          if (node.property in targetObj || typeof targetObj === 'object') {
            targetObj[node.property] = node.value;
          }
          continue;
        }

        if (node.type === 'ReadyDirective') {
          if (this.pendingPromises.length > 0) {
            await Promise.all(this.pendingPromises);
            this.pendingPromises = [];
          }
          this.isReady = true;
          while (this.postReadyQueue.length > 0) {
            const task = this.postReadyQueue.shift();
            task();
          }
        }
      }

      if (!this.isReady) {
        if (this.pendingPromises.length > 0) {
          await Promise.all(this.pendingPromises);
          this.pendingPromises = [];
        }
        this.isReady = true;
        while (this.postReadyQueue.length > 0) {
          const task = this.postReadyQueue.shift();
          task();
        }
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
  }

  /* ==========================================================================
     5. AUTO-INICIALIZADOR PARA <script type="text/qps">
     ========================================================================== */
  async function bootQPS() {
    const scripts = document.querySelectorAll('script[type="text/qps"]');
    for (let i = 0; i < scripts.length; i++) {
      const tag = scripts[i];
      const runtime = new QPSRuntime();
      global.QPS = runtime.api;
      global.QPSChannels = runtime.channels;

      if (tag.src) {
        console.info('[QPS:FILE] Cargando script:', tag.src);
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

  global.QMediaScript = {
    version: QPS_VERSION,
    Lexer: QPSLexer,
    Parser: QPSParser,
    Runtime: QPSRuntime,
    Channels: ChannelFactories,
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
