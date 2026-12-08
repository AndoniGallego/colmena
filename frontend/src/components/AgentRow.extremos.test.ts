import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync('src/components/AgentRow.vue', 'utf8')
const regla = (sel: string) => new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(src)?.[1] ?? ''

describe('AgentRow con datos extremos', () => {
  it('.when no se parte en dos líneas', () => {
    expect(regla('.when')).toMatch(/white-space:\s*nowrap/)
  })
})
