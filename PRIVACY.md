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

Para Firefox, el manifiesto declara:

```json
"data_collection_permissions": {
  "required": ["none"]
}
```

Contacto: para dudas o soporte, abre un issue en
https://github.com/Ephrain-91/nopodcast/issues.
