import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync(new URL('./SessionChatView.vue', import.meta.url).pathname, 'utf8')

describe('cabecera del chat en celular', () => {
  it('la pastilla compacta es solo glifo (el texto queda accesible) y deja el ancho al título', () => {
    expect(src).toMatch(/class="head-pill corto"/)
    expect(src).toMatch(/:aria-label="pill\.label"/)
    expect(src).toMatch(/\.head-pill\.corto :deep\(\.text\)\s*{[^}]*clip-path/)
    expect(src).toMatch(/\.vh-actions\)\s*{[^}]*max-width: 45%/)
  })
})
