import { afterEach, describe, expect, it, vi } from 'vitest'

const guardado = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => guardado.set(k, v),
  removeItem: (k: string) => guardado.delete(k),
})

const { cambiarPreferencia, i18n, idioma, preferenciaIdioma } = await import('../i18n')
const { CLAVES } = await import('./storage')
const { iniciarIdiomaNotch } = await import('./idiomaNotch')

/** Una ventana del programa: `idioma_leer` contesta `app`; guarda lo que se invoca. */
function ventana(app: string | null, opt: { rechazaAuto?: boolean; colgada?: boolean } = {}) {
  const llamadas: { cmd: string; args?: Record<string, unknown> }[] = []
  const w = new EventTarget() as unknown as Window
  ;(w as unknown as { __TAURI__: unknown }).__TAURI__ = {
    core: {
      invoke: (cmd: string, args?: Record<string, unknown>) => {
        llamadas.push({ cmd, args })
        if (opt.colgada) return new Promise(() => {})
        if (cmd === 'idioma_leer') return app === null ? Promise.reject(new Error('app vieja')) : Promise.resolve(app)
        if (cmd === 'idioma_elegido' && args?.idioma === 'auto' && opt.rechazaAuto) return Promise.reject(new Error('idioma inválido'))
        return Promise.resolve()
      },
    },
  }
  return { w, llamadas }
}

const elegidos = (ll: { cmd: string; args?: Record<string, unknown> }[]) =>
  ll.filter((l) => l.cmd === 'idioma_elegido').map((l) => l.args?.idioma)

let detener: () => void = () => {}

afterEach(() => {
  detener()
  guardado.clear()
  preferenciaIdioma.value = 'auto'
  i18n.global.locale.value = 'es'
})

describe('idioma del notch', () => {
  it('en automático usa el idioma de la app, no el de WebView2, y al arrancar no le manda nada (la app ya limpió el viejo)', async () => {
    preferenciaIdioma.value = 'auto'
    i18n.global.locale.value = 'en' // lo que resolvió navigator.languages del webview
    const { w, llamadas } = ventana('es')
    detener = iniciarIdiomaNotch(w)
    await vi.waitFor(() => expect(idioma.value).toBe('es'))
    expect(llamadas.some((l) => l.cmd === 'idioma_leer')).toBe(true)
    expect(elegidos(llamadas)).toEqual([])
  })

  it('una app que todavía no entiende "auto" igual contesta su idioma al volver a Automático', async () => {
    cambiarPreferencia('en')
    const { w, llamadas } = ventana('es', { rechazaAuto: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    detener = iniciarIdiomaNotch(w)
    await Promise.resolve()
    const ev = new Event('storage') as StorageEvent
    Object.defineProperty(ev, 'key', { value: CLAVES.idioma })
    Object.defineProperty(ev, 'newValue', { value: 'auto' })
    w.dispatchEvent(ev)
    await vi.waitFor(() => expect(idioma.value).toBe('es'))
    expect(llamadas.some((l) => l.cmd === 'idioma_leer')).toBe(true)
    warn.mockRestore()
  })

  it('arranca con el último idioma que dijo la app, sin esperar su respuesta (sin destello en inglés)', () => {
    guardado.set(CLAVES.idiomaApp, 'es')
    i18n.global.locale.value = 'en'
    const { w } = ventana('es', { colgada: true })
    detener = iniciarIdiomaNotch(w)
    expect(idioma.value).toBe('es')
  })

  it('recuerda lo que contesta la app para el próximo arranque', async () => {
    const { w } = ventana('en')
    detener = iniciarIdiomaNotch(w)
    await vi.waitFor(() => expect(guardado.get(CLAVES.idiomaApp)).toBe('en'))
  })

  it('si en Colmena se vuelve a Automático, el notch vuelve al de la app al toque y le pide el automático', async () => {
    cambiarPreferencia('en')
    guardado.set(CLAVES.idiomaApp, 'es')
    const { w, llamadas } = ventana('es')
    detener = iniciarIdiomaNotch(w)
    await Promise.resolve()
    guardado.set(CLAVES.idioma, 'auto')
    const ev = new Event('storage') as StorageEvent
    Object.defineProperty(ev, 'key', { value: CLAVES.idioma })
    Object.defineProperty(ev, 'newValue', { value: 'auto' })
    w.dispatchEvent(ev)
    expect(idioma.value).toBe('es')
    await vi.waitFor(() => expect(elegidos(llamadas)).toEqual(['en', 'auto']))
  })

  it('con un idioma elegido, se lo anuncia a la app y no se le pregunta', async () => {
    cambiarPreferencia('en')
    const { w, llamadas } = ventana('es')
    detener = iniciarIdiomaNotch(w)
    await Promise.resolve()
    expect(idioma.value).toBe('en')
    expect(elegidos(llamadas)).toEqual(['en'])
    expect(llamadas.some((l) => l.cmd === 'idioma_leer')).toBe(false)
  })

  it('una app vieja sin idioma_leer deja el idioma que había', async () => {
    i18n.global.locale.value = 'en'
    const { w } = ventana(null)
    detener = iniciarIdiomaNotch(w)
    await new Promise((r) => setTimeout(r, 0))
    expect(idioma.value).toBe('en')
  })

  it('si en Colmena se elige otro idioma, el notch abierto lo toma y lo anuncia', async () => {
    i18n.global.locale.value = 'en'
    const { w, llamadas } = ventana('en')
    detener = iniciarIdiomaNotch(w)
    await new Promise((r) => setTimeout(r, 0))
    guardado.set(CLAVES.idioma, 'es')
    const ev = new Event('storage') as StorageEvent
    Object.defineProperty(ev, 'key', { value: CLAVES.idioma })
    Object.defineProperty(ev, 'newValue', { value: 'es' })
    w.dispatchEvent(ev)
    await vi.waitFor(() => expect(idioma.value).toBe('es'))
    expect(preferenciaIdioma.value).toBe('es')
    expect(elegidos(llamadas)).toEqual(['es'])
  })

  it('fuera del programa no hace nada', () => {
    i18n.global.locale.value = 'en'
    detener = iniciarIdiomaNotch(new EventTarget() as unknown as Window)
    expect(idioma.value).toBe('en')
  })
})
