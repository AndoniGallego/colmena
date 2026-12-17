import { afterEach, describe, expect, it, vi } from 'vitest'

function memoria() {
  const store: Record<string, string> = {}
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => {
      store[k] = v
    },
  }
}

function stubs(search: string) {
  vi.stubGlobal('location', { search })
  vi.stubGlobal('localStorage', memoria())
  vi.stubGlobal('sessionStorage', memoria())
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  vi.stubGlobal('window', {
    isSecureContext: true,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    PushManager: class {},
  })
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    platform: 'Win32',
    maxTouchPoints: 0,
  })
  vi.stubGlobal('Notification', {
    permission: 'default',
    requestPermission: vi.fn().mockResolvedValue('granted'),
  })
}

async function fresh() {
  vi.resetModules()
  return import('./push')
}

afterEach(() => vi.unstubAllGlobals())

describe('push en el programa de Windows', () => {
  it('en el programa queda en "programa" y no pide permiso', async () => {
    stubs('?app=windows')
    const { pushState, refreshPush, enablePush } = await fresh()
    await refreshPush()
    expect(pushState.status).toBe('programa')
    expect(await enablePush()).toBe(false)
    expect(Notification.requestPermission).not.toHaveBeenCalled()
  })

  it('fuera del programa no cambia', async () => {
    stubs('')
    const { pushState, refreshPush } = await fresh()
    await refreshPush()
    expect(pushState.status).toBe('unsupported')
  })
})

describe('idioma de la suscripción', () => {
  function conSuscripcion() {
    stubs('')
    const sub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/x',
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'abcdefgh', auth: 'abcdefgh' } }),
    }
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platform: 'Win32',
      maxTouchPoints: 0,
      serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager: { getSubscription: vi.fn().mockResolvedValue(sub) } }) },
    })
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', f)
    return f
  }
  const cuerpos = (f: ReturnType<typeof vi.fn>) =>
    f.mock.calls.filter((c) => c[0] === '/api/push/subscribe').map((c) => JSON.parse(c[1].body))

  it('al cambiar el idioma re-registra la suscripción de este dispositivo con el idioma nuevo', async () => {
    const f = conSuscripcion()
    vi.resetModules()
    const { cambiarPreferencia } = await import('../i18n')
    await import('./push')
    cambiarPreferencia('es')
    await vi.waitFor(() => expect(cuerpos(f).at(-1)?.idioma).toBe('es'))
    cambiarPreferencia('en')
    await vi.waitFor(() => expect(cuerpos(f).at(-1)?.idioma).toBe('en'))
  })

  it('sin suscripción no manda nada', async () => {
    const f = conSuscripcion()
    ;(navigator.serviceWorker.getRegistration as ReturnType<typeof vi.fn>).mockResolvedValue(null)
    vi.resetModules()
    const { cambiarPreferencia } = await import('../i18n')
    await import('./push')
    cambiarPreferencia('es')
    cambiarPreferencia('en')
    cambiarPreferencia('es')
    await new Promise((r) => setTimeout(r, 20))
    expect(cuerpos(f)).toEqual([])
  })
})

describe('política de avisos', () => {
  it('las prefs viejas pasan a «solo lista» una vez, los pedidos de pestaña suenan y después se respeta lo que elija Ando', async () => {
    stubs('')
    localStorage.setItem('orq.push.prefs', JSON.stringify({ asks: true, pestana: false, terminal: true, mrs: true }))
    let mod = await fresh()
    expect(mod.pushState.prefs.pestana).toBe(true)
    expect(mod.pushState.prefs.asks).toBe(true)
    expect(mod.pushState.prefs.terminal).toBe(false)
    localStorage.setItem('orq.push.prefs', JSON.stringify({ ...mod.pushState.prefs, pestana: false, terminal: true }))
    mod = await fresh()
    expect(mod.pushState.prefs.pestana).toBe(false)
    expect(mod.pushState.prefs.terminal).toBe(true)
  })

  it('desde la v2 solo se prenden los pedidos de pestaña', async () => {
    stubs('')
    localStorage.setItem('orq.push.prefs', JSON.stringify({ asks: true, pestana: false, terminal: true }))
    localStorage.setItem('orq.push.politica', '2')
    const mod = await fresh()
    expect(mod.pushState.prefs.pestana).toBe(true)
    expect(mod.pushState.prefs.terminal).toBe(true)
  })
})
