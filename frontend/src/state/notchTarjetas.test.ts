import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Api, type BloquePregunta, type PreguntaSesion } from '../api/types'
import { normalizeDialog } from '../lib/dialogo'
import type { SesionNotch } from '../lib/notchCeldas'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({ haptic: vi.fn() }))

const api = vi.hoisted(() => ({
  getDialog: vi.fn(),
  answerDialog: vi.fn(),
  decidirPermiso: vi.fn(),
  getPregunta: vi.fn(),
  responderPregunta: vi.fn(),
}))

const { init } = await import('./app')
const { enviadas } = await import('./notchEstado')
const { activa } = await import('./notchRespuesta')
const { resetDialog } = await import('./dialogo')
const { tarjetas, colaRespuestas, precargar, responder, reintentar, soltar, mandarComoMensaje, pulsarTarjeta, TOPE_ENVIO_MS, PLAZO_PERDIDO_MS } = await import('./notchTarjetas')
const { filas } = await import('./notchRespuesta')

function sesion(sid: string, over: Partial<SesionNotch> = {}): SesionNotch {
  return {
    pane_id: sid + ':p',
    session_id: sid,
    titulo: 't',
    donde: 'Acme · 1',
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado: 'te-toca',
    motivo: 'pregunta',
    preguntas: 1,
    desdeMs: null,
    linea: 'Te toca',
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: '2026-12-15T10:00:00Z',
    hue: 120,
    traba: false,
    ...over,
  }
}

const op = (pregunta: string, labels: string[]): BloquePregunta => ({
  tipo: 'opciones',
  pregunta,
  opciones: labels.map((label) => ({ label, detalle: '', recomendada: false })),
})

function pregunta(sid: string, sig: string, bloques: BloquePregunta[] = [op('¿Seguimos?', ['Sí', 'No'])]): PreguntaSesion {
  const ops = bloques.filter((b): b is Extract<BloquePregunta, { tipo: 'opciones' }> => b.tipo === 'opciones')
  return { sig, session_id: sid, pane_id: sid + ':p', nombre: sid, preguntas: ops.map((b) => ({ pregunta: b.pregunta, opciones: b.opciones })), bloques }
}

const permisoView = (huella: string) =>
  normalizeDialog({
    tipo: 'permiso',
    huella,
    pane_id: 'p1',
    permiso: { herramienta: 'Bash', detalle: 'ls', descripcion: '', completo: true, opciones: ['si', 'si_siempre', 'no'], regla: 'ls *', mas_en_terminal: false },
  })

function diferida<T = unknown>() {
  let resolver!: (v: T) => void
  let rechazar!: (e: unknown) => void
  const promesa = new Promise<T>((res, rej) => {
    resolver = res
    rechazar = rej
  })
  return { promesa, resolver, rechazar }
}

const vaciar = () => new Promise((r) => setTimeout(r, 0))

const fakeApi = () =>
  ({
    getDialog: api.getDialog,
    answerDialog: api.answerDialog,
    decidirPermiso: api.decidirPermiso,
    getPregunta: api.getPregunta,
    responderPregunta: api.responderPregunta,
  }) as unknown as Api

const abiertas: ReturnType<typeof diferida>[] = []

/** Cada llamada a responderPregunta queda pendiente hasta que el test la resuelve. */
function respuestasAMano() {
  const llamadas: { sid: string; body: { id: string; sig: string; texto: string }; d: ReturnType<typeof diferida> }[] = []
  api.responderPregunta.mockImplementation((sid: string, body: { id: string; sig: string; texto: string }) => {
    const d = diferida()
    abiertas.push(d)
    llamadas.push({ sid, body, d })
    return d.promesa
  })
  return llamadas
}

async function lista(...sids: string[]) {
  api.getPregunta.mockImplementation(async (sid: string) => pregunta(sid, `${sid}:1`))
  await Promise.all(sids.map((sid) => precargar(sesion(sid))))
}

afterEach(async () => {
  // Lo que un test dejó en vuelo termina acá: la cola es del módulo y no tiene que arrastrarse al siguiente.
  for (const d of abiertas.splice(0)) d.resolver({ ok: true })
  await vaciar()
})

beforeEach(() => {
  vi.clearAllMocks()
  for (const sid of [...tarjetas.keys()]) soltar(sid)
  colaRespuestas.value = []
  enviadas.clear()
  activa.value = null
  resetDialog(null)
  init(fakeApi())
})

describe('precarga', () => {
  it('precarga todas las te-toca con el panel cerrado y no cambia la activa', async () => {
    api.getPregunta.mockImplementation(async (sid: string) => pregunta(sid, `${sid}:1`))
    api.getDialog.mockResolvedValue(permisoView('h1'))
    await Promise.all([
      precargar(sesion('a')),
      precargar(sesion('b', { motivo: 'permiso', preguntas: 0 })),
      precargar(sesion('c', { preguntas: 0 })),
    ])
    expect(api.getPregunta).toHaveBeenCalledWith('a')
    expect(api.getDialog.mock.calls.map((c) => c[0]).sort()).toEqual(['b', 'c'])
    expect(activa.value).toBeNull()
    expect([...tarjetas.keys()].sort()).toEqual(['a', 'b', 'c'])
    expect(tarjetas.get('a')).toMatchObject({ fase: 'lista', huella: 'a:1', forma: { tipo: 'opciones', via: 'sesion' } })
    expect(tarjetas.get('b')).toMatchObject({ fase: 'lista', huella: 'h1', forma: { tipo: 'permiso' } })
  })

  it('trae los bloques de la pregunta de sesión', async () => {
    const bloques = [op('¿A?', ['1', '2']), op('¿B?', ['3'])]
    api.getPregunta.mockResolvedValue(pregunta('a', 'a:1', bloques))
    await precargar(sesion('a', { preguntas: 2 }))
    expect(tarjetas.get('a')?.bloques).toEqual(bloques)
  })

  it('recarga al cambiar last_activity y no recarga si no cambió nada', async () => {
    await lista('a')
    await precargar(sesion('a'))
    expect(api.getPregunta).toHaveBeenCalledTimes(1)
    await precargar(sesion('a', { last_activity: '2026-12-15T10:05:00Z' }))
    expect(api.getPregunta).toHaveBeenCalledTimes(2)
  })

  it('la sesión siguió: se redibuja con la pregunta nueva', async () => {
    await lista('a')
    api.getPregunta.mockResolvedValue(pregunta('a', 'a:2', [op('¿Otra?', ['X', 'Y', 'Z'])]))
    await precargar(sesion('a', { last_activity: '2026-12-15T10:05:00Z' }))
    expect(tarjetas.get('a')).toMatchObject({ fase: 'lista', huella: 'a:2', forma: { opciones: ['X', 'Y', 'Z'] } })
  })
})

describe('responder', () => {
  it('doble clic no manda dos veces', async () => {
    await lista('a')
    const llamadas = respuestasAMano()
    void responder('a', { tipo: 'opcion', i: 1 })
    void responder('a', { tipo: 'opcion', i: 1 })
    await vaciar()
    expect(api.responderPregunta).toHaveBeenCalledTimes(1)
    expect(llamadas[0].body).toEqual({ id: expect.any(String), sig: 'a:1', texto: '2. No' })
  })

  it('cola en orden: una en vuelo, las demás en cola y salen en el orden en que se tocaron', async () => {
    await lista('a', 'b', 'c')
    const llamadas = respuestasAMano()
    const pa = responder('a', { tipo: 'opcion', i: 0 })
    const pc = responder('c', { tipo: 'opcion', i: 0 })
    const pb = responder('b', { tipo: 'texto', texto: 'dale' })
    expect(tarjetas.get('a')?.fase).toBe('enviando')
    expect(tarjetas.get('c')?.fase).toBe('en-cola')
    expect(tarjetas.get('b')?.fase).toBe('en-cola')
    expect(colaRespuestas.value).toEqual(['c', 'b'])
    expect(llamadas.map((l) => l.sid)).toEqual(['a'])

    llamadas[0].d.resolver({ ok: true })
    await pa
    expect(tarjetas.get('a')?.fase).toBe('enviado')
    expect(enviadas.has('a')).toBe(true)
    expect(tarjetas.get('c')?.fase).toBe('enviando')
    expect(llamadas.map((l) => l.sid)).toEqual(['a', 'c'])

    llamadas[1].d.resolver({ ok: true })
    await pc
    expect(llamadas.map((l) => l.sid)).toEqual(['a', 'c', 'b'])
    expect(llamadas[2].body.texto).toBe('dale')
    llamadas[2].d.resolver({ ok: true })
    await pb
    expect(tarjetas.get('b')?.fase).toBe('enviado')
    expect(colaRespuestas.value).toEqual([])
  })

  it('una que falla no frena la cola y reintentar usa el mismo id', async () => {
    await lista('a', 'b', 'c')
    const llamadas = respuestasAMano()
    const pa = responder('a', { tipo: 'opcion', i: 0 })
    const pb = responder('b', { tipo: 'opcion', i: 0 })
    const pc = responder('c', { tipo: 'opcion', i: 0 })
    llamadas[0].d.resolver({ ok: true })
    await pa
    llamadas[1].d.rechazar(new ApiError(502, 'Se cortó'))
    await pb
    expect(tarjetas.get('b')).toMatchObject({ fase: 'error', error: 'Se cortó' })
    expect(llamadas.map((l) => l.sid)).toEqual(['a', 'b', 'c'])
    llamadas[2].d.resolver({ ok: true })
    await pc
    expect(tarjetas.get('c')?.fase).toBe('enviado')

    const pr = reintentar('b')
    expect(tarjetas.get('b')?.fase).toBe('enviando')
    llamadas[3].d.resolver({ ok: true })
    await pr
    expect(llamadas[3].body.id).toBe(llamadas[1].body.id)
    expect(tarjetas.get('b')).toMatchObject({ fase: 'enviado', error: '' })
  })

  it('409 YA_CONTESTADA → ya-contestada, no error', async () => {
    await lista('a')
    api.responderPregunta.mockRejectedValue(new ApiError(409, 'Ya contestada', null, [], undefined, undefined, undefined, 'YA_CONTESTADA'))
    await responder('a', { tipo: 'opcion', i: 0 })
    expect(tarjetas.get('a')).toMatchObject({ fase: 'ya-contestada', error: '' })
    expect(enviadas.has('a')).toBe(true)
  })

  it('409 "Ya se mandó" cuenta como enviado', async () => {
    await lista('a')
    api.responderPregunta.mockRejectedValue(new ApiError(409, 'Ya se mandó esa respuesta'))
    await responder('a', { tipo: 'opcion', i: 0 })
    expect(tarjetas.get('a')?.fase).toBe('enviado')
  })

  it('pasos manda una línea por pregunta, como el paso a paso del chat', async () => {
    api.getPregunta.mockResolvedValue(pregunta('a', 'a:1', [op('¿A?', ['uno', 'dos']), op('¿B?', ['tres'])]))
    await precargar(sesion('a', { preguntas: 2 }))
    api.responderPregunta.mockResolvedValue({ ok: true })
    await responder('a', { tipo: 'pasos', elegidas: [1, 'otra cosa'] })
    expect(api.responderPregunta).toHaveBeenCalledWith('a', { id: expect.any(String), sig: 'a:1', texto: '2. dos\notra cosa' })
  })

  it('formulario incompleto no se manda', async () => {
    const f: BloquePregunta = {
      tipo: 'formulario',
      titulo: 'Datos',
      campos: [{ id: 'base', pregunta: '¿Base?', opciones: [{ label: 'main', detalle: '', recomendada: false }], texto: false, opcional: false }],
    }
    api.getPregunta.mockResolvedValue(pregunta('a', 'a:1', [f]))
    await precargar(sesion('a'))
    await responder('a', { tipo: 'formulario', valores: {} })
    expect(api.responderPregunta).not.toHaveBeenCalled()
    api.responderPregunta.mockResolvedValue({ ok: true })
    await responder('a', { tipo: 'formulario', valores: { base: 0 } })
    expect(api.responderPregunta).toHaveBeenCalledWith('a', { id: expect.any(String), sig: 'a:1', texto: 'Formulario «Datos»:\n- base: 1. main' })
  })

  it('permitir un permiso con la huella dibujada lo manda', async () => {
    api.getDialog.mockResolvedValue(permisoView('h1'))
    api.answerDialog.mockResolvedValue({ ok: true, interrumpida: false })
    const s = sesion('b', { motivo: 'permiso', preguntas: 0 })
    await precargar(s)
    await responder('b', { tipo: 'permiso', accion: 'permitir' })
    expect(api.answerDialog).toHaveBeenCalledWith(expect.objectContaining({ permiso: 'si', huella: 'h1' }))
    expect(tarjetas.get('b')?.fase).toBe('enviado')
  })

  it('huella vieja no manda y recarga la tarjeta', async () => {
    api.getDialog.mockResolvedValueOnce(permisoView('h1')).mockResolvedValue(permisoView('h2'))
    const s = sesion('b', { motivo: 'permiso', preguntas: 0 })
    await precargar(s)
    await responder('b', { tipo: 'permiso', accion: 'permitir' })
    expect(api.answerDialog).not.toHaveBeenCalled()
    expect(tarjetas.get('b')).toMatchObject({ fase: 'lista', huella: 'h2' })
  })
})

describe('arreglos ronda 1', () => {
  it('una respuesta que nunca vuelve no traba la cola: vence, queda en error y reintentar usa el mismo id', async () => {
    await lista('a', 'b')
    vi.useFakeTimers()
    try {
      const llamadas = respuestasAMano()
      const pa = responder('a', { tipo: 'opcion', i: 0 })
      const pb = responder('b', { tipo: 'opcion', i: 0 })
      expect(tarjetas.get('b')?.fase).toBe('en-cola')
      await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
      await pa
      expect(tarjetas.get('a')).toMatchObject({ fase: 'error', error: 'No hubo respuesta a tiempo' })
      expect(tarjetas.get('b')?.fase).toBe('enviando')
      llamadas[1].d.resolver({ ok: true })
      await pb
      expect(tarjetas.get('b')?.fase).toBe('enviado')
      const pr = reintentar('a')
      llamadas[2].d.resolver({ ok: true })
      await pr
      expect(llamadas[2].body.id).toBe(llamadas[0].body.id)
      expect(tarjetas.get('a')?.fase).toBe('enviado')
    } finally {
      vi.useRealTimers()
    }
  })

  it('una fila vieja de la misma sesión no frena el envío del permiso', async () => {
    api.getDialog.mockResolvedValue(permisoView('h1'))
    api.answerDialog.mockResolvedValue({ ok: true, interrumpida: false })
    await precargar(sesion('b', { motivo: 'permiso', preguntas: 0 }))
    filas.b = { fase: 'enviando' }
    await responder('b', { tipo: 'permiso', accion: 'permitir' })
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')?.fase).toBe('enviado')
  })

  it('un error sin mensaje muestra uno genérico', async () => {
    await lista('a')
    api.responderPregunta.mockRejectedValue(new ApiError(500, ''))
    await responder('a', { tipo: 'opcion', i: 0 })
    expect(tarjetas.get('a')).toMatchObject({ fase: 'error', error: 'No se pudo mandar la respuesta' })
  })

  it('si no se pudo leer la pregunta, la tarjeta lo dice y reintentar la vuelve a pedir', async () => {
    api.getPregunta.mockRejectedValueOnce(new ApiError(502, 'Colmena no respondió'))
    await precargar(sesion('a'))
    expect(tarjetas.get('a')).toMatchObject({ fase: 'error', error: 'Colmena no respondió' })
    api.getPregunta.mockResolvedValue(pregunta('a', 'a:1'))
    await reintentar('a')
    expect(tarjetas.get('a')).toMatchObject({ fase: 'lista', huella: 'a:1', error: '' })
  })

  it('vuelve a te-toca sin huella después de enviada: se redibuja', async () => {
    api.getDialog.mockResolvedValue(null)
    await precargar(sesion('c', { preguntas: 0 }))
    expect(tarjetas.get('c')).toMatchObject({ fase: 'lista', huella: null })
    tarjetas.get('c')!.fase = 'enviado'
    await precargar(sesion('c', { preguntas: 0, last_activity: '2026-12-15T10:09:00Z' }))
    expect(tarjetas.get('c')?.fase).toBe('lista')
  })
})

describe('arreglos ronda 2: lo que llega tarde', () => {
  async function vencida(sid = 'a') {
    const llamadas = respuestasAMano()
    const p = responder(sid, { tipo: 'opcion', i: 0 })
    await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
    await p
    expect(tarjetas.get(sid)).toMatchObject({ fase: 'error', error: 'No hubo respuesta a tiempo' })
    return llamadas
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('éxito tardío sin reintento: la tarjeta pasa a enviado y no queda nada por reintentar', async () => {
    await lista('a')
    const llamadas = await vencida()
    llamadas[0].d.resolver({ ok: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(tarjetas.get('a')?.fase).toBe('enviado')
    expect(enviadas.has('a')).toBe(true)
    await reintentar('a')
    expect(llamadas).toHaveLength(1)
  })

  it('fallo tardío sin reintento: queda el error del vencimiento y reintentar reenvía con el mismo id', async () => {
    await lista('a')
    const llamadas = await vencida()
    llamadas[0].d.rechazar(new ApiError(502, 'Se cortó'))
    await vi.advanceTimersByTimeAsync(0)
    expect(tarjetas.get('a')).toMatchObject({ fase: 'error', error: 'No hubo respuesta a tiempo' })
    const pr = reintentar('a')
    llamadas[1].d.resolver({ ok: true })
    await pr
    expect(llamadas[1].body.id).toBe(llamadas[0].body.id)
    expect(tarjetas.get('a')?.fase).toBe('enviado')
  })

  it('con un reintento en curso, el resultado tardío del original se ignora', async () => {
    await lista('a')
    const llamadas = await vencida()
    const pr = reintentar('a')
    expect(tarjetas.get('a')?.fase).toBe('enviando')
    llamadas[0].d.resolver({ ok: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(tarjetas.get('a')?.fase).toBe('enviando')
    expect(enviadas.has('a')).toBe(false)
    llamadas[1].d.rechazar(new ApiError(502, 'Se cortó'))
    await pr
    expect(tarjetas.get('a')).toMatchObject({ fase: 'error', error: 'Se cortó' })
  })

  it('permiso vencido: reintentar no lo vuelve a mandar mientras el original sigue sin resolver', async () => {
    api.getDialog.mockResolvedValue(permisoView('h1'))
    const d = diferida()
    abiertas.push(d)
    api.answerDialog.mockReturnValueOnce(d.promesa)
    await precargar(sesion('b', { motivo: 'permiso', preguntas: 0 }))
    const p = responder('b', { tipo: 'permiso', accion: 'permitir' })
    await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
    await p
    expect(tarjetas.get('b')?.fase).toBe('error')
    await reintentar('b')
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')?.fase).toBe('error')
    d.resolver({ ok: true, interrumpida: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')?.fase).toBe('enviado')
  })

  it('permiso vencido cuyo original falló: reintentar relee y deja elegir de nuevo, sin mandar', async () => {
    api.getDialog.mockResolvedValue(permisoView('h1'))
    const d = diferida()
    abiertas.push(d)
    api.answerDialog.mockReturnValueOnce(d.promesa)
    await precargar(sesion('b', { motivo: 'permiso', preguntas: 0 }))
    const p = responder('b', { tipo: 'permiso', accion: 'permitir' })
    await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
    await p
    d.rechazar(new ApiError(502, 'Se cortó'))
    await vi.advanceTimersByTimeAsync(0)
    const lecturas = api.getDialog.mock.calls.length
    await reintentar('b')
    expect(api.getDialog.mock.calls.length).toBeGreaterThan(lecturas)
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')).toMatchObject({ fase: 'lista', huella: 'h1', error: '' })
  })
})

describe('arreglos ronda 3: el original que no vuelve nunca', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function permisoColgado() {
    api.getDialog.mockResolvedValue(permisoView('h1'))
    const d = diferida()
    abiertas.push(d)
    api.answerDialog.mockReturnValueOnce(d.promesa)
    await precargar(sesion('b', { motivo: 'permiso', preguntas: 0 }))
    const p = responder('b', { tipo: 'permiso', accion: 'permitir' })
    await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
    await p
    expect(tarjetas.get('b')?.fase).toBe('error')
  }

  it('antes del plazo no reenvía y dice que sigue esperando; después relee y vuelve a lista', async () => {
    await permisoColgado()
    await reintentar('b')
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')).toMatchObject({ fase: 'error', error: 'Todavía espero la respuesta anterior' })
    await vi.advanceTimersByTimeAsync(PLAZO_PERDIDO_MS)
    const lecturas = api.getDialog.mock.calls.length
    await reintentar('b')
    expect(api.getDialog.mock.calls.length).toBeGreaterThan(lecturas)
    expect(api.answerDialog).toHaveBeenCalledTimes(1)
    expect(tarjetas.get('b')).toMatchObject({ fase: 'lista', huella: 'h1', error: '' })
  })

  it('una entrada vieja de colgados no bloquea una ruta posterior sin texto', async () => {
    await lista('b')
    const llamadas = respuestasAMano()
    const p = responder('b', { tipo: 'opcion', i: 0 })
    await vi.advanceTimersByTimeAsync(TOPE_ENVIO_MS)
    await p
    const pr = reintentar('b')
    llamadas[1].d.resolver({ ok: true })
    await pr
    expect(tarjetas.get('b')?.fase).toBe('enviado')
    // La sesión sigue con un permiso, que falla al mandarse.
    api.getDialog.mockResolvedValue(permisoView('h1'))
    api.answerDialog.mockRejectedValue(new ApiError(502, 'Se cortó'))
    await precargar(sesion('b', { motivo: 'permiso', preguntas: 0, last_activity: '2026-12-15T10:20:00Z' }))
    await responder('b', { tipo: 'permiso', accion: 'permitir' })
    expect(tarjetas.get('b')?.fase).toBe('error')
    await reintentar('b')
    expect(tarjetas.get('b')).toMatchObject({ fase: 'lista', huella: 'h1' })
  })
})

it('una lectura fallida no borra lo que la tarjeta ya mostraba', async () => {
  await lista('a')
  api.getPregunta.mockRejectedValueOnce(new ApiError(502, 'Colmena no respondió'))
  await precargar(sesion('a', { last_activity: '2026-12-15T10:07:00Z' }))
  expect(tarjetas.get('a')).toMatchObject({ fase: 'error', huella: 'a:1', forma: { tipo: 'opciones', opciones: ['Sí', 'No'] } })
})

describe('la sesión deja de esperar', () => {
  it('con borrador queda en no-espera y mandarComoMensaje devuelve el texto y la saca', async () => {
    await lista('a')
    tarjetas.get('a')!.borrador = 'hola'
    await precargar(sesion('a', { estado: 'trabajando', motivo: null }))
    expect(tarjetas.get('a')?.fase).toBe('no-espera')
    expect(mandarComoMensaje('a')).toBe('hola')
    expect(tarjetas.has('a')).toBe(false)
  })

  it('sin borrador sale como ya-contestada', async () => {
    await lista('a')
    await precargar(sesion('a', { estado: 'trabajando', motivo: null }))
    expect(tarjetas.get('a')?.fase).toBe('ya-contestada')
    // Si vuelve a esperar tiene que verse enseguida: no se oculta como si se hubiera mandado algo.
    expect(enviadas.has('a')).toBe(false)
  })

  it('una en cola que deja de esperar sale de la cola', async () => {
    await lista('a', 'b')
    const llamadas = respuestasAMano()
    void responder('a', { tipo: 'opcion', i: 0 })
    void responder('b', { tipo: 'opcion', i: 0 })
    await precargar(sesion('b', { estado: 'trabajando', motivo: null }))
    expect(colaRespuestas.value).toEqual([])
    expect(tarjetas.get('b')?.fase).toBe('ya-contestada')
    llamadas[0].d.resolver({ ok: true })
    await vaciar()
    expect(llamadas.map((l) => l.sid)).toEqual(['a'])
  })
})

it('pulsarTarjeta arranca vacío', () => {
  expect(pulsarTarjeta.value).toBeNull()
})

describe('state/notch precarga las te-toca', () => {
  it('con el panel cerrado, cada sesión que entra en te-toca tiene su tarjeta cargada', async () => {
    const { nextTick } = await import('vue')
    const { boardState } = await import('./app')
    const { modo } = await import('./notch')
    api.getDialog.mockImplementation(async () => permisoView('h1'))
    const agente = (pane: string, sid: string) => ({
      pane_id: pane, kind: 'claude', status: 'blocked', session_id: sid, title: 't', doing: '', pending: '', asks_user: false,
      last_activity: '2026-12-15T10:00:00Z',
    })
    boardState.value = {
      ...boardState.value,
      connection: 'live',
      board: {
        updated_at: '2026-12-15T10:00:00Z', focused_tab_id: null, self_pane_id: null, terminales: 'ok', conflictos: [], caidos: [],
        workspaces: [{ id: 'w1', number: 1, label: 'Acme', status: 'idle', tabs: [
          { id: 't1', label: '1', agents: [agente('p1', 's1')] },
          { id: 't2', label: '2', agents: [agente('p2', 's2')] },
        ] }],
      } as never,
    }
    await nextTick()
    await vaciar()
    await vaciar()
    expect(modo.value).toBe('cerrado')
    expect(tarjetas.get('s1')?.fase).toBe('lista')
    expect(tarjetas.get('s2')?.fase).toBe('lista')
    // La sesión que sale del tablero deja de esperar: sin borrador, su tarjeta se va como ya contestada.
    boardState.value = { ...boardState.value, board: null }
    await nextTick()
    await vaciar()
    expect(tarjetas.get('s1')?.fase).toBe('ya-contestada')
  })
})
