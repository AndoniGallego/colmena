// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { arreglarKit, getKit, getRegla } from '../api/kitApi'
import { getCursorEstado, getLog, getTrabajadores, postCancelar } from '../api/cursorApi'
import { listarEntornos, probarEntorno } from '../api/entornosApi'
import { getUsoLimites } from '../api/usoPlanApi'
import { httpDespertadoresApi } from '../api/despertadoresApi'
import { buscarArchivos, comandosCorridos, correrComandoLibre, listarComandos } from '../api/composerApi'
import { commitear, descartar, getIndice, getIndiceArchivo, getMensaje, getPapelera, pedirMensaje, preparar, restaurar, sacar } from '../api/indiceApi'
import { postComentariosDiff } from '../api/comentariosApi'
import { getIas, putIas } from '../api/iasApi'
import { httpEngramOrdenApi } from '../api/engramOrdenApi'
import { i18n } from '../i18n'
import { restosDeCastellano, restosDeIngles, textosDe } from './controlIdioma'
import { crearFetchDemo } from './rutasDemo'

beforeEach(() => {
  vi.stubGlobal('fetch', crearFetchDemo())
})
afterEach(() => {
  vi.unstubAllGlobals()
  i18n.global.locale.value = 'es'
})

describe('kit', () => {
  it('devuelve el kit con reglas, skills y hooks', async () => {
    const k = await getKit()
    expect(k.estado.al_dia).toBe(true)
    expect(k.reglas).toHaveLength(5)
    expect(k.skills).toHaveLength(6)
    expect(k.hooks).toHaveLength(3)
    expect((await getRegla(k.reglas[0].id)).length).toBeGreaterThan(0)
    expect((await arreglarKit()).ok).toBe(true)
  })
})

describe('cursor', () => {
  it('estado, trabajadores, log y cancelar', async () => {
    expect((await getCursorEstado()).disponible).toBe(true)
    const t = await getTrabajadores()
    expect(t.length).toBeGreaterThanOrEqual(2)
    expect(t.map((x) => x.estado)).toEqual(expect.arrayContaining(['corriendo', 'ok']))
    expect((await getLog(t[0].id)).length).toBeGreaterThan(0)
    const corriendo = t.find((x) => x.estado === 'corriendo')!
    await postCancelar(corriendo.id)
    expect((await getTrabajadores()).find((x) => x.id === corriendo.id)!.estado).toBe('cancelado')
  })
})

describe('entornos y uso del plan', () => {
  it('lista 2 entornos, uno con un servicio caído, y prueba una ruta', async () => {
    const l = await listarEntornos()
    expect(l.entornos.length).toBeGreaterThanOrEqual(2)
    expect(l.entornos.some((e) => e.servicios.some((s) => s.estado === 'caido'))).toBe(true)
    const e = l.entornos[0]
    const r = await probarEntorno({ nombre: e.nombre, puerto: e.puertos[0].puerto, metodo: 'GET', ruta: '/', encabezados: [], cuerpo: null, confirmado: false })
    expect(r.codigo).toBe(200)
  })

  it('el uso del plan trae las dos ventanas', async () => {
    const u = await getUsoLimites()
    expect(u).not.toBeNull()
    expect(u!.fiveHour!.pct).toBeGreaterThan(30)
    expect(u!.sevenDay!.pct).toBeGreaterThan(55)
    expect(u!.edadS).not.toBeNull()
  })
})

describe('ruta sin mock', () => {
  it('sigue dando el 404 de respaldo', async () => {
    const r = await crearFetchDemo()('/api/no-existe')
    expect(r.status).toBe(404)
    expect(await r.json()).toEqual({ error: 'No disponible en la demo' })
  })
})

const SID = 'sesion-demo'

describe('despertadores', () => {
  it('crear aparece en la lista y cancelar lo saca', async () => {
    const antes = await httpDespertadoresApi.listar()
    expect(antes.length).toBeGreaterThanOrEqual(1)
    const nuevo = await httpDespertadoresApi.crear(antes[0].destino.pane_id, 'Revisar el pipeline', { tipo: 'en', minutos: 20 })
    expect(nuevo).not.toBeNull()
    expect((await httpDespertadoresApi.listar()).map((d) => d.id)).toContain(nuevo!.id)
    await httpDespertadoresApi.cancelar(nuevo!.id)
    expect((await httpDespertadoresApi.listar()).map((d) => d.id)).not.toContain(nuevo!.id)
  })

  it('crear para otra sesión muestra el nombre de esa sesión, no el pane crudo', async () => {
    const nuevo = await httpDespertadoresApi.crear('wC:p1', 'Avisame cuando termine', { tipo: 'en', minutos: 10 })
    expect(nuevo!.destino.nombre).toBe('Portada de la tienda')
  })

  it('cancelado el original, crear para la sesión por defecto sigue dando su nombre', async () => {
    const [original] = await httpDespertadoresApi.listar()
    await httpDespertadoresApi.cancelar(original.id)
    const nuevo = await httpDespertadoresApi.crear('wP:p1', 'Otro aviso', { tipo: 'en', minutos: 5 })
    expect(nuevo!.destino.nombre).toBe('Reintentos de pagos')
  })
})

describe('404 de respaldo', () => {
  it('sale en inglés con la interfaz en inglés', async () => {
    i18n.global.locale.value = 'en'
    const r = await crearFetchDemo()('/api/no-existe')
    expect(await r.json()).toEqual({ error: 'Not available in the demo' })
  })
})

describe('caja del chat', () => {
  it('archivos filtrados por q, comandos, corridos y comando libre', async () => {
    const todos = await buscarArchivos('w1:p1', '')
    expect(todos.archivos.length).toBeGreaterThanOrEqual(12)
    const filtrados = await buscarArchivos('w1:p1', 'carrito')
    expect(filtrados.archivos.length).toBeGreaterThan(0)
    expect(filtrados.archivos.every((a) => a.toLowerCase().includes('carrito'))).toBe(true)
    const cmds = await listarComandos('w1:p1')
    expect(cmds).toHaveLength(6)
    expect(new Set(cmds.map((c) => c.origen))).toEqual(new Set(['usuario', 'proyecto', 'plugin']))
    expect(await comandosCorridos('w1:p1')).toHaveLength(3)
    await expect(correrComandoLibre({ id: 'x', pane_id: 'w1:p1', comando: 'ls' }, 'token')).resolves.toBeUndefined()
  })
})

describe('cambios por partes', () => {
  it('índice con archivos y hunks; preparar y sacar los mueven', async () => {
    const i = await getIndice(SID)
    expect(i.repo).toBe(true)
    expect(i.unstaged.length + i.nuevos.length).toBe(2)
    expect(i.staged).toHaveLength(1)
    expect((await getIndiceArchivo(SID, i.unstaged[0].path, 'unstaged')).hunks).toHaveLength(2)
    await preparar(SID, i.firma, [{ path: i.unstaged[0].path }])
    const j = await getIndice(SID)
    expect(j.staged.map((a) => a.path)).toContain(i.unstaged[0].path)
    await sacar(SID, j.firma, [{ path: i.unstaged[0].path }])
    expect((await getIndice(SID)).staged.map((a) => a.path)).not.toContain(i.unstaged[0].path)
  })

  it('commitear vacía lo preparado y un segundo commit no rompe con 404', async () => {
    const i = await getIndice(SID)
    await preparar(SID, i.firma, [{ path: i.unstaged[0].path }])
    const r = await commitear(SID, (await getIndice(SID)).firma, 'feat: algo')
    expect(r.sha).toMatch(/^[0-9a-f]{7}$/)
    expect((await getIndice(SID)).staged).toEqual([])
    const err = await commitear(SID, '', 'feat: otra vez').catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.status).not.toBe(404)
    expect(err.message.length).toBeGreaterThan(0)
  })

  it('descartar manda a la papelera y restaurar la saca', async () => {
    const i = await getIndice(SID)
    const id = await descartar(SID, i.firma, [{ path: i.unstaged[0].path }])
    expect(id).toMatch(/^\d{10}-[0-9a-f]{12}$/)
    expect((await getPapelera(SID)).map((e) => e.id)).toContain(id)
    await restaurar(SID, id)
    expect((await getPapelera(SID)).map((e) => e.id)).not.toContain(id)
  })

  it('mensaje propuesto y comentarios del diff', async () => {
    await pedirMensaje(SID, 'op1')
    expect((await getMensaje(SID)).propuesta).toMatch(/^feat: /)
    const r = await postComentariosDiff(SID, { id: 'c1', comentarios: [{ path: 'a.ts', lado: 'nuevo', desde: 1, hasta: 2, fragmento: 'x', texto: 'ojo' }], head: 'abc', alcance: 'sesion' })
    expect(r).toEqual({ ok: true, enviados: 1 })
  })
})

describe('IAs', () => {
  it('Claude principal, tres instaladas y Cursor sin sesión; PUT aplica el cambio', async () => {
    const e = await getIas()
    expect(e.ias.filter((x) => x.instalada && x.logueada).map((x) => x.id)).toEqual(['claude', 'codex', 'gemini'])
    expect(e.ias.find((x) => x.id === 'cursor')!.logueada).toBe(false)
    expect(e.trabajos.reunion.ia).toBe('claude')
    const n = await putIas({ memorias: { ia: 'codex', modelo: '' } })
    expect(n.trabajos.memorias.ia).toBe('codex')
    expect((await getIas()).trabajos.memorias.ia).toBe('codex')
  })
})

describe('ordenar memorias', () => {
  it('panorama, búsqueda y acciones que se reflejan', async () => {
    const p = await httpEngramOrdenApi.panorama()
    expect(p.total).toBeGreaterThanOrEqual(8)
    expect(p.fijadas.length + p.vencidas.length + p.sugeridas.length).toBeGreaterThan(0)
    const sug = p.sugeridas[0]
    await httpEngramOrdenApi.fijar(sug.id, true)
    expect((await httpEngramOrdenApi.panorama()).fijadas.map((m) => m.id)).toContain(sug.id)
    const venc = p.vencidas[0]
    await httpEngramOrdenApi.revisada(venc.id)
    expect((await httpEngramOrdenApi.panorama()).vencidas.map((m) => m.id)).not.toContain(venc.id)
    expect((await httpEngramOrdenApi.buscar('tienda')).length).toBeGreaterThan(0)
    expect((await httpEngramOrdenApi.archivar(30)).archivados).toBeGreaterThanOrEqual(0)
    const par = await httpEngramOrdenApi.parecidas()
    expect(par.grupos).toHaveLength(1)
    const ids = par.grupos[0].items.map((m) => m.id)
    const b = await httpEngramOrdenApi.borrador(ids)
    const nuevo = await httpEngramOrdenApi.juntar(ids, b)
    expect(nuevo).toBeGreaterThan(0)
    expect((await httpEngramOrdenApi.buscar('tienda')).map((m) => m.id)).not.toContain(ids[0])
    const d = (await httpEngramOrdenApi.panorama()).sugeridas[0]
    await httpEngramOrdenApi.descartar(d.id)
    expect((await httpEngramOrdenApi.panorama()).sugeridas.map((m) => m.id)).not.toContain(d.id)
  })
})

async function todo() {
  const [kit, cursor, trab, ent, uso] = await Promise.all([
    getKit(), getCursorEstado(), getTrabajadores(), listarEntornos(), getUsoLimites(),
  ])
  const regla = await getRegla(kit.reglas[0].id)
  const log = await getLog(trab[0].id)
  const idx = await getIndice(SID)
  const par = await httpEngramOrdenApi.parecidas()
  const resto = await Promise.all([
    httpDespertadoresApi.listar(), buscarArchivos('w1:p1', ''), listarComandos('w1:p1'), comandosCorridos('w1:p1'),
    getIndiceArchivo(SID, idx.unstaged[0].path, 'unstaged'), getMensaje(SID), getPapelera(SID), getIas(), httpEngramOrdenApi.panorama(),
    httpEngramOrdenApi.buscar('a'), httpEngramOrdenApi.borrador(par.grupos[0].items.map((m) => m.id)),
  ])
  return textosDe([kit, regla, cursor, trab, log, ent, uso, idx, par, resto])
}

describe('idioma', () => {
  it('en inglés no queda castellano', async () => {
    i18n.global.locale.value = 'en'
    vi.stubGlobal('fetch', crearFetchDemo())
    expect(restosDeCastellano(await todo())).toEqual([])
  })

  it('en castellano no queda inglés', async () => {
    i18n.global.locale.value = 'es'
    vi.stubGlobal('fetch', crearFetchDemo())
    expect(restosDeIngles(await todo())).toEqual([])
  })
})

describe('avisos: modo foco', () => {
  it('arranca apagado, se prende hasta una hora y marca el resumen como visto', async () => {
    const { httpPushApi } = await import('../api/pushApi')
    expect(await httpPushApi.foco()).toEqual({ activo: false, hasta: null, retenidos: 0 })
    const puesto = await httpPushApi.ponerFoco(true, '17:30', 180)
    expect(puesto.activo).toBe(true)
    expect(puesto.hasta).toBeGreaterThan(Date.now() / 1000)
    expect(new Date(puesto.hasta! * 1000).getMinutes()).toBe(30)
    expect(await httpPushApi.foco()).toMatchObject({ activo: true, hasta: puesto.hasta })
    await httpPushApi.resumenVisto()
    expect(await httpPushApi.ponerFoco(false)).toMatchObject({ activo: false, hasta: null })
  })
})

describe('regla desde un error', () => {
  it('propone un borrador, lo aprueba con la ruta del archivo y descarta otro', async () => {
    const { httpReglaErrorApi } = await import('../api/reglaErrorApi')
    const p = await httpReglaErrorApi.proponer({ origen: 'traba', sesion_id: 's1', nombre: 'api-pagos-demo', tipo: 'permiso', detalle: 'rm -rf dist' })
    expect(p).not.toBeNull()
    expect(p!.id).toMatch(/^[a-f0-9]{32}$/)
    expect(await httpReglaErrorApi.aprobar(p!.id, { destino: 'kit', titulo: p!.titulo, texto: p!.texto, patron: '', mensaje: '' })).toMatch(/\.md$/)
    const otra = await httpReglaErrorApi.proponer({ origen: 'problema', sesion_id: 's2', nombre: 'tienda-demo', tipo: 'error', detalle: 'falló' })
    await expect(httpReglaErrorApi.rechazar(otra!.id)).resolves.toBeUndefined()
  })
})
