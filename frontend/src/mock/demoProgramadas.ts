import type { Corrida, Programa } from '../api/programadasApi'
import type { TrabajadorCursor } from '../api/cursorApi'
import type { CuerpoPrograma } from '../lib/tareas'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

const RAIZ = '/home/usuario/proyectos'
const PROYECTOS = ['tienda-demo', 'api-pagos-demo', 'blog-estatico', 'app-recetas']
const HEX = (n: number) => n.toString(16).padStart(32, '0')
const seg = () => Math.floor(Date.now() / 1000)
const proximaDe = (horas: number) => seg() + Math.round(horas * 3600)

const programasIniciales = (): Programa[] => [
  { id: HEX(0xa1), nombre: tx('Revisar MRs abiertos', 'Review open MRs'), repo: `${RAIZ}/tienda-demo`, pedido: tx('Mirá los MRs abiertos y dejá un resumen de cada uno.', 'Look at the open MRs and leave a summary of each one.'), agente: 'claude', modelo: '', cuando: { tipo: 'diaria', hora: '09:00' }, pausada: false, proxima: proximaDe(14) },
  { id: HEX(0xa2), nombre: tx('Actualizar dependencias', 'Update dependencies'), repo: `${RAIZ}/api-pagos-demo`, pedido: tx('Listá las dependencias desactualizadas y proponé un cambio chico.', 'List outdated dependencies and propose a small change.'), agente: 'cursor', modelo: '', cuando: { tipo: 'semanal', hora: '07:30', dia: 0 }, pausada: false, proxima: proximaDe(60) },
  { id: HEX(0xa3), nombre: tx('Limpiar ramas viejas', 'Clean up old branches'), repo: `${RAIZ}/blog-estatico`, pedido: tx('Buscá ramas ya mergeadas y armá la lista para borrar.', 'Find branches that are already merged and build the list to delete.'), agente: 'claude', modelo: '', cuando: { tipo: 'dias', hora: '18:00', dias: [4] }, pausada: true, proxima: null },
]

const corridasIniciales = (): Corrida[] => {
  const base = seg()
  const mk = (n: number, programa: Programa, hace: number, estado: string, motivo: string): Corrida => ({
    id: HEX(0xc0 + n), programa_id: programa.id, nombre: programa.nombre, previsto: base - hace, inicio: base - hace, estado, motivo, agente: programa.agente, manual: false, pane_id: '',
  })
  const [a, b, c] = programasIniciales()
  return [
    mk(1, a, 3600 * 5, 'ok', ''),
    mk(2, b, 3600 * 30, 'fallo', tx('La Obrera no pudo abrir el repositorio.', 'The worker could not open the repository.')),
    mk(3, a, 3600 * 29, 'ok', ''),
    mk(4, c, 3600 * 80, 'ok', ''),
  ]
}

const trabajadoresIniciales = (): TrabajadorCursor[] => {
  const base = seg()
  return [
    {
      id: HEX(0xd1), nombre: tx('Actualizar dependencias', 'Update dependencies'), estado: 'corriendo', ruta: `${RAIZ}/api-pagos-demo-copia`, rama: 'chore/dependencias', base: 'main',
      inicio: base - 420, fin: null, codigo: null, archivos: ['package.json'], resumen: '', pedido: tx('Listá las dependencias desactualizadas.', 'List the outdated dependencies.'),
      origen: { tipo: 'programada', nombre: tx('Actualizar dependencias', 'Update dependencies'), programa_id: HEX(0xa2) }, log_recortado: false, ia: 'cursor', tipo: 'obrera',
    },
    {
      id: HEX(0xd2), nombre: tx('Arreglar el formulario de contacto', 'Fix the contact form'), estado: 'ok', ruta: `${RAIZ}/blog-estatico-copia`, rama: 'fix/formulario', base: 'main',
      inicio: base - 5400, fin: base - 4200, codigo: 0, archivos: ['src/contacto.ts', 'src/contacto.test.ts'], resumen: tx('Validé el correo antes de enviar y agregué un test.', 'Validated the email before sending and added a test.'),
      pedido: tx('El formulario deja enviar correos vacíos.', 'The form lets empty emails through.'), origen: { tipo: 'manual' }, log_recortado: false, ia: 'cursor', tipo: 'obrera',
    },
  ]
}

const LOG = (t: TrabajadorCursor) =>
  t.estado === 'ok'
    ? tx('Leyendo el formulario…\nAgregué la validación.\nCorrí los tests: todos en verde.\nListo.', 'Reading the form...\nAdded the validation.\nRan the tests: all green.\nDone.')
    : tx('Leyendo package.json…\nBuscando versiones nuevas…\nPreparando el cambio.', 'Reading package.json...\nLooking for newer versions...\nPreparing the change.')

export function rutasProgramadas(): RutaDemo[] {
  let habilitado = true
  let programas = programasIniciales()
  let corridas = corridasIniciales()
  let trabajadores = trabajadoresIniciales()
  let contador = 0xb0
  const buscar = (id: string) => programas.find((p) => p.id === id)
  const aplicar = (p: Programa, b: Partial<CuerpoPrograma>): Programa => Object.assign(p, b, { proxima: p.pausada ? null : proximaDe(12) })

  return [
    {
      metodo: 'GET', patron: /^\/api\/programadas$/,
      responder: () => ({ habilitado, programas, cursor_disponible: true, obreras_disponibles: { cursor: true, claude: true } }),
    },
    { metodo: 'GET', patron: /^\/api\/programadas\/historial$/, responder: (_m, _c, url) => {
      const programa = url.searchParams.get('programa')
      return corridas.filter((c) => !programa || c.programa_id === programa)
    } },
    {
      metodo: 'POST', patron: /^\/api\/programadas$/,
      responder: (_m, cuerpo) => {
        const nuevo: Programa = { id: HEX(++contador), nombre: '', repo: '', pedido: '', agente: 'claude', modelo: '', cuando: { tipo: 'diaria', hora: '09:00' }, pausada: false, proxima: null }
        programas = [...programas, aplicar(nuevo, cuerpo as CuerpoPrograma)]
        return nuevo
      },
    },
    { metodo: 'PUT', patron: /^\/api\/programadas\/([a-f0-9]{32})$/, responder: (m, cuerpo) => {
      const p = buscar(m[1])
      return p ? aplicar(p, cuerpo as CuerpoPrograma) : new Response(JSON.stringify({ error: tx('No disponible en la demo', 'Not available in the demo') }), { status: 404 })
    } },
    { metodo: 'DELETE', patron: /^\/api\/programadas\/([a-f0-9]{32})$/, responder: (m) => {
      programas = programas.filter((p) => p.id !== m[1])
      corridas = corridas.filter((c) => c.programa_id !== m[1])
      return { ok: true }
    } },
    { metodo: 'POST', patron: /^\/api\/programadas\/([a-f0-9]{32})\/pausa$/, responder: (m, cuerpo) => {
      const p = buscar(m[1])
      if (p) { p.pausada = (cuerpo as { pausada?: boolean }).pausada === true; p.proxima = p.pausada ? null : proximaDe(12) }
      return p ?? { ok: true }
    } },
    { metodo: 'POST', patron: /^\/api\/programadas\/([a-f0-9]{32})\/correr$/, responder: (m) => {
      const p = buscar(m[1])
      if (p) corridas = [{ id: HEX(++contador), programa_id: p.id, nombre: p.nombre, previsto: seg(), inicio: seg(), estado: 'ok', motivo: '', agente: p.agente, manual: true, pane_id: '' }, ...corridas]
      return { ok: true }
    } },
    { metodo: 'POST', patron: /^\/api\/programadas\/habilitar$/, responder: (_m, cuerpo) => {
      habilitado = (cuerpo as { habilitado?: boolean }).habilitado === true
      return { habilitado }
    } },
    { metodo: 'GET', patron: /^\/api\/terminales\/carpetas$/, responder: () => ({
      carpetas: PROYECTOS.map((nombre) => ({ ruta: `${RAIZ}/${nombre}`, nombre, repo: true })),
      grupos: [],
    }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/estado$/, responder: () => ({
      disponible: true, corriendo: trabajadores.filter((t) => t.estado === 'corriendo').length, max_simultaneos: 3, disponibles: { cursor: true, claude: true },
    }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/trabajadores$/, responder: () => ({ trabajadores }) },
    { metodo: 'GET', patron: /^\/api\/cursor\/trabajadores\/([a-f0-9]{32})\/log$/, responder: (m) => {
      const t = trabajadores.find((x) => x.id === m[1])
      return { texto: t ? LOG(t) : '' }
    } },
    { metodo: 'POST', patron: /^\/api\/cursor\/trabajadores\/([a-f0-9]{32})\/cancelar$/, responder: (m) => {
      trabajadores = trabajadores.map((t) => (t.id === m[1] && t.estado === 'corriendo' ? { ...t, estado: 'cancelado', fin: seg(), codigo: null } : t))
      return { ok: true }
    } },
  ]
}
