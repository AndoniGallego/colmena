import type { ArchivoHunks, ArchivoIndice, EntradaPapelera, EstadoIndice, ItemIndice } from '../api/indiceApi'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

const HEX = (n: number, largo: number) => n.toString(16).padStart(largo, '0')
const base = 'src/carrito/carrito.ts'
const otro = 'src/pagos/reintentos.ts'
const preparado = 'README.md'

const archivo = (path: string, estado: string, adds: number, dels: number): ArchivoIndice => ({ path, estado, adds, dels, binario: false, solo_lectura: false })

const hunksDe = (path: string): ArchivoHunks['hunks'] => [
  {
    id: 'h1', encabezado: '@@ -12,6 +12,9 @@', adds: 3, dels: 1,
    lineas: [' export function total(items: Item[]) {', '-  return items.reduce((a, i) => a + i.precio, 0)', '+  const bruto = items.reduce((a, i) => a + i.precio * i.cantidad, 0)', `+  // ${tx('Nunca devolvemos un total negativo', 'Never return a negative total')}`, '+  return Math.max(0, bruto)', ' }'],
  },
  {
    id: 'h2', encabezado: '@@ -40,3 +43,6 @@', adds: 4, dels: 0,
    lineas: [' export function vaciar() {', '   items.length = 0', '+  guardar()', '+}', '+', `+export const ${path.includes('pagos') ? 'reintentos' : 'cantidad'} = () => items.length`],
  },
]

export function rutasIndice(): RutaDemo[] {
  let staged = [archivo(preparado, 'M', 2, 1)]
  let unstaged = [archivo(base, 'M', 7, 1), archivo(otro, 'M', 4, 0)]
  let firma = 'f1'
  let head = HEX(0x3a9c1e2, 7)
  let papelera: EntradaPapelera[] = []
  let propuesta = ''
  let contador = 0
  let commits = 0
  const sha = () => HEX(0x4b7d2a0 + ++commits * 0x1f3, 7)
  const nueva = () => { firma = `f${++contador + 1}` }

  const estado = (): EstadoIndice => ({
    repo: true, aviso: '', rama: 'feature/carrito-total', head, protegida: false, bloqueo: '', en_curso: '', firma, staged, unstaged, nuevos: [], tiene_precommit: false,
  })
  const mover = (items: ItemIndice[], de: ArchivoIndice[]) => {
    const rutas = new Set(items.map((i) => i.path))
    return { movidos: de.filter((a) => rutas.has(a.path)), quedan: de.filter((a) => !rutas.has(a.path)) }
  }
  const items = (cuerpo: unknown) => ((cuerpo as { items?: ItemIndice[] }).items ?? [])
  const ruta = (resto: string) => new RegExp(`^/api/sesiones/[^/]+/cambios${resto}$`)

  return [
    { metodo: 'GET', patron: ruta('/indice'), responder: estado },
    {
      metodo: 'GET', patron: ruta('/indice/archivo'),
      responder: (_m, _c, url): ArchivoHunks => {
        const path = url.searchParams.get('path') ?? base
        const lado = url.searchParams.get('lado') === 'staged' ? 'staged' : 'unstaged'
        return { path, lado, por_hunk: true, nuevo: false, binario: false, solo_lectura: false, truncado: false, hunks: hunksDe(path) }
      },
    },
    { metodo: 'POST', patron: ruta('/stage'), responder: (_m, cuerpo) => {
      const { movidos, quedan } = mover(items(cuerpo), unstaged)
      staged = [...staged, ...movidos]
      unstaged = quedan
      nueva()
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/unstage'), responder: (_m, cuerpo) => {
      const { movidos, quedan } = mover(items(cuerpo), staged)
      unstaged = [...unstaged, ...movidos]
      staged = quedan
      nueva()
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/commit'), responder: (_m, cuerpo) => {
      if (staged.length === 0) {
        return new Response(JSON.stringify({ detail: tx('No hay nada preparado para commitear.', 'Nothing is staged to commit.') }), { status: 409, headers: { 'content-type': 'application/json' } })
      }
      const mensaje = String((cuerpo as { mensaje?: string }).mensaje ?? '')
      staged = []
      head = sha()
      nueva()
      return { sha: head, titulo: mensaje.split('\n')[0], rama: 'feature/carrito-total' }
    } },
    { metodo: 'POST', patron: ruta('/descartar'), responder: (_m, cuerpo) => {
      const { movidos, quedan } = mover(items(cuerpo), unstaged)
      const id = `${1796000000 + ++contador}-${HEX(contador, 12)}`
      papelera = [...papelera, { id, ts: Math.floor(Date.now() / 1000), rama: 'feature/carrito-total', sid: 'demo', rutas: movidos.map((a) => a.path), items: movidos.map((a) => ({ path: a.path, hunks: null, nuevo: false })), bytes: 640 }]
      unstaged = quedan
      nueva()
      return { ok: true, papelera_id: id }
    } },
    { metodo: 'GET', patron: ruta('/papelera'), responder: () => ({ entradas: papelera }) },
    { metodo: 'POST', patron: ruta('/papelera/([^/]+)/restaurar'), responder: (m) => {
      const e = papelera.find((x) => x.id === m[1])
      papelera = papelera.filter((x) => x.id !== m[1])
      if (e) unstaged = [...unstaged, ...e.rutas.map((p) => archivo(p, 'M', 3, 1))]
      nueva()
      return { ok: true }
    } },
    { metodo: 'GET', patron: ruta('/mensaje'), responder: () => ({ borrador: '', propuesta }) },
    { metodo: 'POST', patron: ruta('/mensaje/pedir'), responder: () => {
      propuesta = tx('feat: el total del carrito nunca queda negativo', 'feat: the cart total never goes negative')
      return { ok: true }
    } },
    { metodo: 'POST', patron: ruta('/comentarios'), responder: (_m, cuerpo) => ({ ok: true, enviados: ((cuerpo as { comentarios?: unknown[] }).comentarios ?? []).length }) },
  ]
}
