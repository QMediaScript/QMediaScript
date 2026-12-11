# QMediaScript (`QPS`) — v3.2.0

**QMediaScript (`QPS`)** es un lenguaje declarativo y runtime de ejecución directa en el navegador diseñado para construir aplicaciones multimedia, reproductores de audio/vídeo, visualizadores en tiempo real y herramientas interactivas sin compiladores, *bundlers* ni configuraciones complejas.

---

## Tabla de contenidos
1. [Inicio rápido](#inicio-rápido)
2. [Evolución de versiones (v2.0 → v3.2)](#evolución-de-versiones-v20--v32)
3. [Sintaxis del lenguaje `.qps`](#sintaxis-del-lenguaje-qps)
4. [Canales Core (v2.0+)](#canales-core-v20)
   - [`call:video`](#callvideo)
    - [`call:favicon`](#callfavicon)
   - [`call:cdn`](#callcdn)
   - [`call:image`](#callimage)
   - [`call:css`](#callcss)
   - [`call:html`](#callhtml)
   - [`call:js`](#calljs)
5. [Canales de Cálculo y Gráficos (v3.0+)](#canales-de-cálculo-y-gráficos-v30)
   - [`call:math`](#callmath)
   - [`call:vectorials`](#callvectorials)
6. [Canales Multimedia, Red y Sistema (v3.2)](#canales-multimedia-red-y-sistema-v32)
   - [`call:audio` (Recomendada)](#callaudio-recomendada)
   - [`call:storage`](#callstorage)
   - [`call:net`](#callnet)
   - [`call:stream`](#callstream)
   - [`call:input`](#callinput)
   - [`call:recording`](#callrecording)
7. [API Global de Runtime (`QPS` y `QMediaScript`)](#api-global-de-runtime-qps-y-qmediascript)
8. [Ejemplo completo integrando múltiples canales](#ejemplo-completo-integrando-múltiples-canales)

---

## Inicio rápido

### 1. Archivo `index.html`
```html
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Mi App QMediaScript</title>
  <link rel="icon" href="data:," />
</head>
<body>
  <script src="https://cdn.jsdelivr.net/gh/nevisbaez34-creator/QMediaScript/qps.js"></script>
  <script type="text/qps" src="./app.qps"></script>
</body>
</html>
```

### 2. Archivo `app.qps`
```text
(call:favicon)
(call:css)
(call:html as ui)
(call:audio as snd)
(call:js as main)

favicon.svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#e8a33d"/></svg>`

css.code = `
  body { background: #101012; color: #f2f0eb; font-family: sans-serif; padding: 20px; }
`

ui.html = `
  <h1>Hola desde QPS 3.2</h1>
  <button id="playTone">Emitir nota</button>
`

ready for play;

main.code = `
  document.getElementById('playTone').addEventListener('click', function () {
    channels.snd.tone({ freq: 523.25, duration: 0.3, type: 'sine' });
  });
`
```

---

## Evolución de versiones (v2.0 → v3.2)

| Versión | Hitos y funciones incorporadas |
| :--- | :--- |
| **v2.0** | Arquitectura base de intérprete (`QPSLexer`, `QPSParser`, `QPSRuntime`), carga automática de `<script type="text/qps">`, directivas `(call:...)`, alias `as`, sincronización asíncrona con `ready for play;` y canales fundamentales: `favicon`, `cdn`, `css`, `html`, `js`. |
| **v3.0** | Motor de procesamiento numérico y vectorial integrado: incorporación de `call:math` (DSP, interpolación, decibelios, RMS, picos) y `call:vectorials` (generación y renderizado dinámico de primitivas SVG, barras de espectro y formas de onda). |
| **v3.1** | Mejoras en el *lexer* para cadenas multilínea con comillas invertidas (`` ` ``), soporte de escape de caracteres, comentarios `#`, `//` y `/* ... */`, además de cola de promesas para carga ordenada de múltiples dependencias CDN antes de `ready for play;`. |
| **v3.2** | Soporte nativo de identificadores con `$` en el *lexer*, variables compartidas en runtime (`QPS.setVar` / `QPS.getVar`), y suite multimedia completa: `call:audio`, `call:storage`, `call:net`, `call:stream`, `call:input` y `call:recording`. |

---

## Sintaxis del lenguaje `.qps`

* **Comentarios:**
  * Una línea: `# comentario` o `// comentario`
  * Multilínea: `/* comentario en bloque */`
* **Invocación de canales:**
  * `(call:nombre_canal)`
  * `(call:nombre_canal "argumento")`
  * `(call:nombre_canal as alias)`
  * `(call:nombre_canal "arg1", "arg2" as alias)`
* **Asignación de propiedades y bloques:**
  * `alias.propiedad = "valor"`
  * `alias.code = ` ... bloque multilínea ... ``
* **Barrera de sincronización:**
  * `ready for play;` — Espera a que terminen de cargarse todos los scripts declarados con `call:cdn` antes de ejecutar los bloques `call:js`.

---

## Canales Core (v2.0+)

### `call:favicon`
Gestiona dinámicamente el ícono de la pestaña del navegador (`<link rel="icon">`).

* **Invocación:** `(call:favicon)` o `(call:favicon "ruta/icono.png")`
* **Propiedades:**
  * `favicon.svg = "<svg>...</svg>"` — Codifica el SVG inline a `data:image/svg+xml` y lo aplica al documento.
  * `favicon.href = "url"` — Asigna una URL externa o Data URI como favicon.
  * `favicon.url = "url"` — Alias de `favicon.href`.

---

### `call:cdn`
Carga librerías externas JavaScript de forma ordenada y bloquea el disparo de `ready for play;` hasta que todas estén listas en el DOM.

* **Invocación:** `(call:cdn "https://...")` o `(call:cdn "url1", "url2" as libs)`
* **Propiedades y métodos:**
  * `cdn.src = "https://..."` — Encola una URL adicional para cargarla antes de `ready for play;`.
  * `cdn.load(url)` — Devuelve una `Promise` que se resuelve cuando el script termina de cargarse.

---

### `call:css`
Crea e inyecta hojas de estilo `<style>` dinámicas en el `<head>` del documento.

* **Invocación:** `(call:css)` o `(call:css as estilos)`
* **Propiedades y métodos:**
  * `css.code = "..."` — Reemplaza el contenido CSS de la etiqueta `<style>`.
  * `css.append(cssText)` — Añade reglas CSS adicionales sin borrar las existentes.
  * `css.element` — Referencia directa al nodo `HTMLStyleElement`.

---

### `call:html`
Monta estructuras HTML declarativas en el `<body>` mediante un contenedor aislado (`display: contents`).

* **Invocación:** `(call:html as ui)`
* **Propiedades y métodos:**
  * `ui.html = "<div>...</div>"` — Renderiza el marcado HTML dentro del contenedor.
  * `ui.code = "<div>...</div>"` — Alias de `ui.html`.
  * `ui.append(markup)` — Inserta HTML adicional al final del contenedor (`insertAdjacentHTML('beforeend', ...)`).
  * `ui.clear()` — Vacía todo el contenido HTML del contenedor.
  * `ui.element` — Referencia al nodo contenedor en el DOM.

---

### `call:js`
Ejecuta lógica JavaScript con acceso directo al entorno de `QMediaScript`. Dentro del bloque están inyectadas las variables locales `QPS`, `channels` y `vars`.

* **Invocación:** `(call:js as appLogic)`
* **Propiedades y métodos:**
  * `appLogic.code = "..."` — Programa el bloque para ejecutarse inmediatamente después de `ready for play;`.
  * `appLogic.run(jsCode)` — Ejecuta una cadena de código JavaScript de manera imperativa.

---

## Canales de Cálculo y Gráficos (v3.0+)

### `call:math`
Utilidades matemáticas y de procesamiento digital de señales (DSP) orientadas a audio, animaciones y física.

* **Invocación:** `(call:math as math)`
* **Funciones:**
  * `math.clamp(val, min, max)` — Limita `val` dentro del rango `[min, max]`.
  * `math.lerp(a, b, t)` — Interpolación lineal entre `a` y `b` según el factor `t` (`0` a `1`).
  * `math.map(val, inMin, inMax, outMin, outMax)` — Re-mapea un valor de un rango de entrada a otro de salida.
  * `math.rms(samples)` — Calcula el valor cuadrático medio (energía/volumen) de un arreglo de muestras.
  * `math.peak(samples)` — Devuelve la amplitud máxima absoluta dentro de un arreglo de muestras.
  * `math.dbToGain(db)` — Convierte decibelios (`dB`) a ganancia lineal (`10^(db/20)`).
  * `math.gainToDb(gain)` — Convierte ganancia lineal a decibelios (`dB`).
  * `math.smooth(prev, next, factor)` — Suavizado exponencial entre el frame anterior y el actual.

---

### `call:vectorials`
Motor ligero para crear gráficos vectoriales SVG y renderizar visualizaciones de datos o espectros en tiempo real.

* **Invocación:** `(call:vectorials as vec)`
* **Funciones:**
  * `vec.createSVG(width, height, parent)` — Crea un elemento `<svg>` con `viewBox` configurado y lo inserta opcionalmente en `parent` (selector CSS o nodo DOM).
  * `vec.shape(svg, tag, attrs)` — Crea y añade cualquier primitiva SVG (`rect`, `circle`, `path`, `line`, `polygon`) con el objeto de atributos `attrs`.
  * `vec.renderBars(svg, values, opts)` — Dibuja un gráfico de barras normalizadas (`0..1`) dentro de un `<svg>`. Opciones: `{ width, height, color, gap }`.
  * `vec.renderWave(svg, samples, opts)` — Dibuja una curva continua (`<path>`) a partir de muestras normalizadas (`-1..1`). Opciones: `{ width, height, color, strokeWidth }`.

---

## Canales Multimedia, Red y Sistema (v3.2)

### `call:audio` (Recomendada)
Motor de síntesis Web Audio API, analizador FFT en tiempo real y enrutamiento hacia `call:math` y `call:vectorials`.

* **Invocación:** `(call:audio as audio)`
* **Propiedades y funciones:**
  * `audio.context` — Devuelve (o inicializa y reanuda) la instancia `AudioContext`.
  * `audio.connectSource(mediaOrNode)` — Conecta un `<audio>`, `<video>` o `AudioNode` al bus maestro y al analizador FFT.
  * `audio.getDestinationNode()` — Devuelve el `GainNode` maestro del canal.
  * `audio.tone(opts)` — Sintetiza un tono con envolvente exponencial limpia. Opciones: `{ freq, endFreq, duration, type, gain }`.
  * `audio.getFFT(bins)` — Devuelve un arreglo normalizado (`0..1`) con las frecuencias actuales y lo guarda en `vars['audio.fft']`.
  * `audio.getWaveform(samples)` — Devuelve muestras en el dominio del tiempo (`-1..1`) y las guarda en `vars['audio.waveform']`.
  * `audio.pipeToMath(transformFn)` — Extrae la forma de onda actual y la pasa por `call:math` (calculando `rms` y `peak` por defecto o ejecutando `transformFn(samples, math)`). Guarda el resultado en `vars['audio.math']`.
  * `audio.drawSpectrum(target, opts)` — Dibuja el espectro FFT directamente sobre un `<canvas>` o un `<svg>` (usando `call:vectorials`). Opciones: `{ bars, color, width, height }`.
  * `audio.setMasterGain(val)` — Ajusta el volumen general del bus maestro.
  * `audio.stopAll()` — Detiene inmediatamente todos los osciladores activos.

---

### `call:storage`
Persistencia local híbrida: almacenamiento síncrono clave-valor en `localStorage` con espacio de nombres y almacenamiento binario asíncrono en `IndexedDB`.

* **Invocación:** `(call:storage "mi_proyecto" as storage)`
* **Funciones:**
  * `storage.set(key, value)` — Serializa y guarda cualquier objeto, arreglo o primitiva en `localStorage`.
  * `storage.get(key, fallback)` — Recupera y deserializa el valor almacenado, o devuelve `fallback` si no existe.
  * `storage.remove(key)` — Elimina una clave específica del espacio de nombres.
  * `storage.clearNamespace()` — Borra todas las claves pertenecientes al prefijo del canal.
  * `storage.putBinary(key, data)` — *(Async)* Guarda `Blob`, `File`, `ArrayBuffer` o `Uint8Array` en `IndexedDB`.
  * `storage.getBinary(key)` — *(Async)* Recupera datos binarios desde `IndexedDB`.
  * `storage.deleteBinary(key)` — *(Async)* Elimina un registro binario de `IndexedDB`.

---

### `call:net`
Cliente de red unificado para peticiones HTTP (`fetch`) y conexiones bidireccionales `WebSocket`.

* **Invocación:** `(call:net as net)`
* **Funciones:**
  * `net.fetchJSON(url, init)` — *(Async)* Realiza una petición HTTP y parsea la respuesta como JSON.
  * `net.fetchText(url, init)` — *(Async)* Descarga texto plano, subtítulos o manifiestos remotos.
  * `net.fetchBlob(url, init)` — *(Async)* Descarga recursos binarios como `Blob`.
  * `net.socket(url, handlers)` — Abre un `WebSocket` con callbacks `{ onOpen, onMessage, onClose, onError }` y devuelve `{ raw, send(payload), close() }`.

---

### `call:stream`
Sistema de tuberías (*pipes*) reactivas para procesar paquetes de datos en tiempo real y enlazar fuentes multimedia.

* **Invocación:** `(call:stream as stream)`
* **Funciones:**
  * `stream.pipe(fn)` — Añade una función de transformación a la tubería (encadenable). Si una etapa devuelve `null` o `undefined`, detiene el flujo.
  * `stream.subscribe(fn)` — Registra un consumidor final que recibe cada dato procesado por la tubería.
  * `stream.push(chunk)` — Introduce un dato en la tubería, ejecuta todas las etapas, guarda el resultado en `vars['stream.last']` y notifica a los suscriptores.
  * `stream.clearPipes()` — Limpia todas las etapas de transformación registradas.
  * `stream.attachMedia(qplayInstance, source)` — Conecta una URL o lista de reproducción directamente a una instancia de reproductor compatible (`QPlay`).

---

### `call:input`
Captura unificada de teclado, gestos táctiles y mandos (*Gamepads*).

* **Invocación:** `(call:input as input)` o `(call:input "#stage" as input)`
* **Funciones:**
  * `input.onKey(code, cb)` — Ejecuta `cb(event)` al presionar una tecla (por `event.code` como `'Space'`, `'ArrowRight'` o `event.key`).
  * `input.isDown(code)` — Devuelve `true` mientras la tecla indicada permanezca presionada.
  * `input.onGesture(cb)` — Detecta gestos táctiles y dispara `cb(gesture, event)` con `gesture.type` igual a `'tap'`, `'swipe-left'`, `'swipe-right'`, `'swipe-up'` o `'swipe-down'`.
  * `input.getGamepad(index)` — Consulta el estado actual del mando conectado (`{ id, axes, buttons }`).

---

### `call:recording`
Grabación de flujos `MediaStream`, elementos `<video>`, `<audio>` o `<canvas>` mediante `MediaRecorder`.

* **Invocación:** `(call:recording as rec)`
* **Funciones:**
  * `rec.startFromStream(mediaStream, opts)` — Inicia la grabación de un `MediaStream` con detección automática de códec (`vp9`, `vp8`, `opus`).
  * `rec.startFromElement(el, extraAudioStream)` — Captura el flujo de un elemento DOM (`captureStream`) y opcionalmente mezcla una pista de audio adicional.
  * `rec.stop()` — *(Async)* Detiene la grabación activa y devuelve una `Promise<Blob>`.
  * `rec.downloadBlob(blob, filename)` — Descarga automáticamente el archivo grabado en el dispositivo del usuario.
  * `rec.status()` — Devuelve `{ recording: boolean, hasStream: boolean }`.

---

## API Global de Runtime (`QPS` y `QMediaScript`)

Desde cualquier bloque `(call:js)` o consola del navegador podés interactuar con el intérprete mediante:

* `QPS.version` — Versión activa del runtime (`"3.2.0"`).
* `QPS.getChannel(name)` — Obtiene la instancia de un canal ya inicializado.
* `QPS.use(name, args)` — Inicializa o recupera bajo demanda cualquier canal registrado.
* `QPS.setVar(key, value)` / `QPS.getVar(key)` — Lee o escribe variables compartidas entre canales.
* `QMediaScript.run(code)` — Ejecuta dinámicamente una cadena de código `.qps` en tiempo de ejecución.

---

## Ejemplo completo integrando múltiples canales

```text
(call:favicon)
(call:css)
(call:html as ui)
(call:audio as snd)
(call:math as math)
(call:vectorials as vec)
(call:storage "demo_v32" as store)
(call:stream as pipeStream)
(call:input as input)
(call:recording as rec)
(call:js as app)

css.code = `
  body { background: #101012; color: #f2f0eb; font-family: sans-serif; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 24px; }
  button { background: #e8a33d; color: #1a1205; border: none; padding: 10px 16px; border-radius: 8px; font-weight: bold; cursor: pointer; }
`

ui.html = `
  <h2>Estudio Interactivo QMediaScript 3.2</h2>
  <div id="svgHost"></div>
  <div>
    <button id="btnTone">Tocar nota</button>
    <button id="btnRec">Grabar Audio</button>
  </div>
`

ready for play;

app.code = `
  const svg = channels.vec.createSVG(360, 120, '#svgHost');
  let recordingActive = false;

  // Tubería reactiva para suavizar lecturas de energía
  channels.pipeStream
    .pipe(function (rms) { return channels.math.clamp(rms * 4, 0, 1); })
    .subscribe(function (level) {
      channels.store.set('ultimo_nivel', level);
    });

  document.getElementById('btnTone').addEventListener('click', function () {
    const freq = channels.store.get('freq_favorita', 440);
    channels.snd.tone({ freq: freq, endFreq: freq * 1.5, duration: 0.4, type: 'sawtooth' });
    const stats = channels.snd.pipeToMath();
    channels.pipeStream.push(stats.rms);
  });

  channels.input.onKey('Space', function () {
    channels.snd.tone({ freq: 659.25, duration: 0.25, type: 'triangle' });
  });

  function loop() {
    const fft = channels.snd.getFFT(32);
    if (fft.length) {
      channels.vec.renderBars(svg, fft, { width: 360, height: 120, color: '#e8a33d' });
    }
    requestAnimationFrame(loop);
  }
  loop();
`
```
