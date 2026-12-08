import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { textoSuelto } from './textoSuelto'

declare const process: { env: Record<string, string | undefined> }

// Regenera pendientes.ts: I18N_LISTAR=1 npx vitest run src/i18n/listarPendientes.test.ts
const fuentes = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

it.skipIf(!process.env.I18N_LISTAR)('regenera la lista de pendientes', () => {
  const lista = Object.entries(fuentes)
    .filter(([, src]) => textoSuelto(src).length)
    .map(([f]) => `  '${f.replace(/^\.\.\//, '')}',`)
    .sort()
  const cuerpo = `/** Componentes que todavía tienen texto escrito a mano. Se achica al migrar; no se agregan archivos nuevos. */\nexport const PENDIENTES: ReadonlySet<string> = new Set([\n${lista.join('\n')}\n])\n`
  writeFileSync(new URL('./pendientes.ts', import.meta.url).pathname, cuerpo)
})
