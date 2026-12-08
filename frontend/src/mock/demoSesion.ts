import type { Despertador, DisparoDespertador } from '../api/despertadoresApi'
import type { Candidata, Pendiente } from '../api/mudanzaApi'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

const HEX = (n: number) => n.toString(16).padStart(32, '0')
const seg = () => Math.floor(Date.now() / 1000)

const ARCHIVOS = [
  'README.md', 'package.json', 'src/main.ts', 'src/carrito/carrito.ts', 'src/carrito/carrito.test.ts', 'src/catalogo/lista.vue',
  'src/catalogo/filtros.ts', 'src/pagos/reintentos.ts', 'src/pagos/pasarela.ts', 'src/estilos/tema.css', 'src/pedidos/estados.ts',
  'tests/carrito.spec.ts', 'tests/pagos.spec.ts', 'docs/arquitectura.md', 'scripts/publicar.sh',
].map((a) => `tienda-demo/${a}`)

const COMANDOS = () => [
  { nombre: 'revisar', descripcion: tx('Revisa los cambios de la rama', 'Reviews the changes on the branch'), origen: 'usuario' },
  { nombre: 'resumir', descripcion: tx('Resume la sesión en pocas líneas', 'Summarizes the session in a few lines'), origen: 'usuario' },
  { nombre: 'probar', descripcion: tx('Corre los tests del proyecto', 'Runs the project tests'), origen: 'proyecto' },
  { nombre: 'publicar', descripcion: tx('Prepara la versión para publicar', 'Prepares the release'), origen: 'proyecto' },
  { nombre: 'brainstorming', descripcion: tx('Ordena una idea antes de construirla', 'Shapes an idea before building it'), origen: 'plugin' },
  { nombre: 'depurar', descripcion: tx('Busca la causa de un error paso a paso', 'Hunts down the cause of a bug step by step'), origen: 'plugin' },
]

const CORRIDOS = ['git status', 'npm test', 'ls src']

const DESTINO = { pane_id: 'wP:p1' }

const despertadoresIniciales = (): Despertador[] => [
  {
    id: HEX(0xe1), texto: tx('Mirá si el pipeline terminó y avisame.', 'Check whether the pipeline finished and let me know.'), estado: 'pendiente',
    disparo: { tipo: 'en', minutos: 25 }, cuando_texto: '', vence: seg() + 25 * 60,
    destino: { ...DESTINO, nombre: tx('Reintentos del cliente de pasarela', 'Payment gateway client retries') }, origen: 'ando', creado: seg() - 300,
  },
]

const candidatas = (): Candidata[] => [
  { pane_id: 'wC:p1', session_id: 'sesion-carrito', nombre: tx('Portada de la tienda', 'Store front page'), workspace: tx('Tienda', 'Store'), puede: true, motivo: '' },
  { pane_id: 'wP:p1', session_id: 'sesion-pagos', nombre: tx('Reintentos de pagos', 'Payment retries'), workspace: tx('API de pagos', 'Payments API'), puede: true, motivo: '' },
  { pane_id: 'wS:p1', session_id: 'sesion-blog', nombre: tx('Páginas del blog', 'Blog pages'), workspace: tx('Blog estático', 'Static blog'), puede: false, motivo: tx('Está trabajando ahora mismo.', 'It is working right now.') },
]

const textoCuando = (d: DisparoDespertador, vence: number | null): string => {
  if (d.tipo === 'hora') return d.hora
  if (d.tipo === 'en' && vence) return new Date(vence * 1000).toTimeString().slice(0, 5)
  if (d.tipo === 'sesion_termina') return tx('al terminar la sesión', 'when the session ends')
  return tx('al terminar el pipeline', 'when the pipeline ends')
}

const crudo = (d: Despertador) => ({
  id: d.id, texto: d.texto, estado: d.estado, disparo: d.disparo, cuando_texto: d.cuando_texto, vence: d.vence,
  destino: d.destino, origen: d.origen === 'ando' ? { tipo: 'ando' } : { tipo: 'sesion', nombre: d.origen }, creado: d.creado,
})

export function rutasSesion(): RutaDemo[] {
  let despertadores = despertadoresIniciales()
  let contador = 0xe1
  const pendientes: Pendiente[] = []
  const mudanza = { ok: true, mudanza: { id: 'm1', estado: 'ok' } }

  return [
    { metodo: 'GET', patron: /^\/api\/despertadores$/, responder: () => ({ items: despertadores.map(crudo) }) },
    {
      metodo: 'POST', patron: /^\/api\/despertadores$/,
      responder: (_m, cuerpo) => {
        const c = cuerpo as { pane_id?: string; texto?: string; disparo?: DisparoDespertador }
        const disparo = c.disparo ?? { tipo: 'en' as const, minutos: 15 }
        const vence = disparo.tipo === 'en' ? seg() + disparo.minutos * 60 : null
        const pane = c.pane_id ?? DESTINO.pane_id
        const nombre = candidatas().find((x) => x.pane_id === pane)?.nombre ?? pane
        const nuevo: Despertador = {
          id: HEX(++contador), texto: c.texto ?? '', estado: 'pendiente', disparo, cuando_texto: textoCuando(disparo, vence), vence,
          destino: { pane_id: pane, nombre },
          origen: 'ando', creado: seg(),
        }
        despertadores = [...despertadores, nuevo]
        return crudo(nuevo)
      },
    },
    {
      metodo: 'DELETE', patron: /^\/api\/despertadores\/([a-f0-9]{32})$/,
      responder: (m) => {
        const d = despertadores.find((x) => x.id === m[1])
        despertadores = despertadores.filter((x) => x.id !== m[1])
        return d ? crudo({ ...d, estado: 'cancelado' }) : { ok: true }
      },
    },
    { metodo: 'GET', patron: /^\/api\/mudanza$/, responder: () => ({ disponible: true, motivo: '', sesiones: candidatas(), pendientes }) },
    { metodo: 'POST', patron: /^\/api\/mudanza\/execute$/, responder: () => mudanza },
    { metodo: 'POST', patron: /^\/api\/mudanza\/todas$/, responder: (_m, cuerpo) => {
      const ids = ((cuerpo as { pane_ids?: string[] }).pane_ids ?? [])
      const puede = new Set(candidatas().filter((c) => c.puede).map((c) => c.pane_id))
      return {
        ok: true,
        mudadas: ids.filter((i) => puede.has(i)).map((pane_id) => ({ pane_id })),
        saltadas: ids.filter((i) => !puede.has(i)).map((pane_id) => ({ pane_id, motivo: tx('Está trabajando ahora mismo.', 'It is working right now.') })),
        fallidas: [],
      }
    } },
    { metodo: 'POST', patron: /^\/api\/mudanza\/retomar$/, responder: () => mudanza },
    {
      metodo: 'GET', patron: /^\/api\/sesiones\/archivos$/,
      responder: (_m, _c, url) => {
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        return { archivos: ARCHIVOS.filter((a) => a.toLowerCase().includes(q)), recortado: false }
      },
    },
    { metodo: 'GET', patron: /^\/api\/sesiones\/comandos$/, responder: () => ({ comandos: COMANDOS() }) },
    { metodo: 'GET', patron: /^\/api\/sesiones\/comandos-corridos$/, responder: () => ({ comandos: CORRIDOS }) },
    { metodo: 'POST', patron: /^\/api\/terminales\/sesion-comando$/, responder: () => ({ ok: true }) },
  ]
}
