import { setPosterSrc, setUploadSrc } from '../lib/attachments'
import { attachTerminales, mockAbrirVentana, mockAuditoria, mockCerrar, mockComando, mockCtrlC, mockPreview, mockRepetirConfirmar, mockRepetirPreparar, mockSalida, mockTerminalConfig, mockBorrarCopia, mockTerminalesCarpetas, mockTerminalesNueva, mockTerminalesNuevaTarea } from './mockTerminales'
import { esDatosPeor, tableroPeor } from './mockPeor'
import { createMockLimpieza } from './mockLimpieza'
import { mockClaudeUso } from './mockUsoClaude'
import type { DiosDia, DiosTokens } from '../lib/usoClaude'
import { createMockMemoria } from './mockMemoria'
import { createMockDiario, pasosMock, varianteDiario } from './mockDiario'
import { createMockLibrary, MOCK_LIB_IDS } from './mockLibrary'
import { diagramaArq, diagramaChico } from './diagramas'
import { semilla } from './variarPorSesion'
import { diagramaBife, diagramaLargo, diagramaMensaje, diagramaMensajeLlano } from './diagramasReales'
import { briefMock, diagramaProceso, diagramaSecuencia, digestTurns, preguntasChat, respuestaAvance, respuestaDiagramaArq, respuestaDiagramaProceso, respuestaDiagramaSecuencia, respuestaDiagramasReales, respuestaGrafico, respuestaMulti, respuestaOpcion, respuestaPlan, respuestaPruebas, respuestaTablero, rondasChat, SHOT_ID, textoCompactacion, UPLOADS } from './mockChat'
import { tx } from './tx'
import { normalizeDialog } from '../lib/dialogo'
import {
  ApiError,
  type Agent,
  type AgentCtx,
  type AgentStatus,
  type Api,
  type Aviso,
  type Board,
  type ChatMessage,
  type CopiaHuerfana,
  type ClosePane,
  type ClosePreview,
  type DecidirPermisoRequest,
  type Digest,
  type PedidoPermiso,
  type PedidoResuelto,
  type RegistroPermiso,
  type SessionEvent,
  type TranscriptItem,
} from '../api/types'

let vozLoaded = false
const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      rej(new DOMException('aborted', 'AbortError'))
    })
  })

const PROYECTOS = '/home/usuario/proyectos'

const copiasHuerfanas = (): CopiaHuerfana[] => [
  { ruta: `${PROYECTOS}/tienda-demo-demo-31`, rama: 'feature/DEMO-31', repo: `${PROYECTOS}/tienda-demo`, origen_rama: 'main', origen_nombre: tx('Portada de la tienda', 'Store front page'), borrable: true, motivo: tx('Mergeada y sin cambios pendientes.', 'Merged with no pending changes.') },
  { ruta: `${PROYECTOS}/api-pagos-demo-demo-37`, rama: 'feature/DEMO-37', repo: `${PROYECTOS}/api-pagos-demo`, origen_rama: 'main', origen_nombre: tx('Reintentos del cliente de pasarela', 'Payment gateway client retries'), borrable: false, motivo: tx('Tiene cambios sin commitear en 3 archivos.', 'It has uncommitted changes in 3 files.') },
  { ruta: `${PROYECTOS}/blog-estatico-demo-29`, rama: 'feature/DEMO-29', repo: `${PROYECTOS}/blog-estatico`, origen_rama: 'main', origen_nombre: tx('Páginas del blog y feed RSS', 'Blog pages and RSS feed'), borrable: false, olvidable: true, motivo: tx('La carpeta ya no existe; solo se quita del registro.', 'The folder no longer exists; it is only removed from the registry.') },
]
const hace = (s: number) => Math.floor(Date.now() / 1000) - s

const a = (pane: string, status: AgentStatus, title: string, doing: string, pending: string, mins: number, asks = false, termino = false, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status,
  session_id: `mock-${pane.replace(':', '-')}`,
  cwd: `${PROYECTOS}/tienda-demo`,
  title,
  doing,
  pending,
  asks_user: asks,
  termino,
  last_activity: minsAgo(mins),
  fondo: [],
  ...extra,
})

const ctxOf = (pct: number, compactaciones = 0, minutos = 180): AgentCtx => ({
  pct,
  tokens: Math.round(pct * 10_000),
  window: 1_000_000,
  fuente: 'statusline',
  compactaciones,
  ultima_compactacion: compactaciones ? { ts: minsAgo(minutos), trigger: 'auto', pre: 229_000, post: 22_600 } : null,
})

const mockCtx = (): Record<string, AgentCtx | null> => ({
  'w1:p1': ctxOf(3),
  'wC:p1': ctxOf(18),
  'wC:p2': ctxOf(31, 1, 120),
  'wC:p3': null,
  'w5:pF': ctxOf(41),
  'wP:p1': ctxOf(12),
  'wP:p2': null,
  'wS:p1': null,
  'wG:p1': ctxOf(19, 2, 45),
})

const MOCK_MIN = 22

const mockEstado = (): Record<string, Agent['estado']> => ({
  'w1:p1': {
    hizo: tx('Arreglé el refresco de la lista de recetas', 'Fixed the recipe list refresh'),
    falta: tx('Elegir el diseño de las tarjetas', 'Pick the card design'),
    pide: tx('¿Cuál de las tres opciones preferís?', 'Which of the three options do you prefer?'),
  },
  'wC:p3': { hizo: tx('Ajusté los estilos del carrito y pasaron los tests', 'Tweaked the cart styles and the tests passed') },
})

const mockDialogs = (): Record<string, unknown> => ({
  bash: {
    tipo: 'permiso',
    huella: 'mock-bash',
    pane_id: 'w5:pF',
    permiso: { herramienta: 'Bash', detalle: 'docker compose -f docker-compose.yml up -d --build && curl -s http://localhost:8082/health', descripcion: tx('Levanta web en el puerto 8082 y verifica que responda', 'Starts web on port 8082 and checks that it answers'), completo: true, opciones: ['si', 'si_siempre', 'si_auto', 'no'], regla: 'docker compose *', mas_en_terminal: false },
  },
  edit: {
    tipo: 'permiso',
    huella: 'mock-edit',
    pane_id: 'w5:pF',
    permiso: { herramienta: 'Edit', detalle: '- ports: ["8080:80"]\n+ ports: ["8082:80"]', descripcion: '', completo: true, opciones: ['si', 'si_ediciones', 'no'], regla: null, mas_en_terminal: false, archivo: `${PROYECTOS}/tienda-demo/docker-compose.yml`, replace_all: false },
  },
  question: {
    tipo: 'pregunta',
    huella: 'mock-question',
    pane_id: 'w5:pF',
    pregunta: { preguntas: [{ header: tx('Puerto', 'Port'), texto: tx('¿Paso el compose de web a 8082 o bajo la API mientras tanto?', 'Should I move the web compose to 8082 or stop the API for now?'), multi: false, otro: true, opciones: [
      { label: tx('Pasar web a 8082', 'Move web to 8082'), descripcion: tx('Cambia el mapeo de puertos y deja la API como está.', 'Changes the port mapping and leaves the API as it is.') },
      { label: tx('Bajar la API', 'Stop the API'), descripcion: tx('Libera el 8080 pero corta la demo de la API.', 'Frees 8080 but cuts the API demo.') },
      { label: tx('Dejarlo así', 'Leave it as is'), descripcion: '' },
    ] }] },
  },
  multi: {
    tipo: 'pregunta',
    huella: 'mock-multi',
    pane_id: 'w5:pF',
    pregunta: { preguntas: [{ header: tx('Lenguajes', 'Languages'), texto: tx('¿Qué lenguajes usás en el proyecto?', 'Which languages do you use in the project?'), multi: true, otro: false, opciones: [
      { label: 'Python', descripcion: tx('Backend y scripts', 'Backend and scripts') },
      { label: 'PHP', descripcion: tx('Sitio web', 'Website') },
      { label: 'Go', descripcion: '' },
    ] }] },
  },
  several: {
    tipo: 'pregunta',
    huella: 'mock-several',
    pane_id: 'w5:pF',
    pregunta: { preguntas: [
      { header: 'Editor', texto: tx('¿Con qué editor trabajás?', 'Which editor do you work with?'), multi: false, otro: false, opciones: [{ label: 'Vim', descripcion: tx('Modal, desde el teclado', 'Modal, keyboard-driven') }, { label: 'VSCode', descripcion: tx('Gráfico', 'Graphical') }] },
      { header: tx('Lenguajes', 'Languages'), texto: tx('¿Qué lenguajes usás?', 'Which languages do you use?'), multi: true, otro: false, opciones: [{ label: 'Python', descripcion: '' }, { label: 'PHP', descripcion: '' }, { label: 'Go', descripcion: '' }] },
    ] },
  },
  unknown: { tipo: 'desconocido', pane_id: 'w5:pF', pantalla: tx('────────────────────────────────\n La IA quiere usar una herramienta nueva\n\n ❯ 1. Permitir una vez\n   2. Denegar\n', '────────────────────────────────\n The AI wants to use a new tool\n\n ❯ 1. Allow once\n   2. Deny\n') },
  pedido: {
    tipo: 'pedido',
    pedido: {
      id: 'mock-p1',
      session_id: 'mock-w5-pF',
      pane_id: 'w5:pF',
      herramienta: 'Bash',
      entrada: { command: 'docker compose up -d' },
      estado: 'abierto',
      regla: { herramienta: 'Bash', contenido: 'docker compose *', archivo: `${PROYECTOS}/tienda-demo/.claude/settings.local.json`, huella: 'mock-h' },
    },
  },
})

const pedidosDe = (dialogs: Record<string, unknown>) =>
  new Map<string, PedidoPermiso>(
    Object.values(dialogs)
      .map((d) => (d && typeof d === 'object' && (d as { tipo?: string }).tipo === 'pedido' ? ((d as { pedido: PedidoPermiso }).pedido) : null))
      .filter((p): p is PedidoPermiso => !!p)
      .map((p) => [p.id, { ...p }]),
  )

const mdLong = () => tx(
  '## Qué es\nEs el panel de recetas de la app: muestra todas las recetas guardadas y, al lado, el filtro por ingrediente. Todavía no guarda nada por su cuenta.',
  '## What it is\nThe recipes panel of the app: it shows every saved recipe and, next to it, the ingredient filter. It does not save anything on its own yet.',
)
const mdList = () => tx(
  '**Resumen:** quedaron 3 cambios en `src/pagos/Infrastructure/Gateway/PasarelaGatewayClient.php`:\n- timeouts a 8 s\n- reintento con backoff\n- logs sin PAN',
  '**Summary:** 3 changes left in `src/pagos/Infrastructure/Gateway/PasarelaGatewayClient.php`:\n- 8 s timeouts\n- retry with backoff\n- logs without PAN',
)

function withCtx(board: Board): Board {
  const ctx = mockCtx()
  const estado = mockEstado()
  const pasos = pasosMock()
  for (const w of board.workspaces) for (const t of w.tabs) for (const x of t.agents) { x.ctx = ctx[x.pane_id] ?? null; if (estado[x.pane_id]) x.estado = estado[x.pane_id]; x.paso = pasos[x.pane_id] ?? null }
  return board
}

const MADRE_MOCK = { session_id: 'mock-w1-p1', pane_id: 'w1:p1' }
const HIJA_FAVORITOS = { session_id: 'mock-wG-p1', pane_id: 'wG:p1' }

export function seed(): Board {
  const ws = (id: string, number: number, label: string, status: AgentStatus, tabs: Board['workspaces'][number]['tabs']) => ({ id, number, label, status, tabs })
  const copia = (n: number) => `${PROYECTOS}/tienda-demo-demo-${n}`
  return {
    updated_at: new Date().toISOString(),
    focused_tab_id: 'wC:t1',
    self_pane_id: null,
    workspaces: [
      {
        ...ws('w1', 1, tx('Panel de recetas', 'Recipes panel'), 'idle', [
          { id: 'w1:t1', label: '1', agents: [a('w1:p1', 'idle', tx('Panel de recetas con filtro por ingrediente', 'Recipes panel with ingredient filter'), '', mdLong(), 2, false, false, { modo: 'default', cwd: `${PROYECTOS}/app-recetas`, uso: { total: 184_000, usd: 0.42 } })] },
          { id: 'w1:t2', label: '2', agents: [] },
          { id: 'w1:t3', label: tx('claude suelto', 'loose claude'), agents: [] },
          { id: 'w1:t4', label: '4', agents: [a('w1:p4', 'idle', tx('Tarjetas de recetas', 'Recipe cards'), '', tx('¿Muestro la foto arriba o al costado del título?', 'Should the photo go above or next to the title?'), 5, true, false, { modo: 'default', cwd: `${PROYECTOS}/app-recetas`, uso: { total: 96_000, usd: 0.31 }, origen: MADRE_MOCK, preguntas: 1 })] },
          { id: 'w1:t5', label: '5', agents: [a('w1:p5', 'idle', tx('Revisión del filtro por ingrediente', 'Ingredient filter review'), tx('Listo: 6 hallazgos menores, ninguno bloqueante.', 'Done: 6 minor findings, none blocking.'), '', 20, false, false, { modo: 'plan', cwd: `${PROYECTOS}/app-recetas`, uso: { total: 150_000, usd: 0.44 }, estado: { hizo: tx('Revisé el filtro por ingrediente: 6 hallazgos menores, ninguno bloqueante.', 'Reviewed the ingredient filter: 6 minor findings, none blocking.') }, origen: MADRE_MOCK })] },
        ]),
        pinned: true,
      },
      ws('wC', 2, tx('Tienda demo', 'Demo store'), 'working', [
        { id: 'wC:t1', label: '1', agents: [a('wC:p1', 'working', tx('Portada de la tienda', 'Store front page'), '', tx('Corriendo los tests de integración del carrito; faltan 2 suites.', 'Running the cart integration tests; 2 suites to go.'), 1, false, false, { modo: 'acceptEdits', uso: { total: 1_240_000, usd: 3.85 } })] },
        { id: 'wC:t2', label: tx('Abeja Claude · DEMO-42', 'Claude bee · DEMO-42'), agents: [a('wC:p2', 'working', tx('Filtros del catálogo en copia aparte', 'Catalog filters in a separate copy'), '', tx('Armando los filtros por categoría y precio; ya pasan 14 de 18 tests.', 'Building the category and price filters; 14 of 18 tests pass so far.'), 3, false, false, { modo: 'acceptEdits', cwd: copia(42), uso: { total: 620_000, usd: 1.9 } })] },
        { id: 'wC:t3', label: tx('Abeja Cursor · DEMO-43', 'Cursor bee · DEMO-43'), agents: [a('wC:p3', 'done', tx('Estilos del carrito en copia aparte', 'Cart styles in a separate copy'), '', tx('Listo: ajusté los estilos del carrito y quedó la rama para revisar.', 'Done: cart styles tweaked and the branch is ready for review.'), 25, false, true, { kind: 'cursor', cwd: copia(43), uso: { total: 310_000, usd: 0.74 } })] },
      ]),
      ws('w5', 3, tx('Entornos', 'Environments'), 'blocked', [
        { id: 'w5:tF', label: tx('Entornos', 'Environments'), agents: [a('w5:pF', 'blocked', tx('Entornos locales de la tienda y la API', 'Local environments for the store and the API'), '', tx('El compose de web sigue mapeando 8080:80 y choca con la API. ¿Lo paso a 8082 o bajo la API mientras tanto?', 'The web compose still maps 8080:80 and clashes with the API. Should I move it to 8082 or stop the API for now?'), 7, true, false, { modo: 'default', uso: { total: 540_000, usd: 1.6 } })] },
        { id: 'w5:tH', label: '2', agents: [] },
      ]),
      ws('wP', 4, tx('API de pagos', 'Payments API'), 'working', [
        { id: 'wP:t1', label: '1', agents: [a('wP:p1', 'idle', tx('Reintentos del cliente de pasarela', 'Payment gateway client retries'), '', mdList(), 95, true, false, { modo: 'plan', cwd: `${PROYECTOS}/api-pagos-demo`, uso: { total: 410_000, usd: 1.25 }, preguntas: 2 })] },
        { id: 'wP:t2', label: tx('Webhooks con reintentos', 'Webhook retries'), agents: [a('wP:p2', 'working', tx('Reintentos de webhooks', 'Webhook retries'), '', tx('Agregando el reintento con espera creciente a los webhooks fallidos.', 'Adding exponential backoff to failed webhooks.'), 4, false, false, { kind: 'codex', cwd: `${PROYECTOS}/api-pagos-demo`, uso: { total: 280_000, usd: 0.95 } })] },
      ]),
      ws('wS', 5, tx('Blog estático', 'Static blog'), 'working', [
        { id: 'wS:t1', label: tx('Páginas y RSS', 'Pages and RSS'), agents: [a('wS:p1', 'working', tx('Páginas del blog y feed RSS', 'Blog pages and RSS feed'), '', tx('Sigo leyendo el mismo archivo de plantillas sin avanzar.', 'Still reading the same template file without making progress.'), 6, false, false, {
          kind: 'gemini',
          cwd: `${PROYECTOS}/blog-estatico`,
          uso: { total: 760_000, usd: 0.58 },
          traba: { tipo: 'repetida', desde: hace(9 * 60), detalle: tx('Read repetido sobre plantillas/entrada.html (12 veces)', 'Repeated Read on templates/entry.html (12 times)') },
        })] },
        { id: 'wS:t2', label: '2', agents: [] },
      ]),
      ws('wG', 6, tx('App de recetas', 'Recipes app'), 'idle', [{
        id: 'wG:t1',
        label: '1',
        agents: [{
          ...a('wG:p1', 'idle', tx('Favoritos y lista de compras', 'Favorites and shopping list'), '', tx('El turno terminó; sus abejas siguen trabajando.', 'The turn is over; its bees are still working.'), 2, false, false, { modo: 'default', cwd: `${PROYECTOS}/app-recetas`, uso: { total: 930_000, usd: 2.7 } }),
          fondo: [
            { id: 'mock-cursor', tipo: 'cursor', texto: tx('buscador de recetas', 'recipe search'), desde: 1 },
            { id: 'mock-agente', tipo: 'agente', texto: tx('auditoría de estilos', 'style audit'), desde: 2 },
          ],
          trabajadores: [
            { id: 'mock-codex', nombre: tx('migración de favoritos', 'favorites migration'), ia: 'codex', estado: 'corriendo', inicio: hace(180), fin: null, tipo: 'obrera' },
            { id: 'mock-gemini', nombre: tx('textos de la guía', 'guide copy'), ia: 'gemini', estado: 'ok', inicio: hace(600), fin: hace(120), tipo: 'obrera' },
          ],
          origen: MADRE_MOCK,
        }],
      }, {
        id: 'wG:t2',
        label: '2',
        agents: [a('wG:p2', 'working', tx('Pruebas de la lista de compras', 'Shopping list tests'), '', tx('Corriendo las pruebas sobre las recetas de ejemplo.', 'Running the tests on the sample recipes.'), 1, false, false, { modo: 'acceptEdits', cwd: `${PROYECTOS}/app-recetas`, uso: { total: 120_000, usd: 0.36 }, origen: HIJA_FAVORITOS })],
      }]),
      ws('g1', 7, tx('Terminal propia', 'Own terminal'), 'idle', [
        { id: 'g1:t1', label: '1', agents: [a('g1:p1', 'idle', tx('Ajustes de la API en tu terminal', 'API tweaks in your terminal'), '', tx('Listo para lo siguiente.', 'Ready for the next thing.'), 12, false, false, { modo: 'default', cwd: `${PROYECTOS}/api-pagos-demo`, uso: { total: 88_000, usd: 0.21 } })] },
      ]),
    ],
    terminales: 'ok',
    conflictos: [],
    caidos: [],
  }
}

const svgUrl = (a: string, b: string, label: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="480" height="360" fill="url(#g)"/><rect x="40" y="48" width="400" height="56" rx="10" fill="rgba(255,255,255,.18)"/><rect x="40" y="128" width="260" height="14" rx="7" fill="rgba(255,255,255,.35)"/><rect x="40" y="156" width="340" height="14" rx="7" fill="rgba(255,255,255,.25)"/><text x="40" y="300" font-family="monospace" font-size="22" fill="white">${label}</text></svg>`,
  )}`

const transcripts = new Map<string, TranscriptItem[]>()
const SESION_PRINCIPAL = 'mock-w1-p1'
const ticketDe = (sid: string) =>
  ({
    'mock-w1-p1': `DEMO-40 - ${tx('Panel de recetas', 'Recipes panel')}`,
    'mock-wC-p2': `DEMO-42 - ${tx('Filtros del catálogo', 'Catalog filters')}`,
    'mock-wC-p3': `DEMO-43 - ${tx('Estilos del carrito', 'Cart styles')}`,
  })[sid] ?? ''

function transcriptFor(sid: string, ag?: Agent): TranscriptItem[] {
  const hit = transcripts.get(sid)
  if (hit) return hit
  const out: TranscriptItem[] = []
  let t = Date.now() - 160 * 60_000
  const tick = () => new Date((t += 70_000)).toISOString()
  const user = (text: string) => out.push({ kind: 'user', text, name: '', summary: '', ts: tick() })
  const claude = (text: string, extra: Partial<TranscriptItem> = {}) => out.push({ kind: 'claude', text, name: '', summary: '', ts: tick(), ...extra })
  if (sid !== SESION_PRINCIPAL) {
    const q = preguntasChat()
    user(q.corto)
    out.push({ kind: 'tool', text: '', name: 'Read', summary: `${ag?.cwd ?? PROYECTOS}/README.md`, ts: tick() })
    claude(ag?.pending || ag?.doing || tx('Sigo con la tarea.', 'Still on the task.'))
    // Trabajando: el turno arrancó hace un rato con un pedido de Ando y ahora corre una herramienta.
    if (ag?.status === 'working') {
      const inicio = Date.now() - 102_000
      out.push({ kind: 'user', text: tx('Seguí con los tests que faltan.', 'Go on with the missing tests.'), name: '', summary: '', ts: new Date(inicio).toISOString() })
      out.push({ kind: 'tool', text: '', name: 'Bash', summary: 'npm test -- filtros', ts: new Date(inicio + 60_000).toISOString() })
    }
    transcripts.set(sid, out)
    return out
  }
  const q = preguntasChat()
  const rondas = rondasChat()
  for (let round = 0; round < 6; round++) {
    if (round === 5) out.push({ kind: 'compact', text: textoCompactacion(), name: '', summary: '', ts: tick(), compact: { trigger: 'auto', pre: 228_986, post: 22_618 } })
    for (const [i, [ask, tools, answer]] of rondas.entries()) {
      user(i === 2 ? `${ask} (Adjunto: ${UPLOADS}/${SHOT_ID})` : ask)
      for (const [name, summary] of tools) out.push({ kind: 'tool', text: '', name, summary, ts: tick() })
      claude(answer)
    }
  }
  claude(respuestaOpcion())
  user(q.secuencia)
  out.push({ kind: 'tool', text: '', name: 'Artifact', summary: 'panel-recetas.html', ts: tick(), lib_ids: [MOCK_LIB_IDS.html, MOCK_LIB_IDS.image] })
  out.push({ kind: 'imagenes', text: '', name: '', summary: '', ts: tick(), fotos: [{ id: MOCK_LIB_IDS.captura1 }] })
  claude(respuestaDiagramaSecuencia(diagramaSecuencia()), { lib_ids: [MOCK_LIB_IDS.secuencia] })
  user(q.bife)
  claude(respuestaDiagramaProceso(diagramaProceso()))
  claude(respuestaMulti())
  user(q.plan)
  claude(respuestaPlan())
  user(q.pruebas)
  claude(respuestaPruebas())
  claude(respuestaAvance())
  user(q.tablero)
  claude(respuestaTablero())
  user(q.grafico)
  claude(respuestaGrafico())
  claude(respuestaDiagramasReales(diagramaMensajeLlano(), diagramaMensaje(), diagramaBife(), diagramaLargo()), { lib_ids: [MOCK_LIB_IDS.mensaje, MOCK_LIB_IDS.bife, MOCK_LIB_IDS.llano] })
  user(q.diagrama)
  out.push({
    kind: 'imagenes',
    text: '',
    name: '',
    summary: '',
    ts: tick(),
    fotos: [MOCK_LIB_IDS.captura1, MOCK_LIB_IDS.captura2, MOCK_LIB_IDS.captura3, MOCK_LIB_IDS.captura4, MOCK_LIB_IDS.captura5, MOCK_LIB_IDS.captura6, MOCK_LIB_IDS.captura7].map((id) => ({ id })),
  })
  claude(respuestaDiagramaArq(diagramaArq(), diagramaChico()), { lib_ids: [MOCK_LIB_IDS.diagramaArq, MOCK_LIB_IDS.diagramaChico] })
  transcripts.set(sid, out)
  return out
}

const slug = (name: string) => name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'archivo'
const dataUrls = new Map<string, string>()
const videoInicio = new Map<string, number>()

const mockStart = Date.now()

/** Avisos de ejemplo que suman las piezas montadas. */
export const avisosMockExtra: Aviso[] = []

function mockAvisos(): Aviso[] {
  const now = Math.floor(Date.now() / 1000)
  const hoyAt = (h: number, m: number) => {
    const d = new Date()
    d.setHours(h, m, 0, 0)
    return Math.min(now - 60, Math.floor(d.getTime() / 1000))
  }
  const ayerAt = (h: number, m: number) => hoyAt(h, m) - 86400
  const mk = (id: number, ts: number, kind: Aviso['kind'], titulo: string, cuerpo: string, extra: Partial<Aviso> = {}): Aviso => ({
    id, ts, kind, titulo, cuerpo, session_id: '', pane_id: '', fecha: '', mr: '', tag: '', entregado: true, leido: false, motivo: '', ...extra,
  })
  const revisar = tx('Revisá la sesión en Colmena.', 'Check the session in Colmena.')
  return [
    mk(1, ayerAt(10, 12), 'done', tx('La abeja Cursor terminó', 'The Cursor bee finished'), revisar, { session_id: 'mock-wC-p3' }),
    mk(2, ayerAt(14, 30), 'cierre', tx('Se cerró una pestaña', 'A tab was closed'), tx('Se cerró la pestaña «Prueba de feed».', 'The tab "Feed test" was closed.'), { pane_id: 'wS:t9' }),
    mk(3, ayerAt(18, 5), 'terminal', tx('Se escribió en una terminal', 'Something was typed in a terminal'), tx('Revisá la actividad de terminales.', 'Check the terminal activity.'), { pane_id: 'wS:t2' }),
    mk(4, hoyAt(9, 30), 'asks', tx('Claude te pregunta', 'Claude is asking you'), tx('¿Cuál de las tres opciones preferís?', 'Which of the three options do you prefer?'), { session_id: 'mock-w1-p1' }),
    mk(5, hoyAt(11, 2), 'blocked', tx('Claude espera una aprobación', 'Claude is waiting for approval'), tx('Quiere levantar los contenedores de la web y la API.', 'It wants to start the web and API containers.'), { session_id: 'mock-w5-pF' }),
    mk(6, hoyAt(12, 45), 'test', 'Colmena', tx('Las notificaciones funcionan.', 'Notifications are working.'), { entregado: false }),
    mk(7, hoyAt(13, 10), 'done', tx('Claude terminó en la API de pagos', 'Claude finished in the payments API'), revisar, { session_id: 'mock-wP-p1', entregado: false }),
    mk(8, hoyAt(13, 40), 'mr', tx('Falló el pipeline', 'The pipeline failed'), `tienda-demo !412: ${tx('feat: checkout con cuotas sin interés', 'feat: checkout with interest-free installments')}`, { mr: '101:412' }),
    mk(9, hoyAt(13, 55), 'vigia', tx('MR !31: pipeline en verde', 'MR !31: pipeline green'), tx('El pipeline de api-pagos-demo pasó; ya podés revisarlo.', 'The api-pagos-demo pipeline passed; you can review it now.'), { mr: '102:31' }),
    mk(10, hoyAt(14, 5), 'encadenar', tx('La abeja Claude arrancó la tarea siguiente', 'The Claude bee started the next task'), tx('DEMO-42 terminó y arrancó DEMO-44 en una copia aparte.', 'DEMO-42 finished and DEMO-44 started in a separate copy.'), { session_id: 'mock-wC-p2' }),
    mk(11, hoyAt(14, 20), 'entorno', tx('Entornos: puerto ocupado', 'Environments: port in use'), tx('El puerto 8080 ya está en uso; el compose de la web no pudo levantar.', 'Port 8080 is already in use; the web compose could not start.'), { session_id: 'mock-w5-pF' }),
    mk(12, hoyAt(14, 30), 'progreso', tx('La abeja Claude va por la mitad', 'The Claude bee is halfway there'), tx('Filtros del catálogo: pasan 14 de 18 tests.', 'Catalog filters: 14 of 18 tests pass.'), { session_id: 'mock-wC-p2' }),
    mk(13, hoyAt(14, 40), 'pestana', tx('La abeja Claude pide abrir una pestaña', 'The Claude bee asks to open a tab'), tx('Quiere abrir una pestaña en tienda-demo para probar el carrito.', 'It wants to open a tab in tienda-demo to try the cart.'), { session_id: 'mock-wC-p2', pedido: '550e8400-e29b-41d4-a716-446655440000' }),
    mk(14, hoyAt(14, 50), 'trabada', tx('Gemini parece trabada en el blog', 'Gemini looks stuck on the blog'), tx('Hace 9 minutos lee el mismo archivo sin avanzar.', 'For 9 minutes it has been reading the same file without progress.'), { session_id: 'mock-wS-p1' }),
    ...avisosMockExtra,
  ].sort((a, b) => a.id - b.id)
}

export function createMockApi(onUnauthorized: () => void): Api {
  const peor = esDatosPeor(location.search, import.meta.env.DEV)
  let board = peor ? tableroPeor() : withCtx(seed())
  transcripts.clear()
  const dialogs = mockDialogs()
  const mockPedidos = pedidosDe(dialogs)
  if (!peor) attachTerminales(board)
  const library = createMockLibrary()
  const charla = [
    tx('Ana: Arrancamos con el estado de la lista de compras.', 'Ana: Let\'s start with the status of the shopping list.'),
    tx('Bruno: El filtro por ingrediente tarda con muchas recetas.', 'Bruno: The ingredient filter is slow with many recipes.'),
    tx('Carla: Lo pasamos a una búsqueda con índice y medimos de nuevo.', 'Carla: Let\'s move it to an indexed search and measure again.'),
    tx('Ana: Dale, lo dejo en las pendientes de la semana.', 'Ana: Sounds good, I\'ll add it to the weekly to-dos.'),
  ].join('\n')
  let fails = 0
  let logged = new URLSearchParams(location.search).get('mock') !== 'login'
  const history: ChatMessage[] = []
  const sentIds = new Set<string>()
  let onSession: ((e: SessionEvent) => void) | undefined
  let emitBoard: ((b: Board) => void) | undefined
  let onResueltos: (() => void) | undefined
  const ahoraS = () => Math.floor(Date.now() / 1000)
  let resueltos: PedidoResuelto[] = [
    { id: '550e8400-e29b-41d4-a716-4466554400a1', accion: 'tarea', titulo: 'Tarea de ejemplo', estado: 'lanzada', origen: { session_id: 'mock-w1-p1', pane_id: 'w1:p1' }, pane_id: 'wC:p2', ts: ahoraS() - 600 },
    { id: '550e8400-e29b-41d4-a716-4466554400a2', accion: 'abrir', titulo: 'Pestaña de ejemplo', estado: 'rechazada', origen: { session_id: 'mock-w1-p1', pane_id: 'w1:p1' }, ts: ahoraS() - 1800 },
  ]
  const dejarResuelto = (id: string, estado: 'lanzada' | 'rechazada', pane_id?: string) => {
    // Los pedidos del demo los hace la abeja Claude: su resuelto queda en ese mismo chat.
    resueltos = [{ id, accion: 'abrir', titulo: tx('Pedido de ejemplo', 'Example request'), estado, origen: { session_id: 'mock-wC-p2', pane_id: 'wC:p2' }, ...(pane_id ? { pane_id } : {}), ts: ahoraS() }, ...resueltos.filter((r) => r.id !== id)]
    onResueltos?.()
  }
  const held = new Map<string, string[]>()
  const closed = new Map<string, { ok: boolean; sesiones: { session_id: string | null; cwd: string; titulo: string }[]; event: ChatMessage | null }>()

  const closePreview = (tipo: 'tab' | 'workspace', targetId: string): ClosePreview => {
    const w = tipo === 'workspace' ? board.workspaces.find((x) => x.id === targetId) : board.workspaces.find((x) => x.tabs.some((t) => t.id === targetId))
    const tabs = tipo === 'workspace' ? w?.tabs : w?.tabs.filter((t) => t.id === targetId)
    if (!w || !tabs?.length) throw new ApiError(404, tx('Ya no existe', 'It no longer exists'))
    if (w.pinned) {
      if (tipo === 'workspace' || w.tabs.length < 2) throw new ApiError(400, tx('Ese espacio está protegido', 'That workspace is protected'))
      if (tabs[0].agents.length || tabs[0].terminales?.some((t) => t.proceso === 'claude'))
        throw new ApiError(403, tx('Esa pestaña del espacio protegido tiene una sesión de IA', 'That tab of the protected workspace has an AI session'))
    }
    const panes = tabs.flatMap((t): ClosePane[] =>
      t.agents.length
        ? t.agents.map((x) => ({ pane_id: x.pane_id, kind: x.kind, status: x.status, titulo: x.title, session_id: x.session_id, cwd: '/home/usuario/proyectos/tienda-demo', proceso: null }))
        : t.terminales?.length
          ? t.terminales.map((x) => ({ pane_id: x.pane_id, kind: null, status: null, titulo: x.titulo, session_id: null, cwd: x.cwd, proceso: x.estado === 'prompt' ? null : x.proceso }))
          : [{ pane_id: `${t.id}:term`, kind: null, status: null, titulo: '', session_id: null, cwd: '/home/usuario/proyectos/tienda-demo', proceso: t.id === 'wS:t2' ? 'node' : 'bash' }],
    )
    const bloqueantes = panes.filter((x) => x.status && x.status !== 'idle' && x.status !== 'done').map((x) => ({ pane_id: x.pane_id, status: x.status! }))
    const label = tipo === 'workspace' ? w.label : tabs[0].label
    return {
      tipo,
      target_id: targetId,
      label,
      workspace_label: w.label,
      cierra_workspace: tipo === 'tab' && w.tabs.length === 1,
      tab_count: tipo === 'tab' ? 1 : w.tabs.length,
      panes,
      bloqueantes,
      huella: `mock-${tipo}-${targetId}-${panes.map((x) => `${x.pane_id}:${x.status}`).join(',')}`,
    }
  }
  setPosterSrc((id) => svgUrl('#3b4a6b', '#141b2b', id.replace(/^\d{8}-\d{6}-/, '')))
  setUploadSrc((id) => dataUrls.get(id) ?? (id === SHOT_ID ? svgUrl('#d0533a', '#7a1f3d', tx('chat · 401 token vencido', 'chat · 401 expired token')) : svgUrl('#2f6b5a', '#17313a', id)))

  const todos = () => board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents))
  const agentOf = (pane: string) => todos().find((x) => x.pane_id === pane)

  const answer = (ag: Agent, list: TranscriptItem[], texts: string[]) => {
    const sid = ag.session_id!
    for (const text of texts) list.push({ kind: 'user', text, name: '', summary: '', ts: new Date().toISOString() })
    ag.last_activity = new Date().toISOString()
    onSession?.({ session_id: sid, mtime: String(Date.now() / 1000) })
    setTimeout(() => {
      list.push({ kind: 'tool', text: '', name: 'Read', summary: `${ag.cwd}/README.md`, ts: new Date().toISOString() })
      list.push({ kind: 'claude', text: tx('Recibido, lo reviso y te cuento.', 'Got it, I will look into it and report back.'), name: '', summary: '', ts: new Date().toISOString() })
      onSession?.({ session_id: sid, mtime: String(Date.now() / 1000) })
    }, 1800)
  }

  let avisosLeidos = 3
  let onOrdenTablero: ((orden: string[]) => void) | undefined
  let onOrdenPestanas: ((e: { grupo: string; orden: string[] }) => void) | undefined
  let atajosMock: Record<string, string> = {}
  let ordenTablero: string[] = []
  let plegadasTablero: string[] = []
  let desplegadasTablero: string[] = []
  let permisosAjustesMock = { desde_app: false, origen: 'config' as 'app' | 'config', espera: 120 }
  let ordenPestanas: Record<string, string[]> = {}
  const avisos = mockAvisos()
  const need = () => {
    if (!logged) {
      onUnauthorized()
      throw new ApiError(401, tx('No autenticado', 'Not signed in'))
    }
  }

  // Las sesiones para probar a mano (selector de autonomía, pregunta de una y de varias) no cambian de estado solas.
  const FIJAS = new Set(['g1:p1', 'w1:p4', 'wP:p1'])
  const mutate = () => {
    const agents = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).filter((x) => x.kind === 'claude' && x.title !== 'shell' && !FIJAS.has(x.pane_id))
    const pick = agents[Math.floor(Math.random() * agents.length)]
    const cycle: Record<AgentStatus, AgentStatus> = { idle: 'working', working: Math.random() < 0.3 ? 'blocked' : 'done', blocked: 'working', done: 'idle', unknown: 'idle' }
    pick.status = cycle[pick.status]
    pick.last_activity = new Date().toISOString()
    pick.asks_user = pick.status === 'blocked'
    if (pick.status === 'working') pick.pending = tx('Trabajando… ', 'Working… ') + pick.pending.replace(/^(Trabajando|Working)… /, '')
    for (const w of board.workspaces) {
      const st = w.tabs.flatMap((t) => t.agents.map((x) => x.status))
      w.status = st.includes('blocked') ? 'blocked' : st.includes('working') ? 'working' : st.every((s) => s === 'done') ? 'done' : 'idle'
    }
    board = { ...structuredClone(board), updated_at: new Date().toISOString() }
  }

  const tk = (n: number): DiosTokens => ({ input: Math.round(n * 0.02), cache_write: Math.round(n * 0.18), cache_read: Math.round(n * 0.7), output: Math.round(n * 0.1), mensajes: Math.ceil(n / 60_000), total: n })
  const usoHoy = 640_000
  const historial = (n: number): DiosDia[] => {
    const base = [0, 310_000, 820_000, 1_240_000, 960_000, 1_610_000, 450_000, 0, 700_000, 1_130_000, 1_380_000, 890_000, 1_520_000, 1_070_000, 520_000, 240_000, 980_000, 1_290_000, 1_700_000, 1_150_000, 760_000, 1_340_000, 610_000, 90_000, 870_000, 1_460_000, 1_020_000, 1_580_000, 1_210_000]
    const out: DiosDia[] = []
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const fecha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      out.push({ fecha, ...tk(i === 0 ? usoHoy : base[(n - 1 - i) % base.length]) })
    }
    return out
  }
  const limpieza = createMockLimpieza()
  const memoria = createMockMemoria()
  const diarioMock = createMockDiario(varianteDiario(location.search))

  return {
    ...limpieza,
    ...memoria,
    ...diarioMock,
    async getConsumo() {
      await sleep(240)
      const con = new URLSearchParams(location.search).get('falla') === 'consumo'
      return {
        app: { ts: new Date().toISOString(), version: '0.20261128.1430', cpu_pm: 8, ram_mb: 92, webview_mb: 310, procesos: 4 },
        back: { cpu_pm: 3, ram_mb: 118 },
        versiones: [
          { version: '0.20261120.0900', muestras: 220, cpu_pm: 9, ram_mb: con ? 90 : 88 },
          { version: '0.20261128.1430', muestras: 38, cpu_pm: 8, ram_mb: con ? 150 : 92 },
        ],
        regresion: con ? { version: '0.20261128.1430', anterior: '0.20261120.0900', metrica: 'ram_mb' as const, antes: 90, ahora: 150 } : null,
      }
    },
    async login(pin) {
      await sleep(450)
      if (fails >= 5) throw new ApiError(429, tx('Demasiados intentos', 'Too many attempts'), 600)
      if (pin !== '1234') {
        fails++
        throw new ApiError(fails >= 5 ? 429 : 401, fails >= 5 ? tx('Demasiados intentos', 'Too many attempts') : tx('PIN incorrecto', 'Wrong PIN'), fails >= 5 ? 600 : null)
      }
      logged = true
    },
    async getBoard() {
      await sleep(250)
      need()
      return structuredClone(board)
    },
    async getOrdenTablero() {
      await sleep(80)
      need()
      return { orden: [...ordenTablero], pestanas: { ...ordenPestanas }, plegadas: [...plegadasTablero], desplegadas: [...desplegadasTablero], silenciadas: [] }
    },
    async setPlegadas(plegadas) {
      await sleep(120)
      need()
      plegadasTablero = [...plegadas]
    },
    async setDesplegadas(desplegadas) {
      await sleep(120)
      need()
      desplegadasTablero = [...desplegadas]
    },
    async setSilencio() {
      await sleep(120)
      need()
    },
    async irAPc() {
      await sleep(120)
      need()
    },
    async cambiarAutonomia(sid, nivel, pin) {
      await sleep(120)
      need()
      if (nivel === 'auto' && !pin) throw new ApiError(403, tx('PIN incorrecto', 'Wrong PIN'))
      for (const w of board.workspaces) for (const t of w.tabs) for (const x of t.agents) if (x.session_id === sid) x.modo = nivel
    },
    async getPermisosAjustes() {
      await sleep(60)
      need()
      return { ...permisosAjustesMock }
    },
    async setPermisosAjustes(desdeApp) {
      await sleep(120)
      need()
      permisosAjustesMock = { desde_app: desdeApp, origen: 'app', espera: permisosAjustesMock.espera }
      return { ...permisosAjustesMock }
    },
    async getAtajos() {
      await sleep(60)
      need()
      return { ...atajosMock }
    },
    async setAtajos(atajos) {
      await sleep(120)
      need()
      atajosMock = { ...atajos }
    },
    async setOrdenTablero(orden) {
      await sleep(120)
      need()
      ordenTablero = [...orden]
      if (!orden.length) ordenPestanas = {}
      onOrdenTablero?.([...ordenTablero])
      if (!orden.length && onOrdenPestanas) onOrdenPestanas({ grupo: '', orden: [] })
    },
    async setOrdenPestanas(grupo, orden) {
      await sleep(120)
      need()
      const next = { ...ordenPestanas }
      if (orden.length) next[grupo] = [...orden]
      else delete next[grupo]
      ordenPestanas = next
      onOrdenPestanas?.({ grupo, orden: [...orden] })
    },
    subscribeBoard({ onBoard, onState, onSession: onSessionEvent, onAviso, onPedidosResueltos: onResueltosCb, onOrdenTablero: onOrdenTableroCb, onOrdenPestanas: onOrdenPestanasCb }) {
      onSession = onSessionEvent
      onResueltos = onResueltosCb
      onOrdenTablero = onOrdenTableroCb
      onOrdenPestanas = onOrdenPestanasCb
      const avisoT = setTimeout(() => {
        if (new URLSearchParams(location.search).has('static')) return
        const id = Math.max(...avisos.map((a) => a.id)) + 1
        avisos.push({ id, ts: Math.floor(Date.now() / 1000), kind: 'done', titulo: tx('La abeja Cursor terminó', 'The Cursor bee finished'), cuerpo: tx('Listo el historial de avisos.', 'The alert history is ready.'), session_id: 'mock-wC-p3', pane_id: '', fecha: '', mr: '', tag: '', entregado: true, leido: false, motivo: '' })
        onAviso?.(id)
      }, 20_000)
      emitBoard = onBoard
      onState('connecting')
      const t0 = setTimeout(() => onState('live'), 400)
      // ?termina=N: la abeja Claude termina su turno a los N segundos (para ver «Trabajó 2 m 14 s»).
      const termina = Number(new URLSearchParams(location.search).get('termina'))
      const finT = termina > 0 ? setTimeout(() => {
        const x = agentOf('wC:p2')
        if (!x) return
        x.status = 'done'
        onBoard(structuredClone(board))
      }, termina * 1000) : undefined
      const iv = setInterval(() => {
        if (new URLSearchParams(location.search).has('static')) return
        mutate()
        onBoard(structuredClone(board))
      }, 6000)
      // Una sesión sube su contexto cada 4 s y se compacta al llegar a 22% para ver la animación.
      const ctxIv = setInterval(() => {
        if (new URLSearchParams(location.search).has('static')) return
        const x = agentOf('wG:p1')
        if (!x?.ctx) return
        const pct = x.ctx.pct + 1
        x.ctx = pct >= MOCK_MIN ? ctxOf(3, x.ctx.compactaciones + 1, 0) : { ...ctxOf(pct, x.ctx.compactaciones), ultima_compactacion: x.ctx.ultima_compactacion }
        onBoard(structuredClone(board))
      }, 4000)
      return () => {
        clearTimeout(avisoT)
        clearTimeout(t0)
        clearTimeout(finT)
        clearInterval(iv)
        clearInterval(ctxIv)
      }
    },
    getTerminalSalida: (paneId, rev, signal) => mockSalida(paneId, rev, signal),
    getTerminalConfig: () => mockTerminalConfig(),
    getTerminalesCarpetas: () => mockTerminalesCarpetas(),
    postTerminalesNueva: (body) => mockTerminalesNueva(body),
    postTerminalesNuevaTarea: (body) => mockTerminalesNuevaTarea(body),
    postTerminalesNuevaTareaConfiar: async () => ({ ok: true as const }),
    postBorrarCopia: () => mockBorrarCopia(),
    getLimpiezaCopias: async () => copiasHuerfanas(),
    getSesionesViejas: async () => [
      {
        session_id: '6f1c1e0b-4a55-4e1d-9d33-1f3c2a7d9e10',
        titulo: tx('Sesión vieja de ejemplo', 'Sample old session'),
        carpeta: '/home/usuario/proyectos/tienda-demo',
        ultimo_ts: new Date().toISOString(),
        ultima_frase: tx('Última línea de la sesión.', 'Last line of the session.'),
      },
    ],
    postBifurcar: async () => ({ ok: true as const, sesion: '00000000-0000-4000-8000-0000000000aa' }),
    postSesionesViejasRetomar: async () => ({ ok: true as const, espacio_id: 'g9', sesion_id: 'g9:p1', pane_id: 'g9:p1' }),
    previewTerminal: (paneId) => mockPreview(paneId),
    terminalCtrlC: (b) => mockCtrlC(b.pane_id),
    cerrarTerminal: (b) => mockCerrar(b.pane_id),
    renombrarTerminal: async () => {},
    repetirPreparar: (b) => mockRepetirPreparar(b.pane_id),
    repetirConfirmar: (b) => mockRepetirConfirmar(b.pane_id, b.ejecutar),
    getTerminalAuditoria: () => mockAuditoria(),
    abrirVentana: (pin) => mockAbrirVentana(pin),
    cerrarVentana: async () => {},
    enviarComando: (b, token) => mockComando(b, token),
    async getAvisos(limite = 50, antes = 0, incluirPrueba = false) {
      await sleep(250)
      need()
      let pool = avisos.filter((a) => !antes || a.id < antes).sort((a, b) => b.id - a.id)
      if (!incluirPrueba) pool = pool.filter((a) => !a.prueba)
      return { items: pool.slice(0, limite), hayMas: pool.length > limite, noLeidos: avisos.filter((a) => a.id > avisosLeidos).length, leidosHasta: avisosLeidos }
    },
    async getPedidosResueltos() {
      await sleep(60)
      need()
      return resueltos.map((r) => ({ ...r }))
    },
    async descartarPedidoResuelto(id) {
      await sleep(60)
      need()
      resueltos = resueltos.filter((r) => r.id !== id)
      onResueltos?.()
    },
    async getPedidosPestana() {
      await sleep(80)
      need()
      const now = Math.floor(Date.now() / 1000)
      return [
        {
          id: '550e8400-e29b-41d4-a716-446655440000',
          carpeta: `${PROYECTOS}/tienda-demo`,
          mensaje: tx('Probá el carrito con una tarjeta rechazada', 'Try the cart with a declined card'),
          origen: { pane_id: 'wC:p2', nombre: tx('Abeja Claude', 'Claude bee'), session_id: 'mock-wC-p2' },
          ts: now,
          vence: now + 600,
        },
        {
          id: '550e8400-e29b-41d4-a716-446655440001',
          carpeta: `${PROYECTOS}/blog-estatico`,
          mensaje: '',
          accion: 'cerrar' as const,
          cierre: { objetivo: 'pestana' as const, tipo: 'tab' as const, target_id: 'wS:t2', label: '2', workspace_label: tx('Blog estático', 'Static blog'), carpeta: `${PROYECTOS}/blog-estatico`, sesiones: 1, terminales: 0 },
          origen: { pane_id: 'wC:p2', nombre: tx('Abeja Claude', 'Claude bee'), session_id: 'mock-wC-p2' },
          ts: now,
          vence: now + 600,
        },
        // ?pedidos=3: una tercera tarjeta, para ver cómo se acomodan las demás al resolver una.
        ...(new URLSearchParams(location.search).get('pedidos') === '3'
          ? [{
              id: '550e8400-e29b-41d4-a716-446655440002',
              carpeta: `${PROYECTOS}/app-recetas`,
              mensaje: tx('Revisá la vista de recetas en el celu', 'Check the recipes view on the phone'),
              origen: { pane_id: 'wC:p2', nombre: tx('Abeja Claude', 'Claude bee'), session_id: 'mock-wC-p2' },
              ts: now,
              vence: now + 600,
            }]
          : []),
      ]
    },
    async abrirPedidoPestana(id) {
      await sleep(80)
      need()
      dejarResuelto(id, 'lanzada', 'w1:p4')
      return { ok: true as const, pane_id: 'w1:p4', pegado: true }
    },
    async vistaCierrePedido() {
      await sleep(80)
      need()
      return { trabajando: false, estados: [], huella: 'mock' }
    },
    async rechazarPedidoPestana(id) {
      await sleep(80)
      need()
      dejarResuelto(id, 'rechazada')
      return { ok: true as const }
    },
    async marcarAvisosLeidos(hasta) {
      await sleep(150)
      need()
      avisosLeidos = Math.max(avisosLeidos, Math.min(hasta, Math.max(...avisos.map((a) => a.id))))
      return avisos.filter((a) => a.id > avisosLeidos).length
    },
    async marcarAvisosDe(filtro) {
      await sleep(100)
      need()
      for (const a of avisos) {
        const hit = ('session_id' in filtro && a.session_id === filtro.session_id) || ('pane_id' in filtro && a.pane_id === filtro.pane_id) || ('kind' in filtro && a.kind === filtro.kind) || ('mr' in filtro && a.mr === filtro.mr)
        if (hit) a.leido = true
      }
      return avisos.filter((a) => a.id > avisosLeidos && !a.leido).length
    },
    async getLibrary(filters, cursor, limit) {
      await sleep(350)
      need()
      return library.list(filters, cursor, limit)
    },
    async getLibraryItem(id, filters) {
      await sleep(120)
      need()
      return library.item(id, filters)
    },
    async getLibrarySessions() {
      await sleep(150)
      need()
      return library.sessions()
    },
    async quitarLibrary(ids) {
      await sleep(250)
      need()
      return library.quitar(ids)
    },
    async getLibraryText(id) {
      await sleep(150)
      need()
      return library.text(id)
    },
    async getLibraryCharla() {
      await sleep(150)
      need()
      return charla
    },
    async getSubagentes(sid) {
      await sleep(250)
      need()
      const t = Math.floor((Date.now() - mockStart) / 1000)
      if (sid !== SESION_PRINCIPAL) {
        const h = semilla(sid) % 3
        if (h === 0) return []
        const trabajando = h === 2
        return [
          {
            id: `s${(semilla(sid) % 0xffffff).toString(16).padStart(7, '0')}`,
            descripcion: trabajando ? tx('Correr las pruebas del módulo', 'Run the module tests') : tx('Buscar dónde se usa la función', 'Find where the function is used'),
            tipo: trabajando ? 'general-purpose' : 'Explore',
            modelo: trabajando ? 'haiku' : 'sonnet',
            estado: trabajando ? 'trabajando' : 'termino',
            inicio: '',
            segundos: trabajando ? 20 + (semilla(sid) % 50) + t : 64,
            paso: trabajando ? tx('Corriendo: pruebas del módulo', 'Running: module tests') : tx('Terminó', 'Finished'),
            tokens: 8000 + (semilla(sid) % 20000),
          },
        ]
      }
      return [
        { id: 'a1b2c3d4', descripcion: tx('Revisar los cambios del filtro de recetas', 'Review the recipe filter changes'), tipo: 'general-purpose', modelo: 'sonnet', estado: 'trabajando', inicio: '', segundos: 95 + t, paso: tx('Leyendo src/recetas/filtro.ts', 'Reading src/recetas/filtro.ts'), tokens: 48200 },
        { id: 'e5f6a7b8', descripcion: tx('Escribir las pruebas de la lista de recetas', 'Write the tests for the recipe list'), tipo: 'general-purpose', modelo: 'haiku', estado: 'trabajando', inicio: '', segundos: 41 + t, paso: tx('Corriendo: pruebas de la lista de recetas', 'Running: recipe list tests'), tokens: 12900 },
        { id: 'c9d0e1f2', descripcion: tx('Buscar dónde se arma la lista de compras', 'Find where the shopping list is built'), tipo: 'Explore', modelo: 'sonnet', estado: 'termino', inicio: '', segundos: 132, paso: tx('Terminó', 'Finished'), tokens: 31000 },
      ]
    },
    async getDigest(sid): Promise<Digest> {
      await sleep(500)
      need()
      const ag = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).find((x) => x.session_id === sid)
      return { title: ag?.title ?? tx('Sesión', 'Session'), last_prompt: digestTurns(sid)[2].text, turns: digestTurns(sid) }
    },
    async getTranscript(sid, before, limit = 60) {
      await sleep(before == null ? 350 : 500)
      need()
      const ag = todos().find((x) => x.session_id === sid)
      if (!ag) throw new ApiError(404, tx('Esa sesión no existe', 'That session does not exist'))
      const all = transcriptFor(sid, ag)
      const end = Math.min(before ?? all.length, all.length)
      const start = Math.max(0, end - limit)
      const turno = [...all].reverse().find((i) => i.kind === 'user')?.ts ?? ''
      return { items: structuredClone(all.slice(start, end)), before: start > 0 ? start : null, title: ag.title, status: ag.status, pane_id: ag.pane_id, status_line: { model: 'Opus 5.5', ticket: ticketDe(sid), ctx_pct: 34, ctx_level: 'caution', vpn: 'up' }, turno_ts: turno }
    },
    async getVideoEstado(id, signal) {
      await sleep(80, signal)
      need()
      // "falla" en el nombre simula un video demasiado largo; si no, tarda unos 6 s en prepararse.
      const desde = videoInicio.get(id) ?? Date.now()
      if (id.includes('falla')) return { estado: 'error', progreso: 0, error: tx('El video supera los 10 minutos', 'The video is longer than 10 minutes') }
      const p = Math.min(1, (Date.now() - desde) / 6000)
      return p >= 1 ? { estado: 'listo', progreso: 1 } : { estado: 'preparando', progreso: Math.round(p * 100) / 100 }
    },
    async getVozEstado() {
      await sleep(120)
      need()
      return { habilitada: true, modelo: 'small', cargado: vozLoaded, ocupada: false, max_segundos: 120 }
    },
    async transcribirVoz(audio, signal) {
      need()
      const mode = new URLSearchParams(location.search).get('voz') ?? ''
      await sleep(mode === 'lento' ? 60_000 : vozLoaded ? 1800 : 3800, signal)
      if (mode === 'ocupada') throw new ApiError(409, tx('Ya hay una transcripción en curso', 'A transcription is already running'))
      if (mode === 'error') throw new ApiError(500, tx('Falló la transcripción', 'The transcription failed'))
      vozLoaded = true
      const texto = mode === 'silencio' ? '' : tx('revisá el formato de las fechas antes de tocar la lista de recetas', 'check the date format before touching the recipe list')
      return { texto, duracion: Math.max(1, audio.size / 4000), proceso: 1.8 }
    },
    async uploadFile(file, onProgress, signal) {
      need()
      const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase() : 'txt'
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
      const id = `${stamp}-${slug(file.name)}.${ext}`
      const forever = file.name.includes('lento')
      const steps = forever ? 6 : 8
      for (let i = 1; i <= steps; i++) {
        await sleep(forever ? 400 : 150, signal)
        onProgress(forever ? i / 10 : i / steps)
      }
      if (forever) await new Promise<never>((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))
      if (file.type.startsWith('image/')) {
        dataUrls.set(id, await new Promise<string>((res) => {
          const r = new FileReader()
          r.onload = () => res(String(r.result))
          r.readAsDataURL(file)
        }))
      }
      if (['mp4', 'mov', 'webm'].includes(ext)) {
        dataUrls.set(id, URL.createObjectURL(file))
        videoInicio.set(id, Date.now())
        return { id, name: file.name, size: file.size, kind: 'video' }
      }
      return { id, name: file.name, size: file.size, kind: ext === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'].includes(ext) ? 'image' : 'text' }
    },
    async abrirEnPc() {
      await sleep(120)
      need()
      return { ok: true as const }
    },
    async markSeen(sessionId) {
      need()
      const ag = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).find((x) => x.session_id === sessionId)
      if (!ag?.termino && ag?.status !== 'done') return
      ag.termino = false
      if (ag.status === 'done') ag.status = 'idle'
      board = { ...structuredClone(board), updated_at: new Date().toISOString() }
      emitBoard?.(structuredClone(board))
    },
    async getClaudeUso() {
      need()
      await sleep(350)
      return mockClaudeUso(historial(30), tk(usoHoy))
    },
    async executeMensaje(body) {
      need()
      await sleep(500)
      if (sentIds.has(body.id)) throw new ApiError(409, tx('Ya se mandó ese mensaje', 'That message was already sent'))
      sentIds.add(body.id)
      if (body.origen !== 'jefe') {
        const ag = agentOf(body.pane_id)
        if (ag?.session_id) {
          const sid = ag.session_id
          const list = transcriptFor(sid, ag)
          // Como el servidor: los videos llevan dónde están los cuadros y la transcripción.
          const files = (body.adjuntos ?? []).map((id) => {
            const p = `${UPLOADS}/${id}`
            return /\.(mp4|mov|webm)$/.test(id) ? `${p} [video: 3 cuadros en ${p}.video/, el nombre dice el segundo, cuadro-0004s.jpg es el segundo 4; transcripción con marcas de tiempo en ${p}.video/transcripcion.txt]` : p
          })
          const text = files.length ? (body.texto ? `${body.texto}${files.map((f) => ` (Adjunto: ${f})`).join('')}` : `Te paso ${files.join(', ')}`) : body.texto
          if (ag.status === 'working') {
            held.set(sid, [...(held.get(sid) ?? []), text])
            return { ok: true, pane_id: body.pane_id, event: null }
          }
          answer(ag, list, [text])
        }
        return { ok: true, pane_id: body.pane_id, event: null }
      }
      const event: ChatMessage = { id: `e${Date.now()}`, role: 'event', text: tx(`Mensaje enviado a ${body.destino}`, `Message sent to ${body.destino}`), ts: new Date().toISOString() }
      history.push(event)
      return { ok: true, pane_id: body.pane_id, event }
    },
    async stopSession(paneId) {
      await sleep(350)
      need()
      const ag = agentOf(paneId)
      if (!ag) throw new ApiError(404, tx('Esa sesión ya no está abierta', 'That session is no longer open'))
      if (ag.status !== 'working') throw new ApiError(409, tx('La sesión no está trabajando', 'The session is not working'))
      ag.status = 'idle'
      ag.last_activity = new Date().toISOString()
      for (const w of board.workspaces) {
        const st = w.tabs.flatMap((t) => t.agents.map((x) => x.status))
        w.status = st.includes('blocked') ? 'blocked' : st.includes('working') ? 'working' : st.every((x) => x === 'done') ? 'done' : 'idle'
      }
      board = { ...structuredClone(board), updated_at: new Date().toISOString() }
      emitBoard?.(structuredClone(board))
      const queued = held.get(ag.session_id ?? '')
      if (queued?.length && ag.session_id) {
        held.delete(ag.session_id)
        const fresh = agentOf(paneId)!
        answer(fresh, transcriptFor(ag.session_id, ag), queued)
      }
    },
    async previewClose(tipo, targetId): Promise<ClosePreview> {
      await sleep(350)
      need()
      return closePreview(tipo, targetId)
    },
    async accionGuardado() {
      throw new ApiError(409, tx('Ese cierre ya terminó', 'That close has already finished'))
    },
    async executeClose(body) {
      await sleep(900)
      need()
      if (closed.has(body.id)) return closed.get(body.id)!
      const p = closePreview(body.tipo, body.target_id)
      if (p.bloqueantes.length) throw new ApiError(409, tx('Frenala primero', 'Stop it first'), null, p.bloqueantes)
      if (p.huella !== body.huella) throw new ApiError(409, tx('La pestaña cambió, revisala de nuevo', 'The tab changed, check it again'))
      const sesiones = p.panes.filter((x) => x.session_id).map((x) => ({ session_id: x.session_id, cwd: x.cwd, titulo: x.titulo }))
      const next = structuredClone(board)
      if (body.tipo === 'workspace') next.workspaces = next.workspaces.filter((w) => w.id !== body.target_id)
      else for (const w of next.workspaces) w.tabs = w.tabs.filter((t) => t.id !== body.target_id)
      board = { ...next, updated_at: new Date().toISOString() }
      emitBoard?.(structuredClone(board))
      const event: ChatMessage | null =
        body.origen === 'jefe' ? { id: `e${Date.now()}`, role: 'event', text: tx(`Cerré ${body.tipo} ${p.label}`, `Closed ${body.tipo} ${p.label}`), ts: new Date().toISOString() } : null
      if (event) history.push(event)
      const res = { ok: true, sesiones, event }
      closed.set(body.id, res)
      return res
    },
    async getDialog(sid) {
      await sleep(400)
      need()
      const ag = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).find((x) => x.session_id === sid)
      if (!ag) throw new ApiError(404, tx('Esa sesión ya no está abierta', 'That session is no longer open'))
      if (ag.status !== 'blocked') return { tipo: 'ninguno' }
      const which = new URLSearchParams(location.search).get('dialog') ?? 'bash'
      if (which === 'pedido') {
        const p = mockPedidos.get('mock-p1')
        if (p) return normalizeDialog({ tipo: 'pedido', pedido: p })
      }
      return normalizeDialog(dialogs[which] ?? dialogs.bash)
    },
    async getPregunta(sid) {
      await sleep(200)
      need()
      const opcion = (label: string, detalle = '', recomendada = false) => ({ label, detalle, recomendada })
      const base = { sig: `mock-${sid}`, session_id: sid, bloques: [] }
      // Una sola pregunta (la caja del notch) y otra sesión con varias («+N más»).
      if (sid === 'mock-w1-p4') {
        return { ...base, pane_id: 'w1:p4', nombre: tx('Tarjetas de recetas', 'Recipe cards'), preguntas: [
          { pregunta: tx('¿Muestro la foto arriba o al costado del título?', 'Should the photo go above or next to the title?'), opciones: [opcion(tx('Arriba', 'Above'), '', true), opcion(tx('Al costado', 'Next to it'))] },
        ] }
      }
      if (sid === 'mock-wP-p1') {
        return { ...base, pane_id: 'wP:p1', nombre: tx('Reintentos del cliente de pasarela', 'Payment gateway client retries'), preguntas: [
          { pregunta: tx('¿Cuántos reintentos máximos?', 'How many retries at most?'), opciones: [opcion('3'), opcion('5', '', true)] },
          { pregunta: tx('¿Espera fija o creciente?', 'Fixed or growing wait?'), opciones: [opcion(tx('Creciente', 'Growing'), '', true), opcion(tx('Fija', 'Fixed'))] },
        ] }
      }
      throw new ApiError(404, `SIN_PREGUNTA ${sid}`)
    },
    async responderPregunta() {
      need()
      await sleep(400)
      return { ok: true }
    },
    async correrComando(_sid, body) {
      need()
      await sleep(400)
      return { ok: true, comando: body.comando }
    },
    async telemetriaComandoNo() {},
    async telemetriaVistas() {},
    async marcarPropuesta(id, decision) {
      return { id, estado: decision === 'ignorar' ? 'ignorada' : decision }
    },
    async answerDialog(body) {
      need()
      await sleep(1400)
      const ag = agentOf(body.pane_id)
      if (!ag || ag.status !== 'blocked') throw new ApiError(409, tx('La sesión ya no espera respuesta', 'The session is no longer waiting for an answer'))
      if (body.pin !== undefined && body.pin !== '1234') throw new ApiError(401, tx('PIN incorrecto', 'Wrong PIN'))
      ag.status = 'working'
      ag.asks_user = false
      for (const w of board.workspaces) {
        const st = w.tabs.flatMap((t) => t.agents.map((x) => x.status))
        w.status = st.includes('blocked') ? 'blocked' : st.includes('working') ? 'working' : st.every((x) => x === 'done') ? 'done' : 'idle'
      }
      board = { ...structuredClone(board), updated_at: new Date().toISOString() }
      emitBoard?.(structuredClone(board))
      return { ok: true, interrumpida: body.permiso === 'no' }
    },
    async getPermisos(): Promise<{ pedidos: import('../api/types').PedidoPermiso[] }> {
      need()
      await sleep(80)
      return { pedidos: [] }
    },
    async getPermisosRegistro(): Promise<{ items: RegistroPermiso[] }> {
      need()
      await sleep(200)
      return {
        items: [
          {
            hora: minsAgo(5),
            categoria: 'auto',
            quien: 'politica',
            regla_politica: 'bash:read-only',
            motivo_politica: tx('comandos de solo lectura', 'read-only commands'),
            herramienta: 'Bash',
            entrada: { command: 'git status' },
            pane_id: 'mock-wG-p1',
            session_id: 'mock-s1',
            sesion: tx('Sesión demo', 'Demo session'),
          },
          {
            hora: minsAgo(12),
            categoria: 'gris',
            regla_politica: 'read:sensitive',
            motivo_politica: tx('ruta fuera del repo', 'path outside the repo'),
            herramienta: 'Read',
            entrada: { file_path: '/etc/hosts' },
            session_id: 'mock-s2',
            sesion: null,
          },
          {
            hora: minsAgo(20),
            categoria: 'usuario',
            regla_politica: 'always-ask',
            motivo_politica: tx('edición en producción', 'edit in production'),
            herramienta: 'Edit',
            entrada: { file_path: 'frontend/src/App.vue', old_string: 'a', new_string: 'b' },
            session_id: 'mock-s1',
            sesion: tx('Sesión demo', 'Demo session'),
          },
          {
            hora: minsAgo(35),
            categoria: 'auto',
            regla_politica: 'write:tmp',
            herramienta: 'Write',
            entrada: { file_path: '/tmp/nota.txt', content: 'demo' },
            session_id: 'mock-s3',
            sesion: tx('Tienda demo', 'Demo store'),
          },
          {
            hora: minsAgo(40),
            categoria: 'gris',
            regla_politica: 'bash:deploy',
            motivo_politica: tx('comando con efectos secundarios', 'command with side effects'),
            herramienta: 'Bash',
            entrada: { command: 'npm run deploy' },
            session_id: 'mock-s4',
            sesion: tx('Despliegue · staging', 'Deploy · staging'),
          },
        ],
      }
    },
    async decidirPermiso(id, req: DecidirPermisoRequest): Promise<PedidoPermiso> {
      need()
      await sleep(400)
      const p = mockPedidos.get(id)
      if (!p) throw new ApiError(404, tx('No existe', 'It does not exist'))
      if (p.estado !== 'abierto' && p.estado !== 'enviando') throw new ApiError(409, tx('El pedido ya no espera', 'The request is no longer waiting'))
      if (req.accion === 'siempre') {
        if (req.pin !== undefined && req.pin !== '1234') throw new ApiError(401, tx('PIN incorrecto', 'Wrong PIN'))
        if (!p.regla || req.huella_regla !== p.regla.huella) throw new ApiError(409, tx('La regla cambió', 'The rule changed'))
        p.estado = 'siempre'
      } else if (req.accion === 'permitir') p.estado = 'permitido'
      else p.estado = 'rechazado'
      mockPedidos.set(id, { ...p })
      return { ...p }
    },
    async getHandoff(name) {
      await sleep(450)
      need()
      if (!/^[a-z0-9][a-z0-9-]{0,80}\.md$/.test(name)) throw new ApiError(404, tx('No existe', 'It does not exist'))
      return briefMock()
    },
    async revokeAll() {
      await sleep(300)
      logged = false
      history.length = 0
    },
  }
}
