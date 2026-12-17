// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import src from './TrabajandoIndicador.vue?raw'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IndexedItem } from '../lib/transcript'

const { default: TrabajandoIndicador } = await import('./TrabajandoIndicador.vue')

const T0 = Date.parse('2026-12-12T10:00:00Z')
const items: IndexedItem[] = [
  { kind: 'user', text: 'dale', name: '', summary: '', ts: new Date(T0).toISOString(), idx: 1 },
  { kind: 'tool', text: '', name: 'Bash', summary: 'npm test', ts: '', idx: 2 },
]

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0 + 102_000)
})
afterEach(() => vi.useRealTimers())

const stubs = {}

describe('TrabajandoIndicador', () => {
  it('dice qué hace y hace cuánto, con el reloj andando', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items, sessionId: 's1' }, ...stubs })
    expect(w.text()).toContain('Trabajando')
    expect(w.text()).toContain('Corrió npm test')
    expect(w.find('.w-time').text()).toBe('1:42')
    vi.advanceTimersByTime(3_000)
    await nextTick()
    expect(w.find('.w-time').text()).toBe('1:45')
  })

  it('cuenta desde el inicio del turno que da el servidor, aunque el último mensaje de Ando sea viejo', () => {
    const viejo: IndexedItem[] = [{ ...items[0], ts: new Date(T0 - 3 * 3600_000).toISOString() }, items[1]]
    const w = mount(TrabajandoIndicador, { props: { working: true, items: viejo, sessionId: 's1', turnoTs: new Date(T0).toISOString() }, ...stubs })
    expect(w.find('.w-time').text()).toBe('1:42')
  })

  it('el lector de pantalla oye solo Trabajando o Terminó; herramienta y tiempo van ocultos', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items, sessionId: 's1' }, ...stubs })
    expect(w.find('[role="status"]').text()).toBe('Trabajando')
    expect(w.find('.w-tool').attributes('aria-hidden')).toBe('true')
    expect(w.find('.w-time').attributes('aria-hidden')).toBe('true')
    vi.setSystemTime(T0 + 134_000)
    await w.setProps({ working: false })
    expect(w.find('[role="status"]').text()).toBe('Terminó')
  })

  it('al terminar queda quieta con lo que tardó', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items, sessionId: 's1' }, ...stubs })
    vi.setSystemTime(T0 + 134_000)
    await w.setProps({ working: false })
    expect(w.text()).toContain('Trabajó 2 m 14 s')
    expect(w.find('.w-time').exists()).toBe(false)
    vi.advanceTimersByTime(10_000)
    await nextTick()
    expect(w.text()).toContain('Trabajó 2 m 14 s')
  })

  it('si la sesión cambia no arrastra el tiempo de la anterior', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items, sessionId: 's1' }, ...stubs })
    await w.setProps({ working: false })
    await w.setProps({ sessionId: 's2' })
    expect(w.find('.working').exists()).toBe(false)
  })

  it('la palabra respira con opacidad, sin recuadro detrás, y se apaga en modo suave; sin puntos animados por content', () => {
    expect(src).not.toContain('sk-sweep')
    expect(src).toMatch(/\.w-word\.respira\s*\{[^}]*animation:\s*respira/)
    expect(src).toMatch(/@keyframes respira\s*\{[^}]*opacity/)
    expect(src).toMatch(/data-motion='soft'\][^{]*\.respira/)
    expect(src).not.toMatch(/content:\s*'\.'/)
    expect(src).toContain('tabular-nums')
  })

  it('mientras el chat no cargó no muestra el reloj', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items: [], sessionId: 's1', cargado: false }, ...stubs })
    expect(w.find('.w-time').exists()).toBe(false)
    await w.setProps({ cargado: true, items })
    expect(w.find('.w-time').text()).toBe('1:42')
  })

  it('el mensaje recién enviado reinicia el reloj aunque el turno del servidor sea viejo', () => {
    const w = mount(TrabajandoIndicador, {
      props: { working: true, items, sessionId: 's1', turnoTs: new Date(T0 - 600_000).toISOString(), enviadoTs: new Date(T0 + 100_000).toISOString() },
      ...stubs,
    })
    expect(w.find('.w-time').text()).toBe('0:02')
  })

  it('tras esperar un permiso, cuenta desde que retomó y no desde el último mensaje', async () => {
    const viejo: IndexedItem[] = [{ ...items[0], ts: new Date(T0 - 3 * 3600_000).toISOString() }, items[1]]
    const w = mount(TrabajandoIndicador, { props: { working: false, items: viejo, sessionId: 's1', estado: 'blocked' }, ...stubs })
    await w.setProps({ working: true, estado: 'working' })
    expect(w.find('.w-time').text()).toBe('0:00')
    vi.advanceTimersByTime(5_000)
    await nextTick()
    expect(w.find('.w-time').text()).toBe('0:05')
  })

  it('si se aprobó desde acá antes de abrir el chat, cuenta desde la aprobación', () => {
    const viejo: IndexedItem[] = [{ ...items[0], ts: new Date(T0 - 3 * 3600_000).toISOString() }, items[1]]
    const w = mount(TrabajandoIndicador, { props: { working: true, items: viejo, sessionId: 's1', retomadoMs: T0 }, ...stubs })
    expect(w.find('.w-time').text()).toBe('1:42')
  })

  it('si el turno se frena esperando respuesta no dice Trabajó ni anuncia Terminó', async () => {
    const w = mount(TrabajandoIndicador, { props: { working: true, items, sessionId: 's1', estado: 'working' }, ...stubs })
    await w.setProps({ working: false, estado: 'blocked' })
    expect(w.text()).not.toContain('Trabajó')
    expect(w.text()).not.toContain('Terminó')
    await w.setProps({ working: true, estado: 'working' })
    vi.setSystemTime(T0 + 134_000)
    await w.setProps({ working: false, estado: 'idle' })
    expect(w.text()).toContain('Trabajó 2 m 14 s')
  })
})
