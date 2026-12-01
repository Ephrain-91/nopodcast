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

## Estructura

```text
src/
  manifest.base.json       Configuración compartida
  manifest.chrome.json     Particularidades de Chrome
  manifest.firefox.json    ID de Gecko y requisitos de Firefox
  classifier.js            Clasificación a partir de metadatos, enlaces y componentes
  content.js               Filtrado del DOM y observador de cambios
  page.js                  Puente en el mundo MAIN; lee datos y marca componentes
  styles.css               Reglas de ocultación temprana
scripts/
  build.mjs                Genera las carpetas y los paquetes
  sanitize-fixture.mjs     Anonimiza la captura usada en las pruebas
tests/
  classifier.test.mjs      Pruebas del clasificador
  fixtures/
    ytmusic-home.html      Captura anonimizada de la portada
    README.md              Origen y proceso de anonimización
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
la portada. La captura original no se incluye en el repositorio; si necesitas
regenerar el fixture, consulta `tests/fixtures/README.md`.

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

## Versión

La versión vive en `package.json`. `scripts/build.mjs` la copia a los dos
manifiestos; no hay que editar `version` a mano en `manifest.*.json`.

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

## Publicación

El ID de Gecko ya está fijado en `nopodcast@ephrain-91.github.io`
(`src/manifest.firefox.json`). No lo cambies después de publicar: Firefox lo usa
para reconocer las actualizaciones de la misma extensión. El manifiesto declara
que no se recopilan datos
(`data_collection_permissions.required: ["none"]`).

Los paquetes generados son:

- `dist/nopodcast-chrome.zip` para Chrome Web Store.
- `dist/nopodcast-firefox.xpi` para Firefox Add-ons.

La publicación inicial es manual. La automatización de la publicación queda
para una fase posterior.

## Autoría y atribución

Desarrollado por Brandon Uscuvilca con asistencia de IA, en particular del
modelo DeepSeek V4.1 Flash 1017. El autor revisó, probó y valida el
comportamiento de la extensión.

## Licencia

MIT. Consulta [LICENSE](LICENSE).

## Soporte

Para reportar errores o proponer cambios, abre un issue en
[GitHub](https://github.com/Ephrain-91/nopodcast/issues).

## Verificación manual

Con una sesión de YouTube Music, comprobar:

- Los episodios y programas de pódcast desaparecen del inicio.
- Las canciones, álbumes, artistas, mixes y listas musicales siguen visibles.
- El chip **Pódcasts** y **Episodios para más tarde** no aparecen, y el resto
  de chips musicales sigue visible.
- Una tarjeta cuyo texto mencione “podcast” pero no traiga metadatos permanece
  visible.
- Una lista mixta conserva sus canciones y pierde solo los episodios.
- Al navegar sin recargar (inicio → búsqueda → biblioteca) el filtrado sigue
  funcionando.
- Al hacer scroll y cargar más contenido, los nuevos elementos también se
  filtran.
- Al abrir una página directa de pódcast, sus episodios quedan ocultos.
- Las transmisiones en vivo y los videos subidos por usuarios siguen visibles.
