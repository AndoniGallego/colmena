// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never

const postBifurcar = vi.fn(async (_sid: string, _b: { uuid: string; id: string }) => ({ ok: true as const, sesion: 'nueva' }))
vi.mock('../state/app', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  postBifurcar: (sid: string, b: { uuid: string; id: string }) => postBifurcar(sid, b),
}))
const { default: SeguirDesde } = await import('./SeguirDesde.vue')

const UUID = '00000000-0000-4000-8000-000000000001'
type Expuesto = { pedir: (uuid: string, boton?: HTMLElement | null) => void }
const montar = (sessionId: string | undefined = 's1') =>
  mount(SeguirDesde, { props: { sessionId }, attachTo: document.body })

async function pedirYConfirmar(w: ReturnType<typeof montar>) {
  ;(w.vm as unknown as Expuesto).pedir(UUID)
  await flushPromises()
  ;(document.body.querySelector('[data-seguir-abrir]') as HTMLButtonElement).click()
  await flushPromises()
}

beforeEach(() => {
  postBifurcar.mockReset()
  postBifurcar.mockResolvedValue({ ok: true, sesion: 'nueva' })
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('SeguirDesde (una sola hoja y aviso para toda la lista)', () => {
  it('tiene una sola zona de avisos y arranca sin hoja', () => {
    montar()
    expect(document.body.querySelectorAll('[aria-live]')).toHaveLength(1)
    expect(document.body.querySelector('[data-seguir-abrir]')).toBeNull()
  })

  it('pide confirmación antes de abrir', async () => {
    const w = montar()
    ;(w.vm as unknown as Expuesto).pedir(UUID)
    await flushPromises()
    expect(document.body.textContent).toContain('Esta sesión no cambia.')
    expect(postBifurcar).not.toHaveBeenCalled()
  })

  it('al abrir manda la sesión, el uuid y un id de operación, y avisa en la zona única', async () => {
    const w = montar()
    await pedirYConfirmar(w)
    expect(postBifurcar).toHaveBeenCalledOnce()
    const [sid, body] = postBifurcar.mock.calls[0]
    expect(sid).toBe('s1')
    expect(body.uuid).toBe(UUID)
    expect(body.id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(document.body.querySelector('[aria-live]')?.textContent).toContain('Abrí la copia en una pestaña nueva')
    expect(document.body.querySelector('[data-seguir-abrir]')).toBeNull()
  })

  it('con el tope de pestañas lo dice claro', async () => {
    postBifurcar.mockRejectedValue(new ApiError(429, 'tope', 60))
    await pedirYConfirmar(montar())
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
      'Llegaste al tope de pestañas nuevas por ahora. Probá en un rato.',
    )
  })

  it('si la sesión o el mensaje ya no están lo dice', async () => {
    postBifurcar.mockRejectedValue(new ApiError(404, 'no'))
    await pedirYConfirmar(montar())
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Esa sesión o ese mensaje ya no están.')
  })

  it('si desde ese mensaje no se puede seguir lo dice', async () => {
    postBifurcar.mockRejectedValue(new ApiError(422, 'no'))
    await pedirYConfirmar(montar())
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
      'Desde ese mensaje no se puede seguir. Probá con otro.',
    )
  })

  it('si cambia la sesión con la hoja abierta la cierra y olvida el mensaje', async () => {
    const w = montar()
    ;(w.vm as unknown as Expuesto).pedir(UUID)
    await flushPromises()
    await w.setProps({ sessionId: 's2' })
    await flushPromises()
    expect(document.body.querySelector('[data-seguir-abrir]')).toBeNull()
    ;(w.vm as unknown as { confirmar: () => Promise<void> }).confirmar()
    await flushPromises()
    expect(postBifurcar).not.toHaveBeenCalled()
  })

  describe('foco', () => {
    const boton = () => {
      const b = document.createElement('button')
      b.textContent = 'seguir'
      document.body.appendChild(b)
      return b
    }

    it('al cancelar vuelve al botón que la abrió', async () => {
      const b = boton()
      const w = montar()
      ;(w.vm as unknown as Expuesto).pedir(UUID, b)
      await flushPromises()
      ;(document.body.querySelector('.sheet-panel .btn-ghost') as HTMLButtonElement).click()
      await flushPromises()
      expect(document.activeElement).toBe(b)
    })

    it('al confirmar vuelve al botón cuando termina', async () => {
      const b = boton()
      const w = montar()
      ;(w.vm as unknown as Expuesto).pedir(UUID, b)
      await flushPromises()
      ;(document.body.querySelector('[data-seguir-abrir]') as HTMLButtonElement).click()
      await flushPromises()
      expect(document.activeElement).toBe(b)
    })

    it('si el botón no se puede enfocar avisa para mandar el foco al área de escribir', async () => {
      const b = boton()
      const w = montar()
      ;(w.vm as unknown as Expuesto).pedir(UUID, b)
      await flushPromises()
      b.remove()
      ;(document.body.querySelector('.sheet-panel .btn-ghost') as HTMLButtonElement).click()
      await flushPromises()
      expect(w.emitted('sinFoco')).toHaveLength(1)
    })
  })

  it('cualquier otro error pide probar de nuevo', async () => {
    postBifurcar.mockRejectedValue(new Error('x'))
    await pedirYConfirmar(montar())
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('No pude abrir la copia. Probá de nuevo.')
  })

  it('cada pedido usa un id de operación nuevo', async () => {
    const w = montar()
    await pedirYConfirmar(w)
    await pedirYConfirmar(w)
    expect(postBifurcar.mock.calls[0][1].id).not.toBe(postBifurcar.mock.calls[1][1].id)
  })
})
