# NoPodcast

Extensión para Chrome y Firefox que oculta pódcasts, episodios y audio no
musical en [YouTube Music](https://music.youtube.com). El resto del catálogo
(canciones, álbumes, artistas, listas de reproducción, mixes y videoclips)
permanece visible.

La extensión funciona únicamente en escritorio, solo en `music.youtube.com`, y
no recopila ni envía datos. Requiere Chrome/Chromium 111 o superior, o Firefox
140 o superior.

## Qué hace

- Oculta tarjetas de pódcasts y episodios en toda la interfaz: inicio, búsqueda,
  biblioteca, listas, colas y páginas de detalle.
- Oculta el chip **Pódcasts** de la parte superior; se reconoce por los
  metadatos de su filtro, no por su etiqueta.
- Oculta la entrada **Episodios para más tarde** del menú lateral; se reconoce
  por su endpoint `VLSE`/`SE`, no por su texto.
- En listas mixtas conserva los elementos musicales y elimina solo los
  episodios o pistas no musicales.
- Oculta una estantería cuando todos sus elementos han sido ocultados.
- Procesa contenido dinámico: navegación interna, continuaciones y resultados
  que se cargan después.

No se lee ningún texto visible: ni títulos, ni subtítulos, ni etiquetas. La
clasificación usa únicamente metadatos y endpoints. Si una tarjeta no expone
metadatos reconocibles, permanece visible aunque su texto mencione “podcast” o
“entrevista”.

## Opciones y diagnóstico

La página de opciones se abre desde los detalles de la extensión (en Chrome,
**Extensiones → NoPodcast → Detalles → Opciones**; en Firefox,
**Complementos → NoPodcast → Preferencias**). La interfaz está disponible en
inglés y español según el idioma del navegador.

La sección **Diagnóstico** permite activar un registro local de tiempos y
conteos para investigar problemas de rendimiento:

- **Resumen** (predeterminado): registra solo las operaciones que superan los
  50 ms y un resumen periódico.
- **Detallado**: registra cada operación. Puede afectar las mediciones por el
  costo de la propia consola.

Los registros aparecen en la consola del navegador con el prefijo
`[NoPodcast]`. Incluyen tamaños, conteos y distribución por prefijo de IDs; no
incluyen títulos, texto de comentarios ni identificadores. Para capturar la
carga inicial hay que recargar la pestaña después de activar el diagnóstico.
Las preferencias se guardan localmente con `storage.local` y no se sincronizan
ni se envían.

## Estructura

```text
src/
  manifest.base.json       Configuración compartida
  manifest.chrome.json     Particularidades de Chrome
  manifest.firefox.json    ID de Gecko y requisitos de Firefox
  classifier.js            Clasificación a partir de metadatos, enlaces y componentes
  settings.js              Preferencias, normalización y almacenamiento
  debug.js                 Registro de diagnóstico y agregación de métricas
  tree.js                  Selección de raíces del DOM sin dependencias
  content.js               Filtrado del DOM y observador de cambios
  page.js                  Puente en el mundo MAIN; lee datos y marca componentes
  options.html/css/js      Página de opciones
  _locales/                Textos de la interfaz (inglés y español)
  styles.css               Reglas de ocultación temprana
scripts/
  build.mjs                Genera las carpetas y los paquetes
  sanitize-fixture.mjs     Anonimiza la captura usada en las pruebas
tests/
  classifier.test.mjs      Pruebas del clasificador
  settings.test.mjs        Pruebas de preferencias y almacenamiento
  debug.test.mjs           Pruebas del registro de diagnóstico
  tree.test.mjs            Pruebas de la selección de raíces
  locales.test.mjs         Paridad de traducciones y claves del manifiesto
  fixtures/
    ytmusic-home.html      Captura anonimizada de la portada
    README.md              Origen, privacidad y regeneración del fixture
```

## Desarrollo

Requisitos: Node.js 20 o superior.

```bash
git clone https://github.com/Ephrain-91/nopodcast.git
cd nopodcast

npm test          # pruebas del clasificador
npm run build     # genera dist/chrome y dist/firefox
npm run package   # genera dist/nopodcast-chrome.zip y dist/nopodcast-firefox.xpi
```

Las pruebas usan `tests/fixtures/ytmusic-home.html`, una captura anonimizada de
la portada. Para revisar su origen, su privacidad o cómo regenerarla, consulta
`tests/fixtures/README.md`.

### Cargar en Chrome o Chromium

1. Ejecuta `npm run build`.
2. Abre `chrome://extensions`.
3. Activa el modo de desarrollador.
4. Pulsa **Cargar descomprimida** y selecciona `dist/chrome`.

### Cargar en Firefox

1. Ejecuta `npm run build`.
2. Abre `about:debugging#/runtime/this-firefox`.
3. Pulsa **Cargar complemento temporal** y selecciona
   `dist/firefox/manifest.json`.

## Privacidad

- No hay analítica, cookies, cuentas ni telemetría.
- No se envía información a ningún servidor.
- No se usa código remoto.
- Todo el filtrado ocurre localmente en la pestaña de YouTube Music.

La extensión lee los datos que YouTube Music ya cargó en la página, incluidos
los metadatos de sus componentes, y observa el DOM para decidir qué ocultar. No
modifica los datos de la aplicación ni elimina elementos del DOM: solo aplica
`display: none` y marcas internas a los elementos no musicales.

La política completa está en [PRIVACY.md](PRIVACY.md).

## Limitaciones conocidas

- YouTube Music cambia su DOM con frecuencia. Los selectores y la clasificación
  pueden necesitar ajustes.
- Las transmisiones en vivo y el contenido subido por usuarios se conservan en
  esta primera versión; el criterio se revisará después de las pruebas.
- Una tarjeta sin metadatos de pódcast (por ejemplo, una playlist `PL...`
  antigua cuyo único indicio sea el texto “Pódcast”) no se oculta. Es el
  comportamiento conservador: nunca se decide por texto visible.
- Una estantería de programas o pódcasts cuyos elementos no traigan metadatos
  puede quedar visible. No se oculta por el título de la estantería.
- El chip **Pódcasts** se reconoce por la firma de su filtro. Si YouTube cambia
  esa estructura o deja de exponer `element.data`, el chip permanece visible.
- En una página directa de pódcast se ocultan sus elementos, pero la cabecera
  de la página puede seguir visible. No hay redirección ni aviso.

## Autoría y atribución

Desarrollado por Brandon Uscuvilca con asistencia de IA, en particular del
modelo DeepSeek V4.1 Flash 1017. También se usó Kimi K3.1 Pro en menor medida,
para los casos en que DeepSeek no ofreció una solución satisfactoria. El autor
revisó, probó y valida el comportamiento de la extensión.

## Licencia

MIT. Consulta [LICENSE](LICENSE).

## Soporte

Para reportar errores o proponer cambios, abre un issue en
[GitHub](https://github.com/Ephrain-91/nopodcast/issues).
