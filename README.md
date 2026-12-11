# SkibidiFitness

**Tu progreso, en serio.** Una aplicación web instalable para seguir tu peso, composición corporal, fotos, fuerza y cardio. Funciona en el ordenador, la tablet y el móvil, y guarda todo en el propio navegador: sin cuentas, sin nube y sin enviar tus datos a ningún servidor.

![SkibidiFitness en escritorio](capturas/perfil-escritorio.png)

## Lo que puedes hacer

### Perfil y cuerpo
- **Datos personales**: nombre, fecha de nacimiento, altura, sexo opcional, nivel de actividad y notas.
- **Medidas completas**: peso, grasa corporal, masa muscular, agua, grasa visceral, masa ósea, TMB, IMC, cintura, pecho, cadera, brazo, muslo y cuello.
- **Evolución visual** de peso, grasa, músculo y cintura, con periodos de 1 mes, 3 meses, 6 meses, 1 año o todo el historial.
- **Objetivo corporal** con métrica, meta y fecha. La app calcula el progreso, el ritmo semanal necesario, la proyección y si vas por delante o por detrás del plan.
- **Fotos de progreso** con fecha, tipo, peso y nota. Galería por meses, edición, borrado y **comparación antes/después** descargable.
- **Formatos de foto**: JPG, PNG, WebP, AVIF, GIF y **HEIC/HEIF** de iPhone. El HEIC se convierte en el propio dispositivo.
- **Importación de báscula en PDF**: detecta fecha, peso, grasa, músculo, agua, grasa visceral, masa ósea, TMB e IMC de informes en español o inglés, y autorrellena un formulario editable antes de guardar.
- **Lectura objetiva** de cada medición: diferencias frente a la anterior, IMC, ritmo, coherencia de los valores y avisos como cambios demasiado rápidos o datos incompatibles.
- Historial completo de medidas y de informes de báscula.

### Entrenamiento
- **Diario de entrenamiento** por día. Cada sesión se crea con el nombre “Entrenamiento dd/mm/yyyy” y se puede editar después.
- **Fuerza**: biblioteca de ejercicios y máquinas, creación de ejercicios propios, series con peso, repeticiones y RPE. Los ejercicios de **peso corporal** registran solo repeticiones; los ejercicios con peso, kilos y repeticiones.
- **Progresión por ejercicio**: mejor peso, 1RM estimado, mejor volumen, gráficas de peso/volumen/repes y todo el historial serie a serie.
- **Cardio**: correr al aire libre, cinta, caminar, bici, natación, remo, elíptica, HIIT y más. Distancia, duración, ritmo medio, velocidad, desnivel, pulso, calorías e inclinación.
- **Importación manual de Strava** desde CSV completo, GPX o JSON. No se conecta a tu cuenta ni pide credenciales.
- **Historial por año, mes, semana o día**, con filtros por hecho/planificado y resumen del periodo.
- **Objetivos deportivos** por semana, mes o año: distancia, tiempo, número de sesiones o mejor peso en un ejercicio.
- **Récords** de fuerza por ejercicio (incluidos los de peso corporal), mejores salidas, mejores ritmos, y mejor día, semana y mes por disciplina.

### Unidades y ajustes
- kg / lb para peso y volumen.
- km / mi / m para distancia, con ritmo en min/km o min/mi y velocidad en km/h o mph.
- cm / in para altura y perímetros.
- Cada sesión de cardio conserva su unidad de distancia y cada sesión de fuerza su unidad de peso.
- Tema automático, claro u oscuro.
- Semana empezando en lunes o domingo.
- Copia de seguridad completa en JSON (incluye fotos), importación, exportación CSV de entrenamientos, datos de ejemplo y borrado total.

![Entrenamiento en escritorio](capturas/entrenamiento-escritorio.png)

| Móvil | Tablet |
| --- | --- |
| ![SkibidiFitness en móvil](capturas/perfil-movil.png) | ![SkibidiFitness en tablet](capturas/perfil-tablet.png) |

> Las capturas usan los datos de ejemplo que puedes cargar desde **Ajustes**. No contienen información real de nadie.

## Abrirla en el ordenador

La opción más sencilla:

1. Haz doble clic en **`Iniciar SkibidiFitness.bat`**.
2. Se abrirá el navegador en `http://127.0.0.1:8088/`. La primera vez puede aparecer un aviso de Windows; permite el acceso a la red solo si quieres probarla desde el móvil.
3. Deja la ventana negra abierta mientras usas la app. Para pararla, pulsa `Ctrl+C` o cierra la ventana.

Si prefieres otro servidor estático, cualquier servidor que sirva esta carpeta funciona:

```powershell
node servidor.js            # http://127.0.0.1:8088
node servidor.js --lan      # muestra también la IP para la Wi-Fi
```

> **Importante:** no abras `index.html` con doble clic. La app funciona, pero el service worker, el modo offline y la instalación como PWA necesitan `http://localhost`, `http://127.0.0.1` o HTTPS.

## Instalarla como aplicación

### En el ordenador
Con la app abierta en Chrome o Edge desde `http://127.0.0.1:8088/`, pulsa el icono de instalar de la barra de direcciones. También puedes usar el botón **Instalar** de la propia app. El icono de la mancuerna aparecerá en el escritorio y se abrirá a pantalla completa.

### En el móvil o la tablet
Para que sea una PWA instalable y funcione **offline**, la página debe estar publicada con **HTTPS**. Tienes dos caminos:

**Opción recomendada: publicar la carpeta**
1. Sube `index.html`, `manifest.webmanifest`, `sw.js`, `assets/` e `icons/` a un hosting estático (Netlify Drop, Cloudflare Pages, GitHub Pages, Vercel…).
2. Abre la URL HTTPS resultante en el móvil.
3. En **iPhone/iPad**: Safari → Compartir → **Añadir a pantalla de inicio**.
4. En **Android**: Chrome → menú ⋮ → **Instalar aplicación** o **Añadir a pantalla de inicio**.

Hay un ZIP listo para publicar en **`SkibidiFitness-web.zip`** (solo contiene los archivos necesarios).

**Solo para probar en la misma Wi-Fi**
1. Ejecuta **`Abrir-en-el-movil.bat`**.
2. Abre en el móvil la dirección que aparece (por ejemplo `http://192.168.1.40:8088/`).
3. Podrás navegar y probar la app, pero Chrome y Safari no permiten instalar una PWA ni activar el modo offline sobre una IP local sin HTTPS.

## Privacidad y datos

- Los datos se guardan en **IndexedDB** de este navegador. Si no está disponible, el estado se guarda en `localStorage` y las fotos avisarán de que no se pueden almacenar.
- No hay cuentas, servidores, analítica, publicidad ni peticiones a servicios externos.
- Los PDFs se leen y los HEIC se convierten **en tu dispositivo**. El archivo original del PDF no se guarda.
- El navegador puede borrar los datos de un sitio si limpias su almacenamiento. Usa **Ajustes → Exportar copia** con regularidad.
- Los datos de cada navegador y dispositivo son independientes. Para pasarlos, exporta el JSON y vuelve a importarlo.
- La app no sustituye el consejo médico. Las proyecciones y análisis son informativos y se basan en tus propios datos.

## Limitaciones conocidas

- **PDFs de báscula**: se necesita texto seleccionable. Un PDF escaneado como imagen no se puede leer sin OCR; la app te ofrece introducir los valores a mano. Está probado con informes en español e inglés y valores en kg/lb.
- **Strava**: la integración es mediante exportación manual (CSV, GPX o JSON), no OAuth. Es intencionado para no necesitar backend ni credenciales.
- **Bioimpedancia**: la grasa y el músculo de una báscula son estimaciones y varían con la hidratación. La app lo avisa en los análisis.
- **Sincronización**: no existe nube. Es una decisión de privacidad; usa las copias de seguridad.
- El algoritmo de 1RM (Epley) es una estimación, no una prueba real.

## Pruebas realizadas

- **23/23 pruebas del motor** (`node tests/core.test.js`): fechas y periodos, conversión de unidades, IMC, objetivos, composición, lecturas de báscula en español e inglés, importación Strava CSV/GPX/JSON, récords, copias de seguridad y datos de ejemplo.
- **Pruebas de interfaz con Chrome real** en anchos de 390 px (móvil), 834 px (tablet) y 1440 px (escritorio), sin errores de JavaScript ni desbordamiento horizontal.
- Flujos comprobados: alta desde cero, medida manual, edición y borrado, objetivo corporal, objetivo deportivo, fotos JPG y HEIC, comparación descargable, PDF español/inglés, importación de Strava, series y repeticiones, sesión de cardio en millas, backup/restauración, persistencia tras recarga, modo offline real con service worker, tema oscuro y reset completo.
- La app también supera la comprobación de instalabilidad de Chrome (manifest e iconos válidos). Chrome en modo incógnito muestra su restricción habitual de instalación.

## Estructura

```text
index.html                  Interfaz y símbolos SVG
manifest.webmanifest        Manifest PWA
sw.js                       Service worker offline
assets/core.js              Motor puro (cálculos, fechas, PDF, Strava, récords)
assets/app.js               Vistas, formularios, persistencia y eventos
assets/styles.css           Base, layout y componentes
assets/perfil.css           Estilos de perfil, fotos, báscula y objetivos
assets/entrenamiento.css    Estilos de entrenamiento, sesiones y récords
assets/interfaz.css         Modales, ajustes y formularios complejos
assets/fonts/               Archivo (OFL) incluida en local
assets/vendor/              PDF.js y heic2any incluidos en local
icons/                      Iconos PWA y logo de mancuerna
tests/core.test.js          Pruebas del motor sin navegador
servidor.js                 Servidor local sin dependencias
Iniciar SkibidiFitness.bat  Arranque en Windows
Abrir-en-el-movil.bat       Arranque para probar en la misma Wi-Fi
```

## Tecnología

HTML, CSS y JavaScript sin frameworks ni proceso de compilación. Datos en IndexedDB, gráficas SVG propias, PWA con service worker. Las librerías PDF.js (Apache 2.0) y heic2any (MIT) están incluidas en local para que la app no dependa de internet. La tipografía Archivo se distribuye con licencia SIL OFL. Consulta **`TERCEROS.md`**.

---

Hecho para mirar tus datos sin agobios y entrenar un poco mejor cada semana.
