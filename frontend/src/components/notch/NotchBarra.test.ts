// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Api, Board } from '../../api/types'

vi.hoisted(() => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

const mov = vi.hoisted(() => ({
  soft: false,
  fundirTexto: vi.fn((_el: HTMLElement, cambiar: () => void) => {
    cambiar()
    return null
  }),
  gsap: { killTweensOf: vi.fn(), fromTo: vi.fn(), to: vi.fn((_t: unknown, v: { onComplete?: () => void }) => v.onComplete?.()), set: vi.fn() },
}))

vi.mock('../../motion', () => ({
  haptic: vi.fn(),
  gsap: mov.gsap,
  isSoft: () => mov.soft,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))
vi.mock('../../lib/notchMovimientoPanel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/notchMovimientoPanel')>()),
  fundirTexto: mov.fundirTexto,
}))

const api = vi.hoisted(() => ({ executeMensaje: vi.fn(), getDestinoNotch: vi.fn() }))

const { boardState, init } = await import('../../state/app')
await Promise.all([import('../../state/notchRespuesta'), import('../../state/notchTarjetas')])
const { modo } = await import('../../state/notch')
const { pulsarTarjeta } = await import('../../state/notchTarjetas')
const { borradores, cambiarDestino, destino, enfocarBarra, textoBarra } = await import('../../state/notchBarra')
const { default: NotchBarra } = await import('./NotchBarra.vue')

function ag(pane: string, sid: string, over: Partial<Agent> = {}): Agent {
  return {
    pane_id: pane,
    kind: 'claude',
    status: 'idle',
    session_id: sid,
    title: 'Sesión ' + sid,
    doing: '',
    pending: '',
    asks_user: false,
    last_activity: '2026-12-15T10:00:00Z',
    ...over,
  }
}

function board(agents: Agent[]): Board {
  return {
    updated_at: '2026-12-15T10:00:00Z',
    focused_tab_id: null,
    self_pane_id: null,
    workspaces: [{ id: 'w1', number: 1, label: 'Acme', status: 'idle', tabs: agents.map((agent, i) => ({ id: `t${i}`, label: String(i + 1), agents: [agent] })) }],
    terminales: 'ok',
    conflictos: [],
    caidos: [],
  }
}

async function tablero(...agents: Agent[]) {
  boardState.value = { ...boardState.value, board: board(agents), connection: 'live' }
  await nextTick()
}

let w: VueWrapper | null = null

async function montar(props: { sinConexion?: boolean } = {}) {
  w = mount(NotchBarra, { props, attachTo: document.body, global: { stubs: { transition: false, 'transition-group': false } } })
  await flushPromises()
  return w
}

const campo = () => w!.get('textarea')

async function escribir(texto: string) {
  await campo().setValue(texto)
  await nextTick()
}

beforeEach(async () => {
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  vi.clearAllMocks()
  mov.soft = false
  borradores.clear()
  destino.value = null
  modo.value = 'panel'
  api.getDestinoNotch.mockResolvedValue('s1')
  api.executeMensaje.mockResolvedValue({ ok: true, pane_id: 'p1', event: null })
  init({ executeMensaje: api.executeMensaje, getDestinoNotch: api.getDestinoNotch } as unknown as Api)
  await tablero(ag('p1', 's1', { title: 'Mocks de Produbanco' }), ag('p2', 's2', { last_activity: '2026-12-15T09:00:00Z' }))
})

afterEach(() => {
  w?.unmount()
  w = null
  document.body.innerHTML = ''
})

describe('NotchBarra', () => {
  it('el menú agrupa por workspace, con la hija bajo su madre, y el teclado sigue el orden que se ve', async () => {
    const dos: Board = {
      ...board([]),
      workspaces: [
        { id: 'w1', number: 1, label: 'Acme', status: 'idle', tabs: [{ id: 't1', label: 'x', agents: [ag('p1', 's1', { title: 'Mocks de Produbanco' }), ag('p3', 's3', { origen: { session_id: 's1', pane_id: 'p1' }, last_activity: '2026-12-15T08:00:00Z' })] }] },
        { id: 'w2', number: 2, label: 'Otro', status: 'idle', tabs: [{ id: 't2', label: 'y', agents: [ag('p2', 's2', { last_activity: '2026-12-15T09:00:00Z' })] }] },
      ],
    }
    boardState.value = { ...boardState.value, board: dos, connection: 'live' }
    await nextTick()
    await montar()
    await w!.get('button.chip').trigger('click')
    const grupos = w!.findAll('[role="group"]')
    expect(grupos.map((g) => g.attributes('aria-label'))).toEqual(['Acme', 'Otro'])
    const ids = w!.findAll('[role="option"]').map((o) => o.attributes('id'))
    expect(ids).toEqual(['destino-s1', 'destino-s3', 'destino-s2'])
    expect(grupos[0].findAll('[role="option"]')[1].find('[data-hija]').exists()).toBe(true)
    // flecha abajo dos veces desde s1: s3 y después s2 (el orden visual)
    const lb = w!.get('[role="listbox"]')
    await lb.trigger('keydown', { key: 'ArrowDown' })
    expect(lb.attributes('aria-activedescendant')).toBe('destino-s3')
    await lb.trigger('keydown', { key: 'ArrowDown' })
    expect(lb.attributes('aria-activedescendant')).toBe('destino-s2')
  })

  it('el placeholder no repite la sesión del chip ni dice "hablale"', async () => {
    await montar()
    const ph = campo().attributes('placeholder')
    expect(ph).toBe('Escribí un mensaje…')
    expect(ph).not.toMatch(/habl/i)
  })

  it('con el campo vacío no hay nada a la derecha; con texto aparece enviar', async () => {
    await montar()
    expect(w!.find('button.enviar').exists()).toBe(false)
    expect(campo().element.nextElementSibling).toBeNull()
    await escribir('hola')
    expect(w!.get('button.enviar').attributes('aria-label')).toBe('Enviar')
    await escribir('   ')
    expect(w!.find('button.enviar').exists()).toBe(false)
  })

  it('el chip dice el destino con el punto de su estado', async () => {
    await montar()
    expect(w!.get('button.chip').text()).toBe('Mocks de Produbanco')
    expect(w!.find('button.chip .punto').exists()).toBe(true)
    expect(mov.fundirTexto).toBeDefined()
  })

  it('las regiones de aviso ya están, vacías, antes del toast: así los lectores de pantalla lo anuncian', async () => {
    await montar()
    expect(w!.get('[role="status"]').text()).toBe('')
    expect(w!.get('[role="alert"]').text()).toBe('')
    await escribir('hola')
    await campo().trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(w!.get('[role="status"] .toast').text()).toContain('Enviado a Mocks de Produbanco')
    expect(w!.findAll('[role="status"], [role="alert"]')).toHaveLength(2)
  })

  it('el nombre del chip incluye lo que se lee en él', async () => {
    await montar()
    expect(w!.get('button.chip').attributes('aria-label')).toBe('Destino: Mocks de Produbanco. Elegir a qué sesión escribir')
  })

  it('con el menú del chip abierto, tipear no va a la barra', async () => {
    await montar()
    await w!.get('button.chip').trigger('click')
    const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })
    w!.get('[role="listbox"]').element.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(textoBarra.value).toBe('')
  })

  // Ctrl/Cmd/Alt+letra son atajos (copiar, el del sistema, el de la app): con el menú abierto siguen funcionando.
  it('con el menú abierto, los atajos con Ctrl, Cmd o Alt no se frenan', async () => {
    await montar()
    await w!.get('button.chip').trigger('click')
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      const ev = new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true, ...mod })
      w!.get('[role="listbox"]').element.dispatchEvent(ev)
      expect(ev.defaultPrevented, JSON.stringify(mod)).toBe(false)
    }
    expect(w!.find('[role="listbox"]').exists()).toBe(true)
  })

  // En una lista de opciones, Espacio elige la marcada, como Enter.
  it('con el menú abierto, Espacio elige la opción marcada', async () => {
    await montar()
    await w!.get('button.chip').trigger('click')
    const menu = w!.get('[role="listbox"]')
    await menu.trigger('keydown', { key: 'ArrowDown' })
    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    menu.element.dispatchEvent(ev)
    await nextTick()
    expect(ev.defaultPrevented).toBe(true)
    expect(destino.value).toBe('s2')
    expect(w!.find('[role="listbox"]').exists()).toBe(false)
  })

  it('Enter manda a la sesión y avisa con el toast de éxito', async () => {
    await montar()
    await escribir('corré los tests')
    await campo().trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(api.executeMensaje).toHaveBeenCalledTimes(1)
    expect(textoBarra.value).toBe('')
    expect(w!.get('[role="status"]').text()).toContain('Enviado a Mocks de Produbanco')
  })

  it('Shift+Enter no manda', async () => {
    await montar()
    await escribir('una línea')
    await campo().trigger('keydown', { key: 'Enter', shiftKey: true })
    await flushPromises()
    expect(api.executeMensaje).not.toHaveBeenCalled()
    expect(textoBarra.value).toBe('una línea')
  })

  it('con pregunta pendiente no manda: el texto queda, avisa y pulsa la tarjeta', async () => {
    await tablero(ag('p1', 's1', { status: 'blocked', title: 'Mocks de Produbanco' }), ag('p2', 's2'))
    await montar()
    cambiarDestino('s1')
    await escribir('hacé esto')
    const antes = pulsarTarjeta.value?.n ?? 0
    await campo().trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(api.executeMensaje).not.toHaveBeenCalled()
    expect((campo().element as HTMLTextAreaElement).value).toBe('hacé esto')
    expect(pulsarTarjeta.value).toEqual({ sid: 's1', n: antes + 1 })
    expect(w!.get('[role="status"]').text()).toContain('Esta sesión te está preguntando algo')
  })

  it('un error queda en el toast hasta cerrarlo y el texto vuelve al campo', async () => {
    vi.useFakeTimers()
    try {
      api.executeMensaje.mockRejectedValue(new Error('se cayó'))
      await montar()
      await escribir('hola')
      await campo().trigger('keydown', { key: 'Enter' })
      await flushPromises()
      const toast = w!.get('[role="alert"] .toast')
      expect(toast.classes()).toContain('error')
      expect(textoBarra.value).toBe('hola')
      vi.advanceTimersByTime(10_000)
      await nextTick()
      expect(w!.find('[role="alert"] .toast').exists()).toBe(true)
      await w!.get('[role="alert"] button').trigger('click')
      await nextTick()
      expect(w!.find('.toast').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('el de éxito se va solo a los TOAST_MS', async () => {
    vi.useFakeTimers()
    try {
      await montar()
      await escribir('hola')
      await campo().trigger('keydown', { key: 'Enter' })
      await flushPromises()
      expect(w!.find('[role="status"] .toast').exists()).toBe(true)
      vi.advanceTimersByTime(2200)
      await flushPromises()
      expect(w!.find('.toast').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Esc con texto saca el foco; con el campo vacío cierra el panel', async () => {
    await montar()
    await escribir('algo')
    ;(campo().element as HTMLTextAreaElement).focus()
    await campo().trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).not.toBe(campo().element)
    expect(modo.value).toBe('panel')
    await escribir('')
    await campo().trigger('keydown', { key: 'Escape' })
    expect(modo.value).toBe('cerrado')
  })

  it('el chip abre un menú hacia arriba; flechas y Enter eligen el destino', async () => {
    await montar()
    await w!.get('button.chip').trigger('click')
    const menu = w!.get('[role="listbox"]')
    expect(menu.findAll('[role="option"]').map((o) => o.text())).toEqual(['Mocks de Produbanco', 'Sesión s2'])
    await menu.trigger('keydown', { key: 'ArrowDown' })
    await menu.trigger('keydown', { key: 'Enter' })
    await nextTick()
    expect(destino.value).toBe('s2')
    expect(w!.find('[role="listbox"]').exists()).toBe(false)
    expect(w!.get('button.chip').text()).toBe('Sesión s2')
  })

  it('sin conexión queda deshabilitada', async () => {
    await montar({ sinConexion: true })
    expect(campo().attributes('disabled')).toBeDefined()
    expect(w!.get('button.chip').attributes('disabled')).toBeDefined()
  })

  it('enfocarBarra pone el cursor en el campo', async () => {
    await montar()
    enfocarBarra.value++
    await flushPromises()
    expect(document.activeElement).toBe(campo().element)
  })

  it('al abrir el panel pide el destino', async () => {
    modo.value = 'cerrado'
    await montar()
    api.getDestinoNotch.mockClear()
    modo.value = 'panel'
    await flushPromises()
    expect(api.getDestinoNotch).toHaveBeenCalledTimes(1)
  })
})

const getClientRectsOriginal = Element.prototype.getClientRects
afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
})
