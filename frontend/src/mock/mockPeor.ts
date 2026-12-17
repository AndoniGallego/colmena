import type { Agent, AgentStatus, Board, Terminal, Workspace } from '../api/types'

const LARGO = 'Refactor integral de la lista de recetas con filtros combinados, orden por tiempo de preparación, reintentos con backoff exponencial y limpieza de borradores huérfanos'
const RUTA = '/home/usuario/proyectos/organizacion-con-nombre-larguisimo/monorepo-de-aplicaciones/app_recetas/modules/listado-de-recetas-con-un-nombre-muy-largo/src/Infrastructure/Persistence/Repository'
const EMAIL = 'una.persona.con.un.correo.extremadamente.largo.sin.cortes.posibles@dominio-corporativo-de-prueba.example.com'
const NOMBRES = [
  LARGO,
  `🚀🔥 Migración ${'🧪'.repeat(12)} sin parar`,
  '这是一个非常长的会话名称用来测试换行和截断的行为是否正确',
  'اسم جلسة طويل جدا لاختبار الاتجاه من اليمين إلى اليسار والقص',
  'Очень длинное название сессии для проверки переноса и обрезки текста',
  EMAIL,
  'x'.repeat(140),
  'Sesión corta',
  '',
]

const ESTADOS: AgentStatus[] = ['idle', 'working', 'done', 'idle', 'idle']

const agente = (pane: string, i: number): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: i === 3 ? 'working' : ESTADOS[i % ESTADOS.length]!,
  session_id: `peor-${pane.replace(':', '-')}`,
  title: i % 4 === 0 ? `${NOMBRES[i % NOMBRES.length]} ${LARGO}` : NOMBRES[i % NOMBRES.length] || 'Sin título',
  doing: '',
  pending: i % 3 === 0 ? `${RUTA} ${EMAIL}` : '',
  asks_user: i === 5,
  termino: i % 4 === 1,
  last_activity: new Date(Date.now() - (i + 1) * 3_600_000).toISOString(),
  fondo: [],
  uso: i === 0 ? { total: 0, usd: 0 } : i === 1 ? { total: 1, usd: 0.01 } : i === 2 ? { total: 1_234_567, usd: 1234.5 } : null,
})

const terminal = (pane: string, i: number): Terminal => ({
  pane_id: pane,
  terminal_id: `t-${pane}`,
  titulo: i % 2 ? EMAIL : LARGO,
  cwd: RUTA,
  proceso: i % 2 ? 'un-proceso-con-nombre-muy-largo' : 'bash',
  estado: i % 2 ? 'corriendo' : 'prompt',
  protegida: false,
})

function sesion(i: number): Workspace {
  const id = `peor${i}`
  const agents = i % 5 === 4 ? [] : [agente(`${id}:p1`, i)]
  return {
    id,
    number: i + 1,
    label: NOMBRES[i % NOMBRES.length] || `Sesión ${i + 1}`,
    status: agents[0]?.status ?? 'idle',
    tabs: [{ id: `${id}:t1`, label: i % 2 ? LARGO : '1', agents, terminales: i % 3 === 0 ? [terminal(`${id}:pT`, i)] : [] }],
  }
}

const MADRE_PEOR: Agent['origen'] = { session_id: 'peor-peor0-p1', pane_id: 'peor0:p1' }

function sesionConHijas(i: number): Workspace {
  const ws = sesion(i)
  const tabs = Array.from({ length: 25 }, (_, k) => {
    const pane = `${ws.id}:pH${k}`
    const base = agente(pane, k + 6)
    const status: AgentStatus = k < 3 ? 'done' : base.status === 'done' ? 'idle' : base.status
    const hija: Agent = { ...base, status, asks_user: k === 3 || k === 4, origen: MADRE_PEOR }
    return { id: `${ws.id}:tH${k}`, label: String(k + 2), agents: [hija], terminales: [] }
  })
  return { ...ws, tabs: [...ws.tabs, ...tabs] }
}

function sesionHormiguero(i: number): Workspace {
  const ws = sesion(i)
  const base = ws.tabs[0]!
  const agents = Array.from({ length: 1100 }, (_, k) => ({ ...agente(`${ws.id}:h${k}`, 3), status: 'working' as const, title: `Trabajador ${k + 1}` }))
  return { ...ws, status: 'working', tabs: [{ ...base, agents }] }
}

export const tableroPeor = (): Board => ({
  updated_at: new Date().toISOString(),
  focused_tab_id: null,
  self_pane_id: null,
  workspaces: Array.from({ length: 40 }, (_, i) => (i === 39 ? sesionHormiguero(i) : i === 38 ? sesionConHijas(i) : sesion(i))),
  terminales: 'ok',
  conflictos: [],
  caidos: [],
})

export const esDatosPeor = (search: string, dev: boolean): boolean => dev && new URLSearchParams(search).get('datos') === 'peor'
