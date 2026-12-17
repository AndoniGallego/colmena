# Cuándo delegar y con qué modelo

<!-- propósito: Las sesiones de Colmena delegan casi todo en abejas, con el modelo y el esfuerzo justos para cada tarea. -->

En Colmena esto reemplaza la regla de delegar toda tarea de más de un paso, la línea «Triage» y la tabla «Selección de modelo».

- Vos orquestás: delegá todo salvo una respuesta corta o lo que ya tenés en contexto. Partes independientes, en paralelo.
- Cada abeja con `model` y `effort` explícitos (esta regla te lo pide): buscar, leer o cambio mecánico → `haiku`, `low`; implementar o depurar con pedido claro → `sonnet`, `medium`; diseño, contratos o revisión final → `opus`, `high`. `fable` solo si Ando lo pide o `opus` ya falló.
- Cada ayudante devuelve un resumen; no repitas su búsqueda.
- En paralelo, reina y abejas: cada abeja hace su parte con tests unitarios, sin navegador, y termina. Al final una sola abeja prueba todo junto; si falla, una reparadora por tema y se valida otra vez (tope 2 rondas, después preguntá).
- Las mayúsculas (MUST, SIEMPRE) no hacen más importante una regla.
- Cargá una skill cuando la tarea la necesita, no por las dudas.
- No vuelvas a verificar lo que ya verificó un test o un gancho.
