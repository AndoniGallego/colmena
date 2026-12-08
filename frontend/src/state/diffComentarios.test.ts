// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const base = { path: 'a.ts', lado: 'nuevo' as const, desde: 1, hasta: 2, fragmento: 'x', texto: 'hola' }

async function fresco() {
  vi.resetModules()
  const { ApiError } = await import('../api/types')
  return { ...(await import('./diffComentarios')), ApiError }
}

beforeEach(() => localStorage.clear())

const tic = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('state/diffComentarios', () => {
  it('agrega, edita y quita por sesión', async () => {
    const s = await fresco()
    const c = s.agregar('s1', base)!
    s.agregar('s2', { ...base, texto: 'otra' })
    expect(s.pendientes('s1')).toHaveLength(1)
    s.editar('s1', c.id, 'cambiado')
    expect(s.pendientes('s1')[0].texto).toBe('cambiado')
    s.quitar('s1', c.id)
    expect(s.pendientes('s1')).toHaveLength(0)
    expect(s.pendientes('s2')).toHaveLength(1)
  })

  it('no pasa de 10 comentarios', async () => {
    const s = await fresco()
    for (let i = 0; i < 10; i++) expect(s.agregar('s1', base)).not.toBeNull()
    expect(s.agregar('s1', base)).toBeNull()
  })

  it('sobrevive a recargar (localStorage) y es por sesión', async () => {
    const s = await fresco()
    s.agregar('s1', base)
    const s2 = await fresco()
    expect(s2.pendientes('s1')).toHaveLength(1)
    expect(s2.pendientes('s2')).toHaveLength(0)
  })

  it('un storage que tira excepción no rompe', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('no') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('no') })
    const s = await fresco()
    expect(s.agregar('s1', base)).not.toBeNull()
    expect(s.pendientes('s1')).toHaveLength(1)
    get.mockRestore()
    set.mockRestore()
  })

  it('mandar usa un id estable mientras la lista no cambie y vacía al tener éxito', async () => {
    const s = await fresco()
    const api = vi.fn().mockRejectedValueOnce(new s.ApiError(502, 'cayó')).mockResolvedValue({ ok: true, enviados: 1 })
    s.setComentariosApi(api)
    s.agregar('s1', base)
    expect(await s.mandar('s1')).toBe(false)
    expect(s.faseDe('s1')).toEqual({ fase: 'error', error: 'cayó', original: 'cayó' })
    expect(s.pendientes('s1')).toHaveLength(1)
    expect(await s.mandar('s1')).toBe(true)
    expect(api.mock.calls[0][1].id).toBe(api.mock.calls[1][1].id)
    expect(api.mock.calls[0][1].comentarios[0]).toEqual(base)
    expect(api.mock.calls[0][1]).toMatchObject({ head: '', alcance: 'todo' })
    expect(s.pendientes('s1')).toHaveLength(0)
    expect(s.faseDe('s1').fase).toBe('ok')
  })

  it('cambiar la lista después de un error genera otro id', async () => {
    const s = await fresco()
    const api = vi.fn().mockRejectedValueOnce(new s.ApiError(502, 'x')).mockResolvedValue({ ok: true, enviados: 2 })
    s.setComentariosApi(api)
    s.agregar('s1', base)
    await s.mandar('s1')
    s.agregar('s1', base)
    await s.mandar('s1')
    expect(api.mock.calls[0][1].id).not.toBe(api.mock.calls[1][1].id)
  })

  it('"Ya se mandó" traducido al inglés también cuenta como éxito y guarda el original', async () => {
    const s = await fresco()
    s.setComentariosApi(vi.fn().mockRejectedValue(new s.ApiError(409, 'Already sent', null, [], false, undefined, undefined, 'Ya se mandó ese mensaje')))
    s.agregar('s1', base)
    expect(await s.mandar('s1')).toBe(true)
    s.setComentariosApi(vi.fn().mockRejectedValue(new s.ApiError(409, 'The session is no longer open', null, [], false, undefined, undefined, 'La sesión ya no está abierta')))
    s.agregar('s1', base)
    expect(await s.mandar('s1')).toBe(false)
    expect(s.faseDe('s1')).toMatchObject({ error: 'The session is no longer open', original: 'La sesión ya no está abierta' })
  })

  it('"Ya se mandó" (409) cuenta como éxito; otro 409 no', async () => {
    const s = await fresco()
    s.setComentariosApi(vi.fn().mockRejectedValue(new s.ApiError(409, 'Ya se mandó ese mensaje')))
    s.agregar('s1', base)
    expect(await s.mandar('s1')).toBe(true)
    expect(s.pendientes('s1')).toHaveLength(0)
    s.setComentariosApi(vi.fn().mockRejectedValue(new s.ApiError(409, 'Ese archivo ya no está entre los cambios: tocá Actualizar')))
    s.agregar('s1', base)
    expect(await s.mandar('s1')).toBe(false)
    expect(s.faseDe('s1').error).toContain('Actualizar')
    expect(s.pendientes('s1')).toHaveLength(1)
  })

  it('al terminar bien quita solo lo que se mandó, no lo agregado mientras tanto', async () => {
    const s = await fresco()
    let fin!: () => void
    s.setComentariosApi(vi.fn(() => new Promise<{ ok: boolean; enviados: number }>((r) => { fin = () => r({ ok: true, enviados: 1 }) })))
    s.agregar('s1', base)
    const a = s.mandar('s1')
    s.agregar('s1', { ...base, texto: 'llegó después' })
    fin()
    expect(await a).toBe(true)
    expect(s.pendientes('s1').map((c) => c.texto)).toEqual(['llegó después'])
    expect(s.faseDe('s1').fase).toBe('ok')
  })

  it('el id de operación sobrevive a recargar: el reenvío usa el mismo id', async () => {
    const s = await fresco()
    const api = vi.fn().mockRejectedValue(new s.ApiError(502, 'cayó'))
    s.setComentariosApi(api)
    s.agregar('s1', base)
    await s.mandar('s1')
    const s2 = await fresco()
    const api2 = vi.fn().mockResolvedValue({ ok: true, enviados: 1 })
    s2.setComentariosApi(api2)
    expect(await s2.mandar('s1')).toBe(true)
    expect(api2.mock.calls[0][1].id).toBe(api.mock.calls[0][1].id)
  })

  it('editar o agregar después de un error descarta el id persistido', async () => {
    const s = await fresco()
    const api = vi.fn().mockRejectedValue(new s.ApiError(502, 'x'))
    s.setComentariosApi(api)
    s.agregar('s1', base)
    await s.mandar('s1')
    s.agregar('s1', base)
    const s2 = await fresco()
    const api2 = vi.fn().mockResolvedValue({ ok: true, enviados: 2 })
    s2.setComentariosApi(api2)
    await s2.mandar('s1')
    expect(api2.mock.calls[0][1].id).not.toBe(api.mock.calls[0][1].id)
  })

  it('agregar durante un envío en vuelo no rehabilita ni permite un segundo envío', async () => {
    const s = await fresco()
    let fin!: () => void
    const api = vi.fn(() => new Promise<{ ok: boolean; enviados: number }>((r) => { fin = () => r({ ok: true, enviados: 1 }) }))
    s.setComentariosApi(api)
    s.agregar('s1', base)
    const a = s.mandar('s1')
    s.agregar('s1', { ...base, texto: 'a destiempo' })
    s.editar('s1', s.pendientes('s1')[1].id, 'editado')
    expect(s.faseDe('s1').fase).toBe('enviando')
    expect(await s.mandar('s1')).toBe(false)
    expect(api).toHaveBeenCalledTimes(1)
    fin()
    expect(await a).toBe(true)
    expect(s.pendientes('s1').map((c) => c.texto)).toEqual(['editado'])
    expect(JSON.parse(localStorage.getItem('orq.comentariosDiff')!).ops).toEqual({})
  })

  it('un doble toque no manda dos veces', async () => {
    const s = await fresco()
    let fin!: () => void
    const api = vi.fn(() => new Promise<{ ok: boolean; enviados: number }>((r) => { fin = () => r({ ok: true, enviados: 1 }) }))
    s.setComentariosApi(api)
    s.agregar('s1', base)
    const a = s.mandar('s1')
    expect(await s.mandar('s1')).toBe(false)
    fin()
    expect(await a).toBe(true)
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('manda head, base y alcance de lo que se estaba viendo', async () => {
    const s = await fresco()
    const api = vi.fn().mockResolvedValue({ ok: true, enviados: 1 })
    s.setComentariosApi(api)
    s.agregar('s1', base)
    await s.mandar('s1', { head: 'abc1234', base: 'origin/main', alcance: 'sin_commitear' })
    expect(api.mock.calls[0][1]).toMatchObject({ head: 'abc1234', base: 'origin/main', alcance: 'sin_commitear' })
  })

  it('sincronizar une lo del servidor con lo local y después guarda ahí cada cambio', async () => {
    const s = await fresco()
    const get = vi.fn().mockResolvedValue({
      comentarios: [{ ...base, id: 'c1', texto: 'del celu', actualizado: 5, estado: 'pendiente' }, { basura: 1 }], op: 'cdopopopop',
    })
    const put = vi.fn().mockResolvedValue(undefined)
    s.setPendientesApi({ get, put })
    s.agregar('s1', { ...base, texto: 'local' })
    expect(put).not.toHaveBeenCalled()
    await s.sincronizar('s1')
    expect(s.pendientes('s1').map((c) => c.texto)).toEqual(['local', 'del celu'])
    await tic()
    s.editar('s1', 'c1', 'desde la PC')
    await tic()
    const ultimo = put.mock.calls.at(-1)!
    expect(ultimo[1]).toContainEqual(expect.objectContaining({ id: 'c1', texto: 'desde la PC', estado: 'pendiente' }))
    expect(ultimo[1].find((r: { id: string }) => r.id === 'c1').actualizado).toBeGreaterThan(5)
    const api = vi.fn().mockResolvedValue({ ok: true, enviados: 2 })
    s.setComentariosApi(api)
    await s.mandar('s1')
    expect(api.mock.calls[0][1].ids).toHaveLength(2)
    await tic()
    expect(put.mock.calls.at(-1)![1].map((r: { estado: string }) => r.estado)).toEqual(['mandado', 'mandado'])
    expect(s.pendientes('s1')).toEqual([])
  })

  it('sincronizar con el servidor vacío sube lo que había en este navegador', async () => {
    const s = await fresco()
    const put = vi.fn().mockResolvedValue(undefined)
    s.setPendientesApi({ get: vi.fn().mockResolvedValue({ comentarios: [], op: '' }), put })
    s.agregar('s1', base)
    await s.sincronizar('s1')
    expect(put).toHaveBeenCalledWith('s1', [expect.objectContaining({ texto: 'hola' })], '')
    expect(s.pendientes('s1')).toHaveLength(1)
  })

  it('empezar en un dispositivo y terminar en otro: nada se pierde ni resucita', async () => {
    const lib = await import('../lib/diffComentarios')
    let srv: unknown[] = []
    const put = vi.fn(async (_sid: string, regs: unknown[]) => {
      srv = lib.unirPendientes(srv as never, regs as never)
      return { comentarios: srv, op: '' }
    })
    const get = vi.fn(async () => ({ comentarios: srv, op: '' }))
    const activos = () => (srv as { estado: string; texto?: string }[]).filter((r) => r.estado === 'pendiente').map((r) => r.texto)

    const celu = await fresco()
    localStorage.clear()
    const pc = await fresco()
    for (const d of [celu, pc]) d.setPendientesApi({ get, put })

    await celu.sincronizar('s1')
    celu.agregar('s1', { ...base, texto: 'uno' })
    await tic()
    const dos = celu.agregar('s1', { ...base, texto: 'dos' })!
    await tic()
    expect(activos()).toEqual(['uno', 'dos'])

    await pc.sincronizar('s1')
    const [uno] = pc.pendientes('s1')
    pc.editar('s1', uno.id, 'uno editado en la PC')
    await tic()
    pc.agregar('s1', { ...base, texto: 'tres' })
    await tic()

    // El celu, con su copia vieja, borra "dos": no pisa la edición ni pierde "tres".
    celu.quitar('s1', dos.id)
    await tic()
    expect(activos()).toEqual(['uno editado en la PC', 'tres'])
    expect(celu.pendientes('s1').map((c) => c.texto)).toEqual(['uno editado en la PC', 'tres'])

    // La PC manda todo; el celu, viejo, edita "tres" y no lo vuelve a pendientes.
    await pc.sincronizar('s1')
    pc.setComentariosApi(vi.fn().mockResolvedValue({ ok: true, enviados: 2 }))
    expect(await pc.mandar('s1')).toBe(true)
    await tic()
    const tres = celu.pendientes('s1').find((c) => c.texto === 'tres')!
    celu.editar('s1', tres.id, 'tres tarde')
    await tic()
    expect(activos()).toEqual([])
    expect(celu.pendientes('s1')).toEqual([])
    await pc.sincronizar('s1')
    expect(pc.pendientes('s1')).toEqual([])
  })

  it('un guardado que falló no se pierde al sincronizar con otra lista del servidor', async () => {
    const s = await fresco()
    const put = vi.fn().mockRejectedValueOnce(new s.ApiError(0, 'corte')).mockImplementation(async (_sid: string, regs: unknown[]) => ({ comentarios: regs, op: '' }))
    const get = vi.fn()
      .mockResolvedValueOnce({ comentarios: [], op: '' })
      .mockResolvedValue({ comentarios: [{ ...base, id: 'otro', texto: 'del celu', actualizado: 9, estado: 'pendiente' }], op: '' })
    s.setPendientesApi({ get, put })
    await s.sincronizar('s1')
    s.agregar('s1', { ...base, texto: 'solo acá' })
    await tic()
    await s.sincronizar('s1')
    expect(s.pendientes('s1').map((c) => c.texto)).toEqual(['solo acá', 'del celu'])
    await tic()
    expect(put.mock.calls.at(-1)![1].map((r: { texto: string }) => r.texto)).toEqual(['solo acá', 'del celu'])
  })

  it('los guardados salen de a uno y el último manda el estado final', async () => {
    const s = await fresco()
    let soltar: (v: unknown) => void = () => {}
    const put = vi.fn().mockImplementationOnce(() => new Promise((r) => { soltar = r })).mockResolvedValue(undefined)
    s.setPendientesApi({ get: vi.fn().mockResolvedValue({ comentarios: [], op: '' }), put })
    await s.sincronizar('s1')
    const c = s.agregar('s1', base)!
    s.quitar('s1', c.id)
    expect(put).toHaveBeenCalledTimes(1)
    soltar(undefined)
    await tic()
    expect(put).toHaveBeenCalledTimes(2)
    expect(put.mock.calls[1][1]).toEqual([expect.objectContaining({ id: c.id, estado: 'borrado' })])
  })

  it('una lápida no revive con un pendiente más nuevo de reloj', async () => {
    const { unirPendientes } = await import('../lib/diffComentarios')
    const p = { ...base, id: 'c1', actualizado: 99, estado: 'pendiente' as const }
    expect(unirPendientes([{ id: 'c1', actualizado: 1, estado: 'borrado' }], [p])).toEqual([{ id: 'c1', actualizado: 1, estado: 'borrado' }])
    expect(unirPendientes([p], [{ id: 'c1', actualizado: 1, estado: 'mandado' }])[0].estado).toBe('mandado')
    expect(unirPendientes([{ ...p, texto: 'nuevo', actualizado: 100 }], [p])[0]).toMatchObject({ texto: 'nuevo' })
  })

  it('sin servidor queda lo local y no rompe', async () => {
    const s = await fresco()
    s.setPendientesApi({ get: vi.fn().mockRejectedValue(new s.ApiError(0, 'corte')), put: vi.fn() })
    s.agregar('s1', base)
    await s.sincronizar('s1')
    expect(s.pendientes('s1')).toHaveLength(1)
  })
})
