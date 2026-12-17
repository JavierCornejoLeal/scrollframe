# Scrollframe Playground — Plan de implementación

**Objetivo:** comparar cinco integraciones reales de Scrollframe con el mismo vídeo para detectar regresiones de SEO, calidad visual y rendimiento en móvil y escritorio antes de publicar una versión.

**Estado:** inventario inicial registrado. Siguiente paso: integrar las demos en el monorepo sin perder trabajo local. La instalación limpia sin paquetes locales sigue pendiente.

## Flujo de trabajo

- Crear una rama por tarea desde `origin/main` actualizado. La tarea 01 corresponde a `docs/playground-01-inventory`.
- Incluir las pruebas de cada cambio de comportamiento en la misma rama. Para documentación, comprobar los datos y comandos descritos.
- Preparar una PR por tarea con el alcance, las comprobaciones realizadas y las pendientes. Revisar la PR y esperar a que pase CI antes de integrarla.

## Experiencia y arquitectura propuestas

Un único proyecto de Vercel serviría el selector y cinco aplicaciones compiladas por separado, sin iframes. El dominio deseado es `scrollframe.vercel.app`, sujeto a disponibilidad. La falta de ese nombre no impide usar subrutas en otro dominio.

| Ruta | Aplicación | Integración inicial |
| --- | --- | --- |
| `/` | Selector | HTML y CSS, sin cargar las demos |
| `/react` | React + Vite | `@scrollframe/react`, renderizado en cliente |
| `/next` | Next.js | `@scrollframe/react`, exportación estática |
| `/angular` | Angular | `@scrollframe/element`, renderizado en cliente |
| `/vue` | Vue + Vite | `@scrollframe/element`, renderizado en cliente |
| `/html` | HTML + JavaScript | Web Component y póster en el HTML inicial |

PHP queda fuera de esta primera versión: `php/index.php` es un marcador de posición. Agregar nuevas rutas cuando exista una integración funcional que podamos probar.

## Ejecución local actual

Este inventario describe la carpeta local original `scrollframe-playground/`. Las demos todavía no están en este monorepo. Desde esa carpeta, abrir una terminal por demo. Cada servidor sirve su aplicación en `/`, no en la futura subruta de Vercel. Los comandos fijan puertos distintos para poder compararlas en paralelo.

| Demo | Comando con dependencias instaladas | URL local |
| --- | --- | --- |
| React | `cd react && npm run dev -- --port 5173 --strictPort` | http://localhost:5173/ |
| Next.js | `cd next && npm run dev -- --port 3000` | http://localhost:3000/ |
| Angular | `cd angular && npm start -- --port 4200` | http://localhost:4200/ |
| Vue | `cd vue && npm run dev -- --port 5174 --strictPort` | http://localhost:5174/ |
| HTML | `cd html && python3 -m http.server 8080 --bind 127.0.0.1` | http://127.0.0.1:8080/ |

- **Dependencias:** si falta `node_modules`, ejecutar `npm ci` dentro de la demo correspondiente. Las cuatro aplicaciones requieren `@scrollframe/core` y `@scrollframe/react` o `@scrollframe/element` en archivos `.tgz` versión `0.3.0` de `.cli/local-0.5/`. La demo HTML usa `index.global.js` y `scroll-sequence.css` locales, sin npm.
- **Recursos:** comprobar que `/sequence/manifest.json` responde en cada servidor y que la imagen avanza al hacer scroll. Los cinco manifiestos locales coinciden; están en `public/sequence/` salvo en HTML, donde se sirven desde `html/sequence/`.
- **Inventario verificado en disco:** cada demo tiene 235 frames numerados de `0000` a `0234` y un `poster.webp` en cada variante (`mobile`, `tablet`, `desktop`, `large`). Se verificaron los nombres y tamaños no nulos, no la reproducción en navegador.
- **Carga del manifiesto:** React y Next.js importan el JSON al compilar; Angular, Vue y HTML usan la URL `/sequence/manifest.json`. Al centralizar los recursos, mantener disponible el JSON para ambos tipos de carga.
- **Antes de migrar:** la raíz no es un repositorio Git. Las cinco demos son repositorios independientes con cambios locales. Revisar `git status` en cada uno y preservar esos cambios antes de trasladar archivos. No copiar `.git` al monorepo.

## Tareas pendientes

### 1. Conectar el playground con Scrollframe

- [x] Inventariar las cinco demos y registrar cómo se ejecutan hoy. Ver [Ejecución local actual](#ejecución-local-actual).
- [ ] Integrar las demos en `playground/` dentro del monorepo de Scrollframe y registrarlas en el workspace de pnpm. Excluir dependencias instaladas y salidas generadas.
- [ ] Sustituir los paquetes locales y los archivos JS/CSS copiados de la demo HTML por artefactos generados desde el mismo commit de Scrollframe.
- [ ] Verificar desde un clon limpio que se pueden compilar los paquetes y ejecutar las cinco demos sin publicar en npm. Registrar el comando reproducible.

### 2. Generar una sola secuencia de prueba

- [ ] Confirmar que `hero.mp4` (unos 82 MB) es el vídeo de referencia y definir dónde conservarlo para que CI pueda recuperarlo y verificar su integridad.
- [ ] Ejecutar la CLI de Scrollframe con FFmpeg una vez por conjunto de entradas. Compartir `/sequence/manifest.json`, póster y frames entre las cinco rutas.
- [ ] Invalidar la caché cuando cambien el vídeo, la configuración o el generador. Comprobar que el despliegue no incluye cinco copias ni el MP4 original.

### 3. Preparar demos comparables

- [ ] Generar las integraciones con la CLI actual y comprobar que las plantillas resultantes funcionan en cada aplicación.
- [ ] Igualar el contenido, la posición de la secuencia, la longitud de scroll y la configuración de calidad. Mantener el renderizado propio de cada framework.
- [ ] Sustituir los textos de ejemplo por una descripción real de la escena. Dar a cada página un título y una descripción que identifiquen la integración.

### 4. Crear el selector

- [ ] Mostrar únicamente los cinco iconos oficiales centrados sobre fondo blanco, sin cabecera, pie ni desplazamiento. Adaptar la distribución a pantallas estrechas.
- [ ] Usar enlaces con nombre accesible, foco visible y respuesta sutil al pasar el cursor. Verificar navegación con teclado y pantalla táctil.
- [ ] Comprobar que la portada no descarga frames ni código de las aplicaciones.

### 5. Validar las subrutas en un único build

- [ ] Configurar las rutas base de Vite, Angular y Next.js. Reunir los builds en `dist/`, con `index.html` en la raíz y `sequence/` compartido.
- [ ] Servir el resultado localmente y comprobar cada enlace, acceso directo y recarga. Verificar que scripts, estilos, manifiesto y frames responden sin errores ni cruces entre aplicaciones.
- [ ] Comprobar las mismas rutas en una preview de Vercel. Si alguna integración requiere servidor, evaluar un despliegue separado con rewrite antes de recurrir a subdominios visibles.

### 6. Automatizar las pruebas visuales y funcionales

- [ ] Adaptar las pruebas E2E existentes de Scrollframe para ejecutar Playwright sobre las cinco rutas en Chromium, Firefox y WebKit.
- [ ] Cubrir móvil (375×667, 390×844, 412×915), tablet (768×1024) y escritorio (1366×768, 1920×1080). Complementar la emulación con dispositivos físicos.
- [ ] Comparar capturas al inicio, mitad y final del scroll. Revisar nitidez, encuadre, proporciones, fijación de la secuencia y ausencia de frames en blanco.
- [ ] Verificar la selección de imágenes según pantalla y densidad, la carga diferida y el comportamiento con movimiento reducido y ahorro de datos.

### 7. Medir SEO y rendimiento por ruta

- [ ] Inspeccionar la respuesta HTML inicial, la página sin JavaScript y el DOM final por separado. Registrar cuándo aparecen el póster, su texto alternativo, sus dimensiones, la prioridad de carga y el contenido semántico.
- [ ] Ejecutar Lighthouse CI en móvil y escritorio con caché limpia por demo. Conservar resultados por ruta y commit; comparar varias ejecuciones bajo las mismas condiciones.
- [ ] Medir fluidez durante el scroll, memoria, solicitudes y bytes descargados. Revisar las URLs públicas con PageSpeed Insights.
- [ ] Fijar una línea base y acordar qué regresiones bloquean la publicación. No actualizar automáticamente las referencias para aceptar un fallo.

Objetivos iniciales, no resultados medidos: LCP ≤ 2,5 s, CLS ≤ 0,1 e INP ≤ 200 ms. Evaluar INP con datos reales de interacción cuando estén disponibles. En Lighthouse, apuntar a rendimiento ≥ 90, SEO 100 y accesibilidad 100. Las puntuaciones no sustituyen la revisión visual ni garantizan indexación.

### 8. Automatizar previews y producción

- [ ] Configurar GitHub Actions para reconstruir y probar las demos con cada cambio relevante de Scrollframe, incluidas las plantillas de la CLI.
- [ ] Configurar el proyecto de Vercel, confirmar el dominio y generar una preview por pull request con enlaces a las cinco rutas y sus informes.
- [ ] Publicar desde la rama principal solo tras superar los controles acordados. Verificar que un fallo conserva la última versión válida.
- [ ] Comprobar de extremo a extremo que un cambio en Scrollframe llega a la preview sin editar manualmente las demos y que se puede identificar el commit probado.

## Criterio de cierre

Desde una única URL pública se puede abrir y recargar cada implementación, comparar la misma secuencia en móvil y escritorio y consultar los resultados del commit desplegado. Al completar cada fase, adjuntar la evidencia correspondiente junto a sus tareas: comando, informe, captura o URL de preview.
