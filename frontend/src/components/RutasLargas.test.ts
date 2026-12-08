import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(`src/components/${f}`, 'utf8')

describe('rutas largas recortadas con el texto completo en title', () => {
  it('TerminalRow: .cwd', () => {
    expect(leer('TerminalRow.vue')).toMatch(/class="cwd mono"[^>]*:title="terminal\.cwd"[^>]*>\{\{ recortarRuta\(terminal\.cwd, \d+\) \}\}/)
  })
  it('TerminalViewer: .where', () => {
    expect(leer('TerminalViewer.vue')).toMatch(/class="where"[^>]*:title="[^"]+"[^>]*>\{\{[^}]*recortarRuta\(view\.cwd/)
  })
  it('CambiosCabecera: la rama', () => {
    expect(leer('CambiosCabecera.vue')).toMatch(/class="rama mono" :title="data\.rama">\{\{ recortarRuta\(data\.rama/)
  })
  it('SessionChatView: fila where', () => {
    expect(leer('SessionChatView.vue')).toMatch(/class="where-row" :title="where">\{\{ recortarRuta\(where, \d+\) \}\}/)
  })
})
