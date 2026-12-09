# QMediaScript (`QPS`) — Documentación Completa, Especificación y Código Fuente

**QMediaScript (`QPS`)** es un lenguaje interpretado orientado al control multimedia, interfaces web dinámicas, gráficos vectoriales, cálculos matemáticos, WebAssembly, código nativo y consumo de APIs mediante archivos **`.qps`**.

Está diseñado bajo una filosofía **agnóstica a formatos y extensiones**: delega la decodificación y reproducción de medios al entorno anfitrión (navegador, DOM, `<video>`, `<audio>`, `<img>`, Web Audio API y `URL.createObjectURL`) sin depender de listas fijas de extensiones, compilaciones previas ni configuraciones pesadas.

---

## Tabla de Contenidos

1. [Arquitectura y Lógica Interna](#1-arquitectura-y-lógica-interna)
2. [Sintaxis y Reglas Léxicas](#2-sintaxis-y-reglas-léxicas)
3. [Canales Disponibles (`(call:...)`)](#3-canales-disponibles-call)
4. [Sentencias, Control de Flujo y Eventos](#4-sentencias-control-de-flujo-y-eventos)
5. [Funciones Nativas (*Built-ins*)](#5-funciones-nativas-built-ins)
6. [Cómo se Usa en un Proyecto Web](#6-cómo-se-usa-en-un-proyecto-web)
7. [Código Completo del Intérprete (`qps.js`)](#7-código-completo-del-intérprete-qpsjs)
8. [Ejemplo Completo: Reproductor Agnóstico (`index.html` + `player.qps`)](#8-ejemplo-completo-reproductor-agnóstico-indexhtml--playerqps)
9. [Ejemplo Combinado (`script.qps`)](#9-ejemplo-combinado-scriptqps)

---

## 1. Arquitectura y Lógica Interna

El intérprete en `qps.js` ejecuta el código en tres fases principales:

1. **Análisis léxico (`Lexer`)**
   * Recorre el texto fuente carácter por carácter y registra el número de línea para reportar errores con contexto.
   * Reconoce comentarios (`#` y `//`), separadores (`;` y saltos de línea `\n`), operadores (`+`, `-`, `*`, `/`, `%`, `**`, `==`, `!=`, `<`, `>`, `<=`, `>=`), cadenas (`"..."`, `'...'`, `` `...` ``), números, literales de tiempo (`500ms`, `3s`, `01:25`), booleanos (`true`, `false`) e identificadores.
2. **Análisis sintáctico (`Parser`)**
   * Agrupa los *tokens* y construye un **AST** (*Abstract Syntax Tree*, árbol de sintaxis abstracta).
   * Parsea invocaciones `(call:tipo ...)`, sincronizaciones (`ready for ...`), selecciones (`select ...`), variables (`let ...`), eventos (`on ...`, `bind(...)`), condicionales (`if ... else ...`), repeticiones (`repeat ...`), asignaciones de propiedades (`canal.prop = ...`), métodos (`canal.metodo(...)`) y funciones.
   * Aplica precedencia matemática (`*`, `/`, `%`, `**` antes que `+`, `-` y comparadores) y soporte de paréntesis `( ... )`.
3. **Evaluación y *Runtime* (`QPSRuntime`)**
   * Recorre el AST de forma asíncrona (`async/await`), permitiendo esperas reales (`wait 2s`), espera de cargas pendientes (`ready for ...`), peticiones HTTP (`fetch`), instanciación de `.wasm` y control del DOM / Web Audio API.
   * Gestiona:
     * `channels`: mapa de canales instanciados con su estado, propiedades y referencias DOM/audio/WASM.
     * `vars`: variables declaradas en el script.
     * `selected`: nombre del canal actualmente seleccionado (por defecto, el último canal invocado con `(call:...)`).
     * `readyState`: estado actual declarado mediante `ready for <estado>`.

---

## 2. Sintaxis y Reglas Léxicas

* **Comentarios:**
  ```text
  # Comentario de línea estilo numeral
  // Comentario de línea estilo barra doble
Fin de sentencia: Se separan mediante punto y coma ; o salto de línea \n.Cadenas de texto:Comillas simples 'texto', dobles "texto" o acentos graves multilínea `texto`.Literales de tiempo: Se convierten automáticamente a segundos (número decimal):500ms → 0.53s → 301:30 → 90 (minutos:segundos)01:02:03 → 3723 (horas:minutos:segundos)Booleanos y números: true, false, enteros y decimales (100, 1.25, 0.5).3. Canales Disponibles ((call:...))Todos los canales se crean con (call:...). Formas válidas:Plaintext(call:tipo)
(call:tipo "fuente_o_parametro")
(call:tipo as alias)
(call:tipo "fuente_o_parametro" as alias)
Al invocar un canal, este pasa a ser el canal activo selected, a menos que cambies la selección explícitamente.CanalElemento / MotorPropiedades y Comandos(call:video)<video> + Web Audio gainsrc, volume (0–200%, >100% con boost), speed, loop, muted, seek, ps = play(ref), ps = pause(ref), ps = stop(ref), load(url)(call:audio)<audio> + Web Audio gainsrc, volume (0–200%, >100% con boost), speed, loop, muted, seek, ps = play(ref), ps = pause(ref), ps = stop(ref), load(url)(call:image)<img>src, load(url)(call:html)<div> en el contenedorhtml = "...", append = "...", class = "...", clear()(call:css)<style> en <head>code = "..."(call:cdn)<script> o <link> en <head>(call:cdn "https://...") — se espera en ready for ...(call:favicon)<link rel="icon">src = "icono.png", svg = "<svg>...</svg>"(call:vectorials)Contenedor SVG / imagensvg = "<svg>...</svg>", src = "...", data = "...", html = "...", class = "..."(call:js)Ejecución JS nativocode = "...", run() — recibe (qps, channels, vars)(call:wasm)WebAssembly.instantiate(call:wasm "modulo.wasm" as m), m.call("fn", a, b) o m.fn(a, b)(call:math)Evaluador matemáticoexpr = "...", eval("..."), result, ans, sqrt, pow, abs, floor, ceil, round, sin, cos, tan, log, clamp, map, lerp(call:api)Cliente fetch HTTP/JSON(call:api "https://..." as api), method = "GET" | "POST", headers = "{...}", body = "...", fetch(), get(), post(), data, status(call:other)Lenguajes externos(call:other "python" as py), code = "...", run() — soporta registerLanguage, Pyodide o <script type="text/lenguaje">4. Sentencias, Control de Flujo y EventosSelección y estadoPlaintextselect audio
selected = video
ready for play;
wait 2s;
Variables y propiedadesPlaintextlet vol = 120
audio.volume = vol
audio.speed = 1.0
audio.loop = false
audio.seek = 00:15
audio.ps = play(selected)
Condicionales (if / else) y bucles (repeat)Plaintextif audio.volume > 100 {
    print("Boost activo");
} else {
    print("Volumen estándar");
}

repeat 3 {
    wait 1s;
    print("Repetición");
}
Eventos de canal (on) y eventos DOM (bind)Plaintexton audio.ended {
    print("Reproducción finalizada");
    audio.ps = stop(selected);
}

bind("#btnPlay", "click") {
    select audio;
    audio.ps = play(selected);
}
5. Funciones Nativas (Built-ins)print(a, b, ...): imprime valores en el logger configurado o en console.log.alert(msg): muestra un alert() si está disponible en el entorno.json(fuente, "ruta.anidada"): parsea JSON si es string y accede a propiedades anidadas (ideal para api.data).random(min, max): devuelve un entero aleatorio entre min y max (inclusive).time(canal): devuelve el tiempo actual (currentTime) en segundos del canal indicado o de selected.snapshot(canalVideo): captura el fotograma actual de un canal <video> y retorna un data:image/png;base64,....fade(canal, volumenDestino, segundos): anima suavemente el volumen del canal en 20 pasos hasta volumenDestino.6. Cómo se Usa en un Proyecto WebEjecución automática con <script type="text/qps">Al cargar el DOM, qps.js busca todas las etiquetas <script type="text/qps"> y ejecuta tanto las que usan src="archivo.qps" como las que tienen código escrito directamente dentro de la etiqueta.HTML<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Proyecto QMediaScript</title>
</head>
<body>
  <script src="./qps.js"></script>
  <script type="text/qps" src="./script.qps"></script>
</body>
</html>
Ejecución programática desde JavaScriptJavaScriptconst runtime = new QPSRuntime({
  container: document.getElementById("app"),
  logger: (msg) => console.log(msg)
});

runtime.registerLanguage("lua", async (code, rt) => {
  // Ejecutor personalizado para (call:other "lua" ...)
});

await runtime.loadFile("./script.qps");
Nota sobre file://: Si abres un archivo HTML directamente desde el disco con file://, el navegador puede restringir fetch("./script.qps") por políticas de origen. Ejecútalo desde un servidor local (por ejemplo python -m http.server o Live Server) o desde un alojamiento web.
