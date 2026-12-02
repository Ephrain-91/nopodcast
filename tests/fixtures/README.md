# Fixture de pruebas

`ytmusic-home.html` es la captura de la portada de YouTube Music que usa
`tests/classifier.test.mjs` para comprobar la clasificación con datos reales. Es
el único artefacto capturado que se versiona; la captura original no.

## Origen

1. Captura manual de `https://music.youtube.com/` (portada, idioma español,
   sesión iniciada), guardada como `youtubeMusicStartpage.html` en la raíz del
   repositorio.
2. Ese archivo se procesa con `node scripts/sanitize-fixture.mjs`, que escribe
   `tests/fixtures/ytmusic-home.html`.

Fecha de captura: 15 de noviembre de 2025. `youtubeMusicStartpage.html` está en
`.gitignore`: solo se conserva en local y nunca se sube al repositorio.

## Privacidad

El fixture no contiene datos de la cuenta, historial de búsquedas ni nombres de
usuario. Los IDs de contenido y los textos visibles de las tarjetas son
sintéticos. Se conservan solo la estructura y los metadatos (`pageType`,
`musicVideoType`, enlaces `podcast/`, `params` del chip) que necesita el
clasificador, que nunca lee texto visible. Los IDs sintéticos son deterministas:
repetir el proceso sobre la misma captura genera los mismos valores.

El detalle mecánico de la limpieza está en el encabezado de
`scripts/sanitize-fixture.mjs`.

## Regenerar

```bash
node scripts/sanitize-fixture.mjs
```

No hace falta actualizar los tests: derivan los IDs esperados de los propios
metadatos del fixture (tipos de página, tipos de vídeo y prefijos de `browseId`),
no de valores concretos de la captura.
