# Privacidad de NoPodcast

NoPodcast no recopila, almacena ni transmite datos personales.

- No usa analítica, telemetría, cookies ni cuentas.
- No envía información a servidores propios ni de terceros.
- No carga código remoto.
- Todo el procesamiento ocurre localmente en la pestaña de YouTube Music.

La extensión lee los datos que YouTube Music ya cargó en la página
(`YTMUSIC_INITIAL_DATA` y respuestas internas de la aplicación) y observa el DOM
para ocultar pódcasts y audio no musical. Esa información no sale del
navegador.

Las preferencias (por ejemplo, el registro de diagnóstico) se guardan
localmente con `storage.local`. No se sincronizan, no salen del equipo y no
contienen datos de navegación. El registro de diagnóstico, cuando está activo,
solo escribe tamaños y conteos en la consola local; no incluye títulos, texto
de comentarios ni identificadores.

Para Firefox, el manifiesto declara:

```json
"data_collection_permissions": {
  "required": ["none"]
}
```

Contacto: para dudas o soporte, abre un issue en
https://github.com/Ephrain-91/nopodcast/issues.
