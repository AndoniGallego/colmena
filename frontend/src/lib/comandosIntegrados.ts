import { t } from '../i18n'
import type { Opcion } from './composerPrefijos'

const NOMBRES = ['compact', 'clear', 'model', 'context', 'cost', 'memory', 'resume', 'review', 'init', 'help',
  'status', 'config', 'mcp', 'agents', 'permissions', 'doctor', 'hooks', 'add-dir', 'rewind', 'export', 'usage', 'login', 'logout'] as const

/** Los comandos fijos de Claude Code, con la descripción en el idioma de la app. */
export function comandosIntegrados(): Opcion[] {
  return NOMBRES.map((nombre) => ({ nombre, descripcion: t(`chat.composer.integrados.${nombre}`), origen: 'integrado' as const }))
}

/** Los integrados primero; un comando de la sesión con el mismo nombre no se repite. */
export function juntarComandos(remotos: readonly Opcion[]): Opcion[] {
  const fijos = comandosIntegrados()
  const vistos = new Set(fijos.map((o) => o.nombre))
  return [...fijos, ...remotos.filter((o) => !vistos.has(o.nombre))]
}
