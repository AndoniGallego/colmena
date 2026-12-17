import type { Despertador, DisparoDespertador } from '../api/despertadoresApi'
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

interface Candidata { pane_id: string; session_id: string; nombre: string; workspace: string; puede: boolean; motivo: string }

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
    {
      metodo: 'GET', patron: /^\/api\/problemas$/,
      responder: () => {
        const items = [
          { id: HEX(901), sesion_id: 'mock-wP-p1', nombre: tx('Reintentos del cliente de pasarela', 'Payment gateway client retries'), tipo: 'credencial', detalle: tx('Falta la clave del entorno de pruebas de la pasarela.', 'The gateway test environment key is missing.'), ts: seg() - 5400, ultimo: seg() - 600, repeticiones: 3, visto: false },
          { id: HEX(902), sesion_id: 'mock-wC-p1', nombre: tx('Portada de la tienda', 'Store front page'), tipo: 'falta_archivo', detalle: tx('No encuentra .env.example para armar el entorno local.', 'Cannot find .env.example to set up the local environment.'), ts: seg() - 86_400, ultimo: seg() - 7200, repeticiones: 1, visto: true },
        ]
        return { items, sin_ver: items.filter((p) => !p.visto).length }
      },
    },
    { metodo: 'POST', patron: /^\/api\/problemas\/vistos$/, responder: () => ({ ok: true }) },
    { metodo: 'POST', patron: /^\/api\/problemas\/limpiar$/, responder: () => ({ ok: true }) },
    { metodo: 'POST', patron: /^\/api\/problemas\/[a-f0-9]{32}\/visto$/, responder: () => ({ ok: true }) },
    { metodo: 'DELETE', patron: /^\/api\/problemas\/[a-f0-9]{32}$/, responder: () => ({ ok: true }) },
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
