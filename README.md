# HECOtelempromter

Teleprompter profesional y estudio de grabación para el navegador. Es una PWA: se instala en Windows, macOS, Linux, Android, iPhone y iPad desde una única base de código.

- Identificador interno: `heco-teleprompter`
- Nombre visible e instalable: HECOtelempromter

## Funciones

- **Interfaz:** menú principal con cuatro accesos (Inicio, Guiones, Grabar y Grabaciones). En Inicio están las dos acciones principales (Grabar video y Leer guion), los guiones y grabaciones recientes, y el acceso a Configuración con el engranaje (también en la barra lateral). El teleprompter se abre desde «Leer guion» o desde cada guion.
- **Guiones:** crear, editar, eliminar, duplicar, renombrar, buscar, ordenar, favoritos, carpetas, importación TXT, contador de palabras y caracteres, tiempo de lectura estimado y autoguardado. Se guardan en IndexedDB.
- **Editor:** deshacer y rehacer (Ctrl+Z / Ctrl+Y), copiar guion y pegar texto.
- **Teleprompter:** desplazamiento con `requestAnimationFrame`, velocidad ajustable en vivo sin reiniciar, barra de progreso con salto por clic, avanzar y retroceder, modo espejo, presets de lectura, control de tipo de letra, tamaño, grosor, interlineado, ancho, alineación, colores, párrafos y márgenes. Pantalla completa nativa o modo inmersivo en iPhone e iPad.
- **Atajos:** Espacio (iniciar/pausar), ↑/↓ (velocidad), ←/→ (retroceder/avanzar), R (reiniciar), Escape (salir de pantalla completa). Se desactivan mientras se escribe.
- **Estudio:** vista previa de cámara, selección de cámara y micrófono, cambio frontal/trasera, resolución 1080p/720p, 60/30 fps, formato automático (MP4 recomendado), tasa de bits configurable, cuenta regresiva 3-2-1, inicio automático del texto con retraso, pausa y reanudación, indicador de micrófono y temporizador. En Chrome, Edge y demás navegadores basados en Chromium, el formato automático graba en **MP4 (H.264 + AAC) con WebCodecs y Mediabunny**: muestrea la cámara a una tasa fija (30 o 60 fps reales), escribe la duración real y coloca el índice (`moov`) al principio, así que el archivo se reproduce y se edita sin saltos ni pausas. En iPhone/iPad, Safari y Firefox se usa `MediaRecorder` como respaldo: si el formato es MP4 (Apple), la cámara se dibuja en un lienzo a 30/60 fps fijos y se graba ese lienzo junto con el micrófono, para mantener una cadencia regular y evitar que la cámara salga girada; si solo hay WebM, se graba el stream directo.
- **Grabaciones:** revisión con reproductor, duración, resolución, FPS solicitados y efectivos medidos, formato, tamaño y fecha. Descarga inmediata del archivo original (MP4 o WebM) con su extensión real y sin recomprimir, conversión al otro formato de video (MP4 con H.264/AAC o WebM) con Mediabunny —y respaldo en tiempo real con `MediaRecorder`—, extracción de solo audio en WAV, eliminación y nueva grabación. En iPhone y iPad se ofrece la hoja de Compartir (Guardar video / Guardar en Archivos) cuando está disponible.
- **Privacidad:** todo se queda en el dispositivo. No hay cuentas, no hay servidores de terceros y no se suben videos.

## Desarrollo

```bash
npm install
npm run dev        # servidor de desarrollo
npm run typecheck  # comprobación de tipos
npm test           # pruebas unitarias
npm run e2e        # prueba de extremo a extremo con Chrome local (requiere npm run build antes)
npm run e2e:ios    # respaldo de iPhone/iPad/Safari sin WebCodecs (requiere npm run build antes)
npm run build      # compilación de producción en dist/
npm run icons      # regenera los iconos PNG
```

## Despliegue

El workflow `.github/workflows/deploy.yml` compila y publica `dist/` en GitHub Pages en cada push a `main`. Se usa `base: './'` y `HashRouter`, así que la app funciona en cualquier subruta de Pages sin configuración extra.

## Limitaciones técnicas

- Las grabaciones se acumulan en memoria durante la sesión y se guardan al finalizar. Grabaciones de muchos minutos en dispositivos con poca memoria pueden fallar.
- Si el sistema o el navegador interrumpen la captura, se guarda solo lo capturado hasta ese momento.
- iPhone y iPad no permiten pantalla completa nativa para páginas; se usa el modo inmersivo.
- La grabación en MP4 con WebCodecs (H.264/AAC) solo se activa en navegadores basados en Chromium (Chrome, Edge, Opera, Brave, Samsung Internet, WebView) de escritorio y Android, donde está probada. No se usa WebCodecs en WebKit (Safari y todos los navegadores de iPhone/iPad), donde tiene fallos conocidos (el codificador H.264 se cuelga o cierra la pestaña con «Ocurrió un problema varias veces» y el de AAC silencia el primer bloque); tampoco en Firefox, donde no está verificado. En iPhone/iPad y Safari, el respaldo MP4 dibuja la cámara en un lienzo con `requestAnimationFrame` y lo captura a 30/60 fps con `canvas.captureStream` + `requestFrame` (si existe), grabando el lienzo y el micrófono con `MediaRecorder`; así los cuadros se piden a intervalo fijo y se repite el último si la cámara va lenta. En pruebas con UA de iPhone (Chrome de escritorio) el MP4 sale H.264/AAC con cuadros cada ~33,3 ms; falta confirmarlo en un iPhone real, donde el rendimiento del lienzo y de `MediaRecorder` puede variar. Si el dispositivo se atrasa mucho, el archivo sigue siendo de tasa variable; en navegadores sin MP4 (Firefox, por ejemplo) se graba el stream directo en WebM. En Chromium, la conversión posterior a MP4 con Mediabunny corrige la tasa variable de un archivo grabado con `MediaRecorder` (por ejemplo, un WebM).
- Si la cámara entrega menos de 45 fps reales, la grabación en MP4 usa 30 fps en lugar de duplicar cuadros hasta 60: pesa menos y se edita mejor sin perder fluidez real.
- En Safari, la pausa de grabación depende de la versión del navegador; si no está disponible, el botón se desactiva.
- La cámara requiere HTTPS o `localhost`.
- El FPS efectivo se mide contando los fotogramas presentados en la vista previa; es una estimación.
- La conversión entre MP4 y WebM con Mediabunny se usa solo en Chromium: no es en tiempo real, pero consume CPU/GPU y en videos largos o equipos lentos puede tardar. En el resto de navegadores se hace en tiempo real con `MediaRecorder` (tarda aproximadamente lo que dura el video). Solo se ofrecen los formatos de video que el navegador declara poder codificar; por ejemplo, Safari no convierte a WebM. La extracción a WAV no recomprime, pero ocupa bastante espacio (aproximadamente 11,5 MB por minuto en estéreo a 48 kHz).
