import { ApiError } from '../api/types'
import { tx } from './tx'
import type { Mr, MrPersona, MrsApi, MrsListado, Necesidad } from '../api/mrsApi'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const PIN = '1234'
const GRUPO = 'ejemplo/tienda-demo'
const YO: MrPersona = { username: 'ana.ejemplo', nombre: 'Ana Ejemplo' }
const EQUIPO: MrPersona[] = [
  { username: 'bruno.prueba', nombre: 'Bruno Prueba' },
  { username: 'carla.demo', nombre: 'Carla Demo' },
  { username: 'dario.muestra', nombre: 'Darío Muestra' },
  { username: 'elena.ficticia', nombre: 'Elena Ficticia' },
]
const persona = (u: string) => EQUIPO.find((p) => p.username === u) ?? YO
const sha = (n: number) => n.toString(16).padStart(40, 'a')
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

function mk(o: Partial<Mr> & { pid: number; iid: number; repo: string }): Mr {
  const { pid, iid, repo, ...rest } = o
  return {
    ref: `${pid}:${iid}`,
    project_id: pid,
    iid,
    repo: `${GRUPO}/${repo}`,
    repo_corto: repo,
    titulo: '',
    rama: 'feature/x',
    target: 'main',
    rol: 'autor',
    autor: YO,
    draft: false,
    conflictos: false,
    estado_merge: 'mergeable',
    puede_mergear: true,
    sha: sha(pid * 1000 + iid),
    pipeline: { estado: 'ok', id: pid * 10_000 + iid, url: 'https://gitlab.com/ejemplo/tienda-demo/x/-/pipelines/1' },
    aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: false },
    reviewers: [],
    hilos_sin_resolver: 0,
    comentarios_nuevos: 0,
    url: `https://gitlab.com/${GRUPO}/${repo}/-/merge_requests/${iid}`,
    actualizado: hace(10),
    creado: hace(60 * 24 * 3),
    pausado: false,
    firma: '',
    sin_ver: 0,
    necesita: [],
    ...rest,
  }
}

function seed(): Mr[] {
  const [bruno, carla, dario, elena] = ['bruno.prueba', 'carla.demo', 'dario.muestra', 'elena.ficticia'].map(persona)
  return [
    mk({ pid: 101, iid: 412, repo: 'tienda-demo', titulo: tx('feat: checkout con cuotas sin interés', 'feat: interest-free installments checkout'), rama: 'feature/DEMO-88', target: 'develop', pipeline: { estado: 'fallo', id: 9_912, url: '' }, reviewers: [bruno], hilos_sin_resolver: 2, comentarios_nuevos: 1, actualizado: hace(4) }),
    mk({ pid: 120, iid: 409, repo: 'app-recetas', titulo: tx('fix: favoritos respeta el orden de la lista', 'fix: favorites keep the list order'), rama: 'feature/DEMO-81', target: 'develop', pipeline: { estado: 'corriendo', id: 9_901, url: '' }, reviewers: [carla], actualizado: hace(18) }),
    mk({ pid: 150, iid: 218, repo: 'api-pagos-demo', titulo: tx('feat: reintentos con espera creciente en la pasarela', 'feat: exponential backoff retries in the gateway'), rama: 'feature/DEMO-37', reviewers: [dario], aprobaciones: { dadas: 1, requeridas: 1, faltan: 0, por: [dario], yo: false, puedo: false }, actualizado: hace(55) }),
    mk({ pid: 150, iid: 212, repo: 'api-pagos-demo', titulo: tx('feat: exportar pagos a CSV', 'feat: export payments to CSV'), rama: 'feature/DEMO-102', pipeline: { estado: 'ok', id: 7_812, url: '' }, reviewers: [bruno], actualizado: hace(95) }),
    mk({ pid: 140, iid: 31, repo: 'blog-estatico', titulo: tx('Draft: feat: feed RSS con las últimas entradas', 'Draft: feat: RSS feed with the latest posts'), rama: 'feature/DEMO-98', draft: true, conflictos: true, pipeline: { estado: 'sin', id: 0, url: '' }, actualizado: hace(300), pausado: true }),
    mk({ pid: 120, iid: 207, repo: 'app-recetas', titulo: tx('feat: ordenar recetas por tiempo de preparación', 'feat: sort recipes by preparation time'), rama: 'feature/DEMO-61-ordenar-recetas-por-tiempo-de-preparacion', target: 'master', rol: 'revisor', autor: carla, reviewers: [YO, dario], puede_mergear: false, aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: true }, hilos_sin_resolver: 1, comentarios_nuevos: 2, actualizado: hace(12) }),
    mk({ pid: 150, iid: 205, repo: 'api-pagos-demo', titulo: tx('fix: el cliente de pasarela sigue el redirect a https', 'fix: the gateway client follows the https redirect'), rama: 'feature/DEMO-97', rol: 'revisor', autor: carla, reviewers: [YO], puede_mergear: false, aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: true }, hilos_sin_resolver: 1, actualizado: hace(25) }),
    mk({ pid: 140, iid: 36, repo: 'blog-estatico', titulo: tx('feat: paginación en el listado de entradas', 'feat: pagination in the post list'), rama: 'feature/DEMO-64', rol: 'revisor', autor: elena, reviewers: [YO, bruno], pipeline: { estado: 'ok', id: 7_788, url: '' }, aprobaciones: { dadas: 1, requeridas: 2, faltan: 1, por: [YO], yo: true, puedo: true }, actualizado: hace(130) }),
  ]
}

/** Lo mismo que calcula el vigía del servidor, con los datos del mock. */
function necesita(m: Mr, descartes: Set<string>, topes: Set<string>): Necesidad[] {
  const out: Necesidad[] = []
  const autor = m.rol === 'autor'
  if (autor && m.pipeline.estado === 'fallo') out.push({ clave: `pipeline:${m.pipeline.id}`, tipo: 'pipeline', texto: tx('Falló el pipeline', 'The pipeline failed') })
  if (autor && m.conflictos) out.push({ clave: `conflicto:${m.sha}`, tipo: 'conflicto', texto: tx(`Tiene conflictos con ${m.target}`, `It has conflicts with ${m.target}`) })
  if (autor && m.comentarios_nuevos > 0)
    out.push({ clave: `comentario:${m.firma}`, tipo: 'comentario', texto: m.comentarios_nuevos === 1 ? tx('1 comentario nuevo', '1 new comment') : tx(`${m.comentarios_nuevos} comentarios nuevos`, `${m.comentarios_nuevos} new comments`) })
  if (!autor && !m.draft && !m.aprobaciones.yo) out.push({ clave: `review:${m.sha}`, tipo: 'review', texto: tx(`${m.autor.nombre || m.autor.username} te pidió revisión`, `${m.autor.nombre || m.autor.username} asked you for a review`) })
  if (autor && topes.has(m.ref)) out.push({ clave: `tope:job:${m.ref}`, tipo: 'tope', texto: tx('Ya le mandé 3 veces lo mismo a la sesión', 'I already sent the session the same thing 3 times') })
  return out.filter((n) => !descartes.has(`${m.ref}|${n.clave}`))
}

export function createMockMrs(): MrsApi {
  let items = seed()
  const sesiones: Record<string, string> = { 'mock-wG-p1': '120:409', 'mock-wC-p1': '101:412', 'mock-wP-p1': '150:218' }
  let failsPin = 0
  let vigilar = true
  const descartes = new Set<string>()
  const vistosDemo = new Set<string>()
  const topes = new Set<string>(['150:218'])
  /** Repos con copia local: en el resto, «Abrir sesión» responde como el servidor sin clon. */
  const conCopia = new Set(['tienda-demo', 'api-pagos-demo', 'app-recetas'])
  const conFirma = (m: Mr): Mr => ({ ...m, firma: m.firma || `${m.sha}|${m.comentarios_nuevos}|` })
  const listado = (): MrsListado => ({ items: items.map((m) => structuredClone(conFirma(m))).map((m) => { const n = necesita(m, descartes, topes); return { ...m, necesita: n, sin_ver: n.filter((x) => !vistosDemo.has(`${m.ref}|${x.clave}`)).length } }), error: '', actualizado: Math.floor(Date.now() / 1000), refrescando: false, disponible: true, habilitado: true, sesiones: { ...sesiones }, vigilar, vigilados: [] })
  const find = (ref: string) => {
    const m = items.find((x) => x.ref === ref)
    if (!m) throw new ApiError(404, tx('Ese MR no está en tu lista', 'That MR is not in your list'))
    return m
  }
  const checkPin = (pin: string) => {
    if (failsPin >= 5) throw new ApiError(429, tx('Demasiados intentos', 'Too many attempts'), 60)
    if (pin !== PIN) {
      failsPin++
      throw new ApiError(403, tx('PIN incorrecto', 'Wrong PIN'))
    }
    failsPin = 0
  }
  return {
    async listar() {
      await sleep(350)
      return listado()
    },
    async refrescar() {
      await sleep(1100)
      return listado()
    },
    async aprobar(ref, si) {
      await sleep(500)
      const m = find(ref)
      m.aprobaciones.yo = si
      m.aprobaciones.por = si ? [...m.aprobaciones.por.filter((p) => p.username !== YO.username), YO] : m.aprobaciones.por.filter((p) => p.username !== YO.username)
      m.aprobaciones.dadas = m.aprobaciones.por.length
      m.aprobaciones.faltan = Math.max(0, m.aprobaciones.requeridas - m.aprobaciones.dadas)
    },
    async reintentar(ref) {
      await sleep(600)
      find(ref).pipeline.estado = 'corriendo'
    },
    async reviewers(ref, usernames) {
      await sleep(500)
      find(ref).reviewers = usernames.map(persona)
    },
    async draft(ref, draft) {
      await sleep(450)
      const m = find(ref)
      m.draft = draft
      const base = m.titulo.replace(/^draft:\s*/i, '')
      m.titulo = draft ? `Draft: ${base}` : base
    },
    async vigilar(activo) {
      await sleep(200)
      vigilar = activo
    },
    async pausar(ref, si) {
      await sleep(280)
      find(ref).pausado = si
    },
    async pedirActualizar(ref) {
      await sleep(400)
      find(ref)
      if (!Object.values(sesiones).includes(ref)) throw new ApiError(404, tx('Ese MR no tiene una sesión abierta', 'That MR has no open session'))
    },
    async descartar(ref, clave) {
      await sleep(300)
      const m = find(ref)
      if (!necesita(conFirma(m), descartes, topes).some((n) => n.clave === clave)) throw new ApiError(400, tx('Eso ya no está pendiente', 'That is no longer pending'))
      descartes.add(`${ref}|${clave}`)
    },
    async vistos(vistos) {
      await sleep(120)
      for (const [ref, claves] of Object.entries(vistos)) for (const c of claves) vistosDemo.add(`${ref}|${c}`)
    },
    async abrirSesion(ref) {
      await sleep(500)
      const m = find(ref)
      if (!conCopia.has(m.repo_corto)) throw new ApiError(409, tx('No hay copia local de este repo', 'There is no local copy of this repo'))
      return { pedido: `mock-${ref}` }
    },
    async mergear(ref, pin) {
      await sleep(700)
      checkPin(pin)
      const m = find(ref)
      if (m.conflictos) throw new ApiError(409, tx('GitLab no te deja: tiene conflictos', 'GitLab will not let you: it has conflicts'))
      items = items.filter((x) => x.ref !== ref)
    },
    async cerrar(ref, pin) {
      await sleep(600)
      checkPin(pin)
      find(ref)
      items = items.filter((x) => x.ref !== ref)
    },
    async opciones(sessionId) {
      await sleep(400)
      const repos = ['tienda-demo', 'api-pagos-demo', 'blog-estatico', 'app-recetas'].map((r) => ({
        path: `/home/usuario/proyectos/${r}`,
        proyecto: `${GRUPO}/${r}`,
        nombre: r,
        rama: r === 'tienda-demo' ? 'feature/DEMO-90' : 'main',
        ramas: r === 'tienda-demo' ? ['feature/DEMO-90', 'feature/DEMO-88', 'local/experimento', 'develop', 'main'] : ['main'],
      }))
      return { repos, sugerido: sessionId ? { repo: '/home/usuario/proyectos/tienda-demo', rama: 'feature/DEMO-90' } : { repo: '', rama: '' }, equipo: EQUIPO }
    },
    async rama(_repo, rama) {
      await sleep(380)
      if (rama.startsWith('local/')) return { pusheada: false, target: 'develop', existente: null }
      if (rama === 'feature/DEMO-88') return { pusheada: true, target: 'develop', existente: { ref: '101:412', iid: 412, url: '' } }
      return { pusheada: true, target: 'develop', existente: null }
    },
    async redactar(_repo, rama) {
      await sleep(2200)
      return {
        titulo: tx(`feat: ${rama.split('/').pop()?.toLowerCase()} con validación de ingredientes`, `feat: ${rama.split('/').pop()?.toLowerCase()} with ingredient validation`),
        descripcion: tx('Valida que la receta tenga al menos un ingrediente antes de guardarla.\n\n## Cambios\n- Nuevo validador `RecetaValidator`.\n- Tests unitarios del caso borde sin ingredientes.\n\n## Cómo probar\n1. Guardar una receta sin ingredientes.', 'Checks that the recipe has at least one ingredient before saving it.\n\n## Changes\n- New `RecetaValidator`.\n- Unit tests for the edge case with no ingredients.\n\n## How to test\n1. Save a recipe without ingredients.'),
        nota: '',
      }
    },
    async crear(body) {
      await sleep(900)
      const iid = 413 + items.length
      items = [mk({ pid: 101, iid, repo: body.repo.split('/').pop() || 'tienda-demo', titulo: body.titulo, rama: body.rama, target: body.target, reviewers: body.reviewers.map(persona), pipeline: { estado: 'corriendo', id: 9_999, url: '' }, actualizado: hace(0) }), ...items]
      return { ref: `101:${iid}`, url: '' }
    },
  }
}
