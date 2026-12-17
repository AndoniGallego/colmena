import { describe, expect, it } from 'vitest'
import type { Agent, Board, PedidoPermiso, PedidoPestana } from '../api/types'
import { construirCatalogo, inicial, buscar, type Entrada } from './buscador'
import { comandosDe, pendientesDe } from './comandos'

const agent = (over: Partial<Agent> = {}): Agent => ({
  pane_id: 'p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'Tienda', doing: '', pending: '¿Qué rama?',
  asks_user: false, last_activity: null, ...over,
})
const board = (...agents: Agent[]): Board => ({
  updated_at: '', focused_tab_id: null, self_pane_id: null, terminales: 'ok', conflictos: [], caidos: [],
  workspaces: [{ id: 'w1', number: 1, label: 'Ws', status: 'idle', tabs: [{ id: 't1', label: 'Tab', agents }] }],
})
const permiso = (over: Partial<PedidoPermiso> = {}): PedidoPermiso => ({
  id: 'x1', session_id: 's1', pane_id: 'p1', herramienta: 'Bash', entrada: {}, estado: 'abierto', regla: null, ...over,
})
const pedido = (over: Partial<PedidoPestana> = {}): PedidoPestana => ({ id: 'r1', origen: { pane_id: 'p1', nombre: 'x', session_id: 's1' }, ts: 0, vence: 0, carpeta: '/a/b', mensaje: 'hacé algo', nombre: 'Etiqueta', ...over })

describe('pendientesDe', () => {
  it('sin nada pendiente no hay entradas', () => {
    expect(pendientesDe({ board: board(agent()), permisos: [], pedidos: [] })).toEqual([])
  })
  it('una sesión que pregunta lleva a su chat', () => {
    const [e] = pendientesDe({ board: board(agent({ asks_user: true, preguntas: 2 })), permisos: [], pedidos: [] })
    expect(e).toMatchObject({ grupo: 'pendiente', icono: 'ask', destino: { t: 'sesion', id: 's1' } })
    expect(e.titulo).toContain('Tienda')
    expect(e.sub).toContain('2 preguntas')
  })
  it('una sesión que Terminó y no miraste lleva a su chat; quieta no', () => {
    const [e] = pendientesDe({ board: board(agent({ termino: true, estado: { hizo: 'Arreglé el parser' } })), permisos: [], pedidos: [] })
    expect(e).toMatchObject({ grupo: 'pendiente', icono: 'check', tono: 'done', destino: { t: 'sesion', id: 's1' } })
    expect(e!.sub).toContain('Terminó')
    expect(pendientesDe({ board: board(agent({ status: 'done' })), permisos: [], pedidos: [] })).toEqual([])
  })
  it('sin session_id lleva al pane', () => {
    const [e] = pendientesDe({ board: board(agent({ asks_user: true, session_id: null })), permisos: [], pedidos: [] })
    expect(e.destino).toEqual({ t: 'pane', id: 'p1' })
  })
  it('un permiso abierto lleva a la sesión, nunca lo aprueba', () => {
    const [e] = pendientesDe({ board: board(agent()), permisos: [permiso()], pedidos: [] })
    expect(e.titulo).toContain('Bash')
    expect(e.destino).toEqual({ t: 'sesion', id: 's1' })
  })
  it('un pedido de pestaña lleva a la tarjeta del pedido', () => {
    const [e] = pendientesDe({ board: null, permisos: [], pedidos: [pedido()] })
    expect(e.destino).toEqual({ t: 'pedido', id: 'r1' })
    expect(e.titulo).toContain('Etiqueta')
  })
  it('una sesión bloqueada por un permiso se etiqueta Permiso, no Pregunta', () => {
    const [e] = pendientesDe({ board: board(agent({ asks_user: true, status: 'blocked' })), permisos: [], pedidos: [] })
    expect(e).toMatchObject({ icono: 'warn', destino: { t: 'sesion', id: 's1' } })
    expect(e.titulo).toBe('Revisar permiso: Tienda')
    expect(e.sub).toBe('Permiso · Ws')
  })
  it('una bloqueada aparece aunque el tablero no la marque como que pregunta', () => {
    const [e] = pendientesDe({ board: board(agent({ status: 'blocked' })), permisos: [], pedidos: [] })
    expect(e?.titulo).toBe('Revisar permiso: Tienda')
  })
  it('si el permiso ya viene como pedido, la sesión bloqueada no se repite', () => {
    const todos = pendientesDe({ board: board(agent({ asks_user: true, status: 'blocked' })), permisos: [permiso()], pedidos: [] })
    expect(todos).toHaveLength(1)
    expect(todos[0].id).toBe('pen:perm:x1')
  })
  it('un pedido sin nombre se titula con la carpeta, no con la ruta cruda', () => {
    const [e] = pendientesDe({ board: null, permisos: [], pedidos: [pedido({ nombre: undefined, carpeta: '/home/u/proyectos/tienda-demo/' })] })
    expect(e.titulo).toBe('Revisar pedido: tienda-demo')
  })
  it('ningún destino de pendiente manda algo: solo navegar', () => {
    const todos = pendientesDe({ board: board(agent({ asks_user: true })), permisos: [permiso()], pedidos: [pedido()] })
    expect(todos.map((e) => e.destino.t).sort()).toEqual(['pedido', 'sesion', 'sesion'])
  })
})

describe('comandosDe', () => {
  it('Despertar solo aparece con una sesión abierta', () => {
    expect(comandosDe({ sesionAbierta: null }).map((c) => c.id)).not.toContain('cmd:despertar')
    const c = comandosDe({ sesionAbierta: { id: 's1', titulo: 'Tienda', paneId: 'p1' } }).find((x) => x.id === 'cmd:despertar')
    expect(c).toMatchObject({ id: 'cmd:despertar', grupo: 'accion', destino: { t: 'accion', a: 'despertar' } })
    expect(c?.sub).toContain('Tienda')
  })
  it('Nueva pestaña aparece siempre y solo abre la hoja', () => {
    const sin = comandosDe({ sesionAbierta: null }).find((c) => c.id === 'cmd:nueva-pestana')
    expect(sin).toMatchObject({ grupo: 'accion', titulo: 'Nueva pestaña', destino: { t: 'accion', a: 'nueva-pestana' } })
    const con = comandosDe({ sesionAbierta: { id: 's1', titulo: 'Tienda', paneId: 'p1' } })
    expect(con.map((c) => c.id)).toContain('cmd:nueva-pestana')
  })
  it('Cerrar esta sesión solo con sesión abierta, con su título, y solo abre la hoja', () => {
    expect(comandosDe({ sesionAbierta: null }).map((c) => c.id)).not.toContain('cmd:cerrar-sesion')
    const c = comandosDe({ sesionAbierta: { id: 's1', titulo: 'Tienda', paneId: 'p1' } }).find((x) => x.id === 'cmd:cerrar-sesion')
    expect(c).toMatchObject({ grupo: 'accion', titulo: 'Cerrar esta sesión', destino: { t: 'accion', a: 'cerrar-sesion' } })
    expect(c?.sub).toContain('Tienda')
  })
  it('Cerrar esta sesión no aparece si la sesión no es cerrable (espacio fijado)', () => {
    const ids = comandosDe({ sesionAbierta: { id: 's1', titulo: 'T', paneId: 'p1', cerrable: false } }).map((c) => c.id)
    expect(ids).not.toContain('cmd:cerrar-sesion')
  })
})

describe('catálogo con pendientes', () => {
  const fuentes = { board: board(agent({ asks_user: true })), items: [], avisos: [], tema: 'dark' as const, permisos: [permiso()], pedidos: [], sesionAbierta: null }
  it('los pendientes van en el catálogo', () => {
    const cat: Entrada[] = construirCatalogo(fuentes)
    expect(cat.filter((e) => e.grupo === 'pendiente')).toHaveLength(2)
  })
  it('sin consulta los pendientes van arriba de todo, incluso de los recientes', () => {
    const cat = construirCatalogo(fuentes)
    const s = inicial(cat, ['sec:board'])
    expect(s[0].grupo).toBe('pendiente')
    expect(s[1].grupo).toBe('reciente')
  })
  it('con consulta se buscan como cualquier entrada', () => {
    const cat = construirCatalogo(fuentes)
    expect(buscar('bash', cat).some((g) => g.grupo === 'pendiente')).toBe(true)
  })
})
