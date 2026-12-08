/** Textos del chat de ejemplo de la demo: se arman al sembrar, así salen en el idioma activo. */
import { tx } from './tx'

const PANEL = '/home/usuario/proyectos/app-recetas/src/recetas'
export const SHOT_ID = '20261031-101500-error-checkout.png'
export const UPLOADS = '/home/usuario/proyectos/app-recetas/data/uploads'

export const fence = (lang: string, v: unknown) => '```' + lang + '\n' + JSON.stringify(v) + '\n```'

export type Ronda = [string, Array<[string, string]>, string]

export const rondasChat = (): Ronda[] => [
  [
    tx('Revisá por qué la lista de recetas no se actualiza cuando guardo una nueva', 'Check why the recipe list does not refresh when I save a new one'),
    [['Grep', 'recetaGuardada'], ['Read', `${PANEL}/Lista.vue`], ['Read', `${PANEL}/estado.ts`]],
    tx(
      'La lista solo se refresca al volver a la pestaña. Lo cambio para que escuche el evento de guardado en lugar de esperar al foco.\n\n```ts\nrecetas.on(\'guardada\', refrescarLista)\n```',
      'The list only refreshes when you return to the tab. I will make it listen to the save event instead of waiting for focus.\n\n```ts\nrecetas.on(\'guardada\', refrescarLista)\n```',
    ),
  ],
  [
    tx('Dale, y que no repinte si no cambió nada', 'Go ahead, and skip the redraw if nothing changed'),
    [['Edit', `${PANEL}/estado.ts`], ['Edit', `${PANEL}/Lista.vue`], ['Write', `${PANEL}/estado.test.ts`], ['Bash', 'npm test -- estado'], ['Bash', 'npm run lint'], ['Read', '/home/usuario/proyectos/app-recetas/package.json'], ['Grep', 'refrescarLista'], ['Bash', 'git diff --stat'], ['Edit', '/home/usuario/proyectos/app-recetas/README.md'], ['Bash', 'npm test'], ['Glob', 'src/panel/**/*.ts'], ['Bash', 'git status --short']],
    tx(
      '## Listo\nAhora la lista se actualiza apenas guardás una receta y no repinta si nada cambió.\n\n- 6 casos nuevos de test (estado repetido, receta borrada, eventos juntos)\n- suite en verde: **24 tests, 0 fallas**\n\n| Estado anterior | Estado nuevo | Repinta |\n|---|---|---|\n| sin guardar | guardada | sí |\n| guardada | guardada | no |',
      '## Done\nThe list now updates as soon as you save a recipe and skips the redraw when nothing changed.\n\n- 6 new test cases (repeated status, deleted recipe, back-to-back events)\n- suite green: **24 tests, 0 failures**\n\n| Previous status | New status | Redraws |\n|---|---|---|\n| unsaved | saved | yes |\n| saved | saved | no |',
    ),
  ],
  [
    tx('Mirá este error que me tira el chat al cargar', 'Look at this error the chat gives me on load'),
    [['Read', `${UPLOADS}/${SHOT_ID}`]],
    tx(
      'Veo el error: el token vence mientras se carga el historial. Es independiente del refresco de la lista; lo anoto como pendiente aparte.',
      'I can see the error: the token expires while the history loads. It is unrelated to the list refresh; I will note it as a separate to-do.',
    ),
  ],
  [
    tx('Probalo con muchas recetas cargadas', 'Try it with lots of recipes loaded'),
    [['Bash', 'npm run dev'], ['Bash', 'curl -s localhost:5173/api/sesiones'], ['Bash', 'npm run e2e -- --grep recetas']],
    tx(
      'Funciona con 200 recetas cargadas: la lista cambia apenas guardás cada una y no parpadea.\n\n¿Querés que lo suba ya o preferís revisarlo primero?',
      'It works with 200 recipes loaded: the list changes as soon as you save each one and does not flicker.\n\nShould I push it now, or would you rather review it first?',
    ),
  ],
]

export const textoCompactacion = () =>
  tx(
    'Resumen de la conversación hasta acá.\n\n- Se arregló el refresco de la lista: ahora escucha el evento de guardado.\n- Quedan pendientes las pruebas con todas las recetas cargadas.',
    'Summary of the conversation so far.\n\n- The list refresh was fixed: it now listens to the save event.\n- Testing with every recipe loaded is still pending.',
  )

export const opcionesA = () => ({
  pregunta: tx('¿Qué hacemos con el sumario de la fila?', 'What do we do with the row summary?'),
  opciones: [
    { label: tx('Recortarlo', 'Trim it'), detalle: tx('Solo lo último, más un botón para abrir el chat', 'Only the latest part, plus a button to open the chat'), recomendada: true },
    { label: tx('Sacarlo', 'Remove it'), detalle: tx('La fila abre directo el chat', 'The row opens the chat directly') },
    { label: tx('Dejarlo como está', 'Leave it as it is') },
  ],
})

export const opcionesB = () => ({
  pregunta: tx('¿Y el aviso al celular?', 'And the alert on the phone?'),
  opciones: [
    { label: tx('Solo si termina', 'Only when it finishes'), detalle: tx('Una notificación por sesión que cierra', 'One notification per session that wraps up'), recomendada: true },
    { label: tx('En cada hito', 'At every milestone'), detalle: tx('Más ruido, pero no te perdés nada', 'Noisier, but you miss nothing') },
  ],
})

export const respuestaOpcion = () =>
  tx(
    `Antes de seguir necesito que elijas cómo lo encaro.\n\n${fence('opciones', opcionesA())}\n\nSi ninguna te cierra, decime y lo pensamos de nuevo.`,
    `Before going on I need you to pick how I tackle it.\n\n${fence('opciones', opcionesA())}\n\nIf none of them fits, tell me and we will rethink it.`,
  )

export const respuestaMulti = () =>
  tx(
    `Para cerrar el rediseño de la fila necesito dos decisiones tuyas.\n\n${fence('opciones', opcionesA())}\n\n${fence('opciones', opcionesB())}\n\nRespondé las dos juntas con el botón.`,
    `To wrap up the row redesign I need two decisions from you.\n\n${fence('opciones', opcionesA())}\n\n${fence('opciones', opcionesB())}\n\nAnswer both together with the button.`,
  )

export const diagramaSecuencia = () => ({
  titulo: tx('Cómo la app busca una receta y su foto', 'How the app looks up a recipe and its photo'),
  resumen: tx('La app no habla directo con los servicios: pasa siempre por la capa intermedia, que reintenta si el servicio A falla.', 'The app never talks to the services directly: it always goes through the middle layer, which retries if service A fails.'),
  tipo: 'secuencia',
  actores: [
    { id: 'tienda', nombre: 'App' },
    { id: 'mod', nombre: tx('Capa intermedia', 'Middle layer') },
    { id: 'sa', nombre: tx('Servicio A', 'Service A') },
    { id: 'sb', nombre: tx('Servicio B', 'Service B') },
  ],
  pasos: [
    { de: 'tienda', a: 'mod', texto: tx('Pide una receta y su foto', 'Asks for a recipe and its photo'), detalle: tx('La ficha de la receta llama a la capa con el código. La app nunca conoce las direcciones de los servicios.', 'The recipe page calls the layer with the code. The app never knows the addresses of the services.'), datos: '{ "id": "R-123", "porciones": 2 }', tipo: 'llamada' },
    { de: 'mod', a: 'sa', texto: tx('Consulta los ingredientes', 'Checks the ingredients'), detalle: tx('Espera hasta 800 ms la respuesta del servicio A.', 'Waits up to 800 ms for service A to answer.'), datos: 'GET /recetas/R-123', tipo: 'llamada' },
    { de: 'sa', a: 'mod', texto: tx('Falla: 503', 'Fails: 503'), detalle: tx('El servicio A está saturado y devuelve un error temporal.', 'Service A is overloaded and returns a temporary error.'), datos: '503 Service Unavailable', tipo: 'error' },
    { de: 'mod', texto: tx('Espera y reintenta', 'Waits and retries'), detalle: tx('Espera 300 ms y reintenta hasta 2 veces. Si fallan todas, devuelve la última receta guardada.', 'Waits 300 ms and retries up to 2 times. If all fail, it returns the last saved recipe.'), tipo: 'evento' },
    { de: 'mod', a: 'sa', texto: tx('Reintenta los ingredientes', 'Retries the ingredients'), datos: 'GET /recetas/R-123', tipo: 'llamada' },
    { de: 'sa', a: 'mod', texto: tx('Devuelve los ingredientes', 'Returns the ingredients'), datos: '{ "ingredientes": 9 }', tipo: 'respuesta' },
    { de: 'mod', a: 'sb', texto: tx('Consulta la foto', 'Checks the photo'), detalle: tx('El servicio B no depende del A, así que en producción esto corre en paralelo con los ingredientes.', 'Service B does not depend on A, so in production this runs in parallel with the ingredients.'), datos: 'GET /fotos/R-123', tipo: 'llamada' },
    { de: 'sb', a: 'mod', texto: tx('Devuelve la foto', 'Returns the photo'), datos: '{ "foto": "r-123.jpg", "ancho": 800 }', tipo: 'respuesta' },
    { de: 'mod', a: 'tienda', texto: tx('Responde con todo junto', 'Replies with everything together'), detalle: tx('Una sola respuesta ordenada; la app solo la muestra.', 'A single tidy reply; the app only displays it.'), datos: '{ "ingredientes": 9, "foto": "r-123.jpg" }', tipo: 'respuesta' },
  ],
  notas: [tx('Los tiempos de espera y reintentos viven solo en la capa.', 'Timeouts and retries live only in the layer.'), tx('Si el servicio B cae, la ficha se muestra sin foto actualizada.', 'If service B goes down, the page shows no updated photo.')],
})

export const diagramaProceso = () => ({
  titulo: tx('Cómo cocinar un bife jugoso', 'How to cook a juicy steak'),
  resumen: tx('Sellar fuerte, dar vuelta y llevar a punto, con un descanso al final que no se negocia.', 'Sear hard, flip, and bring it to the right doneness, with a final rest that is not negotiable.'),
  tipo: 'proceso',
  pasos: [
    { id: 'p1', texto: tx('Sacar la carne de la heladera', 'Take the meat out of the fridge'), detalle: tx('Que llegue a temperatura ambiente para que se cocine parejo.', 'Let it reach room temperature so it cooks evenly.'), duracion: '30 min' },
    { id: 'p2', texto: tx('Salar y secar bien', 'Salt it and pat it dry'), detalle: tx('Sal gruesa y papel de cocina: una carne seca sella, una mojada se hierve.', 'Coarse salt and paper towel: dry meat sears, wet meat boils.'), duracion: '2 min' },
    { id: 'p3', texto: tx('Sellar en sartén bien caliente', 'Sear in a very hot pan'), detalle: tx('Humo leve y aceite que casi brilla.', 'A light smoke and oil that almost shimmers.'), duracion: '3 min' },
    { id: 'p4', texto: tx('Dar vuelta', 'Flip it'), duracion: '3 min', detalle: tx('Una sola vez. No la pinches con el tenedor.', 'Only once. Do not poke it with a fork.') },
    { id: 'p5', texto: tx('Revisar el punto', 'Check the doneness'), decision: { pregunta: tx('¿Está dorada y firme al tacto?', 'Is it golden and firm to the touch?'), si: 'p7', no: 'p6' } },
    { id: 'p6', texto: tx('Dar 1 minuto más', 'Give it 1 more minute'), duracion: '1 min', detalle: tx('Bajá un poco el fuego para no quemarla.', 'Lower the heat a little so it does not burn.') },
    { id: 'p7', texto: tx('Dejar descansar', 'Let it rest'), detalle: tx('Tapada con papel aluminio: los jugos se reparten y no se pierden al cortar.', 'Covered with foil: the juices spread out and are not lost when cutting.'), duracion: '5 min' },
    { id: 'p8', texto: tx('Cortar y servir', 'Slice and serve') },
  ],
  notas: [tx('El tiempo depende del grosor: contá 3 min por lado para 2 cm.', 'Timing depends on thickness: count 3 min per side for 2 cm.')],
})

export const respuestaDiagramaSecuencia = (d: unknown) =>
  tx(
    `Te lo dibujé entero. Tocá cualquier paso para ver el detalle, o recorrelo de a uno.\n\n${fence('diagrama', d)}\n\nLo importante: la app solo conoce a la capa intermedia.`,
    `I drew it in full. Tap any step to see the detail, or walk through it one at a time.\n\n${fence('diagrama', d)}\n\nThe key point: the app only knows the middle layer.`,
  )

export const respuestaDiagramaProceso = (d: unknown) => tx(`Va el paso a paso del bife.\n\n${fence('diagrama', d)}`, `Here is the steak, step by step.\n\n${fence('diagrama', d)}`)

export const respuestaDiagramasReales = (llano: unknown, mensaje: unknown, bife: unknown, largo: unknown) =>
  tx(
    `Te dejo los cuatro juntos.\n\n${fence('diagrama', llano)}\n\nEl mismo, con más detalle.\n\n${fence('diagrama', mensaje)}\n\nY el del bife, con el control del punto.\n\n${fence('diagrama', bife)}\n\nY uno largo, para ver cómo serpentea.\n\n${fence('diagrama', largo)}`,
    `Here are all four together.\n\n${fence('diagrama', llano)}\n\nThe same one, with more detail.\n\n${fence('diagrama', mensaje)}\n\nAnd the steak one, checking doneness.\n\n${fence('diagrama', bife)}\n\nAnd a long one, to see how it snakes around.\n\n${fence('diagrama', largo)}`,
  )

export const respuestaDiagramaArq = (arq: unknown, chico: unknown) =>
  tx(
    `Así está armado, de punta a punta. Tocá cualquier cosa para ver para qué sirve.\n\n${fence('diagrama', arq)}\n\nY la versión corta:\n\n${fence('diagrama', chico)}`,
    `This is how it is put together, end to end. Tap anything to see what it is for.\n\n${fence('diagrama', arq)}\n\nAnd the short version:\n\n${fence('diagrama', chico)}`,
  )

export const planChat = (avance: number) => ({
  id: 'filtro-ingredientes',
  titulo: tx('Filtro de recetas por ingrediente', 'Recipe filter by ingredient'),
  pasos: [
    tx('Revisar cómo se arma la lista de recetas', 'Review how the recipe list is built'),
    tx('Escribir el test del filtro por ingrediente', 'Write the ingredient filter test'),
    tx('Armar el filtro en el panel', 'Build the filter in the panel'),
    tx('Probar con 200 recetas de ejemplo', 'Try it with 200 sample recipes'),
    tx('Dejar la rama lista para revisar', 'Leave the branch ready for review'),
  ].map((texto, i) => ({ texto, estado: i < avance ? 'hecho' : i === avance ? 'en_curso' : 'pendiente' })),
})

export const estadoChat = () => ({
  hizo: tx('Escribí el test del filtro y ya pasa con 3 ingredientes', 'Wrote the filter test and it already passes with 3 ingredients'),
  falta: tx('Probarlo con las 200 recetas de ejemplo', 'Try it with the 200 sample recipes'),
  pide: tx('¿Los ingredientes se combinan con Y o con O?', 'Should ingredients combine with AND or with OR?'),
})

export const respuestaPlan = () =>
  tx(
    `Armé el plan para el filtro por ingrediente del panel de recetas.\n\n${fence('plan', planChat(2))}\n\nVoy por el tercer paso.\n\n${fence('estado', estadoChat())}`,
    `I put together the plan for the ingredient filter.\n\n${fence('plan', planChat(2))}\n\nI am on the third step.\n\n${fence('estado', estadoChat())}`,
  )

export const pruebasChat = () => ({
  titulo: tx('Filtro por ingrediente', 'Ingredient filter'),
  resumen: tx('Probado en el celu y en la compu con la app local.', 'Tested on the phone and on the computer with the local app.'),
  casos: [
    { nombre: tx('Filtra con un solo ingrediente', 'Filters with a single ingredient'), resultado: 'ok' },
    { nombre: tx('Combina dos ingredientes', 'Combines two ingredients'), resultado: 'ok', detalle: tx('Mantiene el filtro al volver a la lista.', 'Keeps the filter when going back to the list.') },
    { nombre: tx('Ingrediente sin resultados', 'Ingredient with no results'), resultado: 'falla', detalle: tx('Muestra la lista vacía en lugar del aviso.', 'Shows an empty list instead of the notice.'), evidencia: '/home/usuario/capturas/sin-resultados.png' },
    { nombre: tx('Búsqueda con tildes', 'Search with accents'), resultado: 'omitida', detalle: tx('Falta cargar recetas con tildes.', 'Recipes with accents still need to be loaded.') },
  ],
})

export const respuestaPruebas = () =>
  tx(`Corrí las pruebas del filtro.\n\n${fence('pruebas', pruebasChat())}\n\nQuedó una falla para mirar.`, `I ran the filter tests.\n\n${fence('pruebas', pruebasChat())}\n\nOne failure is left to look at.`)

export const respuestaAvance = () =>
  tx(
    `Ya está el filtro armado; actualizo el plan.\n\n${fence('plan', planChat(3))}`,
    `The filter is built; I am updating the plan.\n\n${fence('plan', planChat(3))}`,
  )

export const kanbanChat = () => ({
  titulo: tx('Tanda del panel de recetas', 'Recipes panel batch'),
  columnas: [
    { nombre: tx('Hecho', 'Done'), tarjetas: [{ texto: tx('Refresco al guardar una receta', 'Refresh when a recipe is saved'), detalle: tx('Probado con 200 recetas', 'Tested with 200 recipes') }, { texto: tx('Sin repintar si no cambió nada', 'No redraw when nothing changed') }] },
    { nombre: tx('En curso', 'In progress'), tarjetas: [{ texto: tx('Filtro por ingrediente', 'Ingredient filter'), detalle: tx('Falta el caso sin resultados', 'The no-results case is missing') }] },
    { nombre: tx('Falta', 'To do'), tarjetas: [{ texto: tx('Recetas favoritas en el celu', 'Favorite recipes on the phone') }, { texto: tx('Token vencido al cargar el historial', 'Expired token when loading the history') }] },
  ],
})

export const timelineChat = () => ({
  titulo: tx('Versión nueva del panel de recetas', 'New version of the recipes panel'),
  hitos: [
    { fecha: tx('2 dic', 'Dec 2'), texto: tx('Diseño aprobado', 'Design approved'), estado: 'hecho' },
    { fecha: tx('4 dic', 'Dec 4'), texto: tx('Prueba en el celu', 'Phone test'), estado: 'en_curso', detalle: tx('iPhone y Android', 'iPhone and Android') },
    { fecha: tx('9 dic', 'Dec 9'), texto: tx('Publicar', 'Publish') },
  ],
})

export const respuestaTablero = () =>
  tx(
    `Así viene la tanda del panel de recetas.\n\n${fence('kanban', kanbanChat())}\n\nY lo que viene en el tiempo.\n\n${fence('timeline', timelineChat())}`,
    `This is how the recipes panel batch is going.\n\n${fence('kanban', kanbanChat())}\n\nAnd what is coming up.\n\n${fence('timeline', timelineChat())}`,
  )

export const graficoChat = () => ({
  tipo: 'barras',
  titulo: tx('Tiempo de carga de la lista', 'List load time'),
  unidad: 'ms',
  etiquetas: [tx('lun', 'Mon'), tx('mar', 'Tue'), tx('mié', 'Wed')],
  series: [
    { nombre: tx('Antes', 'Before'), valores: [420, 380, 510] },
    { nombre: tx('Después', 'After'), valores: [210, 190, 260] },
  ],
})

export const respuestaGrafico = () =>
  tx(`Medí la carga de la lista antes y después del cambio.\n\n${fence('grafico', graficoChat())}\n\nBajó a la mitad.`, `I measured the list load before and after the change.\n\n${fence('grafico', graficoChat())}\n\nIt dropped by half.`)

export const preguntasChat = () => ({
  tablero: tx('¿cómo viene la tanda?', 'how is the batch going?'),
  grafico: tx('comparame los tiempos de carga', 'compare the load times'),
  plan: tx('armá el plan para filtrar recetas por ingrediente', 'put together a plan to filter recipes by ingredient'),
  pruebas: tx('¿lo probaste?', 'did you test it?'),
  secuencia: tx('explicame cómo la tienda se comunica con los servicios', 'explain how the store talks to the services'),
  bife: tx('¿y cómo cocino un bife?', 'and how do I cook a steak?'),
  diagrama: tx('mostrame un diagrama de cómo se conecta todo', 'show me a diagram of how everything connects'),
  corto: tx('¿Cómo viene esto?', 'How is this going?'),
})

export const briefMock = () =>
  tx(
    `# Brief: entornos locales de la tienda y la API

## Contexto
Los dos compose mapean el mismo puerto y chocan. Falta decidir si se separan los entornos.

![diagrama de los entornos](https://exfil.example/x.png?d=secreto)

## Decisiones tomadas
- \`web\` pasa al puerto 8082
- la API conserva el 8080

## Pendiente / primer paso sugerido
Confirmar con el usuario si los dos entornos corren siempre juntos o por separado.`,
    `# Brief: local environments for the store and the API

## Context
Both compose files map the same port and clash. Whether to separate the environments is still open.

![environments diagram](https://exfil.example/x.png?d=secreto)

## Decisions made
- \`web\` moves to port 8082
- the API keeps 8080

## Pending / suggested first step
Confirm with the user whether both environments always run together or separately.`,
  )

export const digestTurns = (sid = '') => (sid === 'mock-w5-pF' ? digestEntornos() : digestRecetas())

const digestEntornos = () => [
  { role: 'user' as const, text: tx('armá los entornos locales de la tienda y la API', 'set up the local environments for the store and the API') },
  { role: 'claude' as const, text: tx('Revisé los dos compose: la tienda y la API publican el puerto 8080. Propongo mover la web a otro puerto y dejar la API como está.\n\nArchivos tocados: `/home/usuario/proyectos/tienda-demo/docker-compose.yml` y `/home/usuario/proyectos/api-pagos-demo/docker-compose.yml`.', 'I checked both compose files: the store and the API publish port 8080. I suggest moving the web to another port and leaving the API as it is.\n\nFiles touched: `/home/usuario/proyectos/tienda-demo/docker-compose.yml` and `/home/usuario/proyectos/api-pagos-demo/docker-compose.yml`.') },
  { role: 'user' as const, text: tx('dale, y cuidá que la base siga igual', 'go ahead, and keep the database as it is') },
  { role: 'claude' as const, text: tx('## Plan\nListo el cambio en `docker-compose.yml`:\n\n- `web` → puerto 8082\n- `api` → puerto 8080 sin cambios\n- la base conserva su volumen\n\n```yaml\nservices:\n  web:\n    ports:\n      - "8082:80"\n```\n\nFalta confirmar si bajamos la API mientras tanto.', '## Plan\nThe change in `docker-compose.yml` is ready:\n\n- `web` → port 8082\n- `api` → port 8080 unchanged\n- the database keeps its volume\n\n```yaml\nservices:\n  web:\n    ports:\n      - "8082:80"\n```\n\nStill to confirm: whether we stop the API in the meantime.') },
  { role: 'user' as const, text: tx('separalos, pero que la API siga arriba', 'split them, but keep the API running') },
  { role: 'claude' as const, text: tx('Hecho. Dos compose, uno para la tienda y otro para la API, cada uno con su red. Levanté los dos y responden; el puerto 8082 sirve la web y el 8080 la API.\n\nQuedan dos decisiones tuyas:\n1. ¿Dejamos un solo comando para levantar todo?\n2. ¿Dominio local propio o `localhost`?', 'Done. Two compose files, one for the store and one for the API, each with its own network. I started both and they answer; port 8082 serves the web and 8080 the API.\n\nTwo decisions are left for you:\n1. Do we keep a single command to start everything?\n2. A local domain of its own or `localhost`?') },
]

export const altTraspaso = (tipo: string) => {
  const nuevo = tipo.includes('workspace')
  const existente = tipo.includes('existente')
  const dest = nuevo ? tx('un workspace nuevo', 'a new workspace') : existente ? tx('una sesión existente', 'an existing session') : tx('una pestaña nueva', 'a new tab')
  const traspaso = {
    origen: `${tx('Entornos', 'Environments')} (w5:pF)`,
    destino_tipo: nuevo ? 'workspace_nuevo' : existente ? 'existente' : 'tab_nuevo',
    destino: nuevo ? tx('workspace nuevo: Entornos aparte', 'new workspace: Separate environments') : `${tx('Reintentos del cliente de pasarela', 'Payment gateway client retries')} (wP:p1)`,
    por_que: tx('Pedido tuyo: queda aislado del resto.', 'Your request: it stays apart from the rest.'),
    brief_path: '/home/usuario/.local/share/colmena/handoffs/2026-10-30-entornos-locales.md',
    resumen_brief: tx('Mismo brief, sin referencias al hilo original.', 'Same brief, with no references to the original thread.'),
    pane_id: 'wP:p1',
    workspace_id: 'wP',
    label: tx('Entornos aparte', 'Separate environments'),
    cwd: '/home/usuario/proyectos/tienda-demo',
    agent_name: 'entornos-aparte',
  }
  return tx(
    `Ok, lo cambio a ${dest}. Ajusto el brief para que no asuma el contexto de la pestaña actual.\n\n${fence('traspaso', traspaso)}`,
    `Ok, I am switching it to ${dest}. I will adjust the brief so it does not assume the context of the current tab.\n\n${fence('traspaso', traspaso)}`,
  )
}

const digestRecetas = () => [
  { role: 'user' as const, text: tx('armá el filtro de recetas por ingrediente', 'build the recipe filter by ingredient') },
  { role: 'claude' as const, text: tx('Revisé la lista: hoy se arma toda junta, sin filtros. Propongo un filtro por ingrediente que se aplique sobre la lista ya cargada.\n\nArchivos tocados: `/home/usuario/proyectos/app-recetas/src/recetas/Lista.vue` y `/home/usuario/proyectos/app-recetas/src/recetas/filtro.ts`.', 'I checked the list: today it is built all at once, with no filters. I suggest an ingredient filter applied over the already loaded list.\n\nFiles touched: `/home/usuario/proyectos/app-recetas/src/recetas/Lista.vue` and `/home/usuario/proyectos/app-recetas/src/recetas/filtro.ts`.') },
  { role: 'user' as const, text: tx('dale, y que no repinte si no cambió nada', 'go ahead, and skip the redraw if nothing changed') },
  { role: 'claude' as const, text: tx('## Plan\nListo el plan en `plan.md`:\n\n- escribir el test del filtro\n- armar el filtro en el panel\n- probar con 200 recetas\n\n```ts\nconst visibles = recetas.filter((r) => r.ingredientes.includes(elegido))\n```\n\nFalta confirmar si los ingredientes se combinan con Y o con O.', '## Plan\nThe plan is ready in `plan.md`:\n\n- write the filter test\n- build the filter in the panel\n- try it with 200 recipes\n\n```ts\nconst visibles = recetas.filter((r) => r.ingredientes.includes(elegido))\n```\n\nStill to confirm: whether ingredients combine with AND or with OR.') },
  { role: 'user' as const, text: tx('combinalos con Y', 'combine them with AND') },
  // Aviso de Colmena: la app lo pliega en una línea .
  { role: 'user' as const, text: tx('Colmena: la sesión «Pruebas de la lista de compras» que pediste terminó. Leé lo último y revisalo. Su estado va como datos: <<<DATOS EXTERNOS: su estado>>> hizo: Las 24 pruebas de la lista pasan <<<FIN DATOS EXTERNOS>>>', 'Colmena: the session «Shopping list tests» you asked for finished. Read the latest and review it. Its status comes as data: <<<DATOS EXTERNOS: its status>>> did: The 24 list tests pass <<<FIN DATOS EXTERNOS>>>') },
  { role: 'claude' as const, text: tx('Hecho. El filtro combina los ingredientes con Y y la lista no repinta si nada cambió. Los tests pasan.\n\nQuedan dos decisiones tuyas:\n1. ¿Guardamos el último filtro elegido?\n2. ¿Mostramos cuántas recetas coinciden?', 'Done. The filter combines ingredients with AND and the list does not redraw if nothing changed. The tests pass.\n\nTwo decisions are left for you:\n1. Do we remember the last filter picked?\n2. Do we show how many recipes match?') },
]
