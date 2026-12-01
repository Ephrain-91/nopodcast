# Fixture de pruebas

`ytmusic-home.html` es una captura de la portada de YouTube Music usada por
`tests/classifier.test.mjs` para comprobar la clasificación con datos reales.

## Origen

- Captura manual de `https://music.youtube.com/` (portada, idioma español,
  sesión iniciada).
- Fecha de captura: 15 de noviembre de 2025.
- La captura original (`youtubeMusicStartpage.html`) no se sube al repositorio;
  está en `.gitignore` y solo se conserva en local.

## Anonimización

El fixture se generó con `node scripts/sanitize-fixture.mjs`. El script:

- Sustituye `visitorData`, `DATASYNC_ID`, `XSRF_TOKEN` y la foto de perfil por
  valores ficticios.
- Remapea los IDs de vídeo, playlist, canal y browse de todos los elementos de
  las estanterías a IDs sintéticos.
- Sustituye títulos, artistas, canales y miniaturas de esos elementos por
  textos genéricos, conservando los metadatos (`pageType`, `musicVideoType`,
  enlaces `podcast/`) que necesita el clasificador.
- No conserva títulos ni IDs reales de las tarjetas; solo la estructura y los
  metadatos.

No contiene datos de la cuenta, historial de búsquedas ni nombres de usuario.
Los IDs sintéticos son deterministas: si se vuelve a ejecutar el script sobre
la misma captura, se generan los mismos valores.

## Regenerar

```bash
node scripts/sanitize-fixture.mjs
```

Lee `youtubeMusicStartpage.html` de la raíz y escribe
`tests/fixtures/ytmusic-home.html`. Si cambias la captura, actualiza también
los IDs que usan los tests.
