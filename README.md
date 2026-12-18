# HECOtelempromter

Teleprompter profesional y estudio de grabación para el navegador. Es una PWA: se instala en Windows, macOS, Linux, Android, iPhone y iPad desde una única base de código.

- Identificador interno: `heco-teleprompter`
- Nombre visible e instalable: HECOtelempromter

## Funciones

- **Guiones:** crear, editar, eliminar, duplicar, renombrar, buscar, ordenar, favoritos, carpetas, importación TXT, contador de palabras y caracteres, tiempo de lectura estimado y autoguardado. Se guardan en IndexedDB.
- **Editor:** deshacer y rehacer (Ctrl+Z / Ctrl+Y), copiar guion y pegar texto.
- **Teleprompter:** desplazamiento con `requestAnimationFrame`, velocidad ajustable en vivo sin reiniciar, barra de progreso con salto por clic, avanzar y retroceder, modo espejo, presets de lectura, control de tipo de letra, tamaño, grosor, interlineado, ancho, alineación, colores, párrafos y márgenes. Pantalla completa nativa o modo inmersivo en iPhone e iPad.
- **Atajos:** Espacio (iniciar/pausar), ↑/↓ (velocidad), ←/→ (retroceder/avanzar), R (reiniciar), Escape (salir de pantalla completa). Se desactivan mientras se escribe.
- **Estudio:** vista previa de cámara, selección de cámara y micrófono, cambio frontal/trasera, resolución 1080p/720p, 60/30 fps, formato automático (WebM VP9/VP8 o MP4 según el navegador), tasa de bits configurable, cuenta regresiva 3-2-1, inicio automático del texto con retraso, pausa y reanudación, indicador de micrófono y temporizador.
- **Grabaciones:** revisión con reproductor, duración, resolución, FPS solicitados y efectivos medidos, formato, tamaño y fecha. Descarga inmediata del archivo original (WebM o MP4) con su extensión real y sin recomprimir, conversión al otro formato de video (MP4 con H.264/AAC o WebM) cuando el navegador lo soporta, extracción de solo audio en WAV, eliminación y nueva grabación. En iPhone y iPad se ofrece la hoja de Compartir (Guardar video / Guardar en Archivos) cuando está disponible.
- **Privacidad:** todo se queda en el dispositivo. No hay cuentas, no hay servidores de terceros y no se suben videos.

## Desarrollo

```bash
npm install
npm run dev        # servidor de desarrollo
npm run typecheck  # comprobación de tipos
npm test           # pruebas unitarias
npm run e2e        # prueba de extremo a extremo con Chrome local (requiere npm run build antes)
npm run build      # compilación de producción en dist/
npm run icons      # regenera los iconos PNG
```

## Despliegue

El workflow `.github/workflows/deploy.yml` compila y publica `dist/` en GitHub Pages en cada push a `main`. Se usa `base: './'` y `HashRouter`, así que la app funciona en cualquier subruta de Pages sin configuración extra.

## Limitaciones técnicas

- Las grabaciones se acumulan en memoria durante la sesión y se guardan al finalizar. Grabaciones de muchos minutos en dispositivos con poca memoria pueden fallar.
- Si el sistema o el navegador interrumpen la captura, se guarda solo lo capturado hasta ese momento.
- iPhone y iPad no permiten pantalla completa nativa para páginas; se usa el modo inmersivo.
- En Safari, la pausa de grabación depende de la versión del navegador; si no está disponible, el botón se desactiva.
- La cámara requiere HTTPS o `localhost`.
- El FPS efectivo se mide contando los fotogramas presentados en la vista previa; es una estimación.
- La conversión entre MP4 y WebM se hace en tiempo real dentro del dispositivo (tarda aproximadamente lo que dura el video), así que en videos muy largos conviene grabar directamente en el formato deseado. Solo se ofrecen los formatos de video que el navegador declara poder codificar; por ejemplo, Safari no convierte a WebM. La extracción a WAV no recomprime, pero ocupa bastante espacio (aproximadamente 11,5 MB por minuto en estéreo a 48 kHz).
