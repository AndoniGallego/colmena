import { NOMBRE_RE } from '../api/entornosApi'
import { t } from '../i18n'
import { ErrorUsuario } from './errores'
import './notchPuente'

export interface EstadoTunel {
  estado: 'abierto' | 'error'
  puertos: number[]
  error: string | null
}

export interface EstadoEntornos {
  notebook: string
  tuneles: Record<string, EstadoTunel>
}

export const soloApp = () => t('compartido.entornos.soloApp')

export interface PuenteEntornos {
  enPrograma: boolean
  estado(): Promise<EstadoEntornos>
  abrir(nombre: string, puertos: number[], principal: number, destino?: 'navegador'): Promise<EstadoTunel>
  cerrar(nombre: string): Promise<void>
  ajusteNotebook(): Promise<void>
}

function rechazoInvoke(e: unknown): ErrorUsuario {
  const msg = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)
  return new ErrorUsuario(msg)
}

export function crearPuenteEntornos(w: Window = window): PuenteEntornos {
  const invoke = w.__TAURI__?.core?.invoke
  const enPrograma = typeof invoke === 'function'

  return {
    enPrograma,
    async estado() {
      if (!enPrograma) return { notebook: '', tuneles: {} }
      try {
        return (await invoke!('entornos_estado')) as EstadoEntornos
      } catch (e) {
        throw rechazoInvoke(e)
      }
    },
    async abrir(nombre, puertos, principal, destino) {
      if (!enPrograma) throw new ErrorUsuario(soloApp())
      if (!NOMBRE_RE.test(nombre)) throw new ErrorUsuario(t('compartido.entornos.nombreInvalido'))
      try {
        return (await invoke!('entorno_abrir', destino ? { nombre, puertos, principal, destino } : { nombre, puertos, principal })) as EstadoTunel
      } catch (e) {
        throw rechazoInvoke(e)
      }
    },
    async cerrar(nombre) {
      if (!enPrograma) throw new ErrorUsuario(soloApp())
      if (!NOMBRE_RE.test(nombre)) throw new ErrorUsuario(t('compartido.entornos.nombreInvalido'))
      try {
        await invoke!('entorno_cerrar', { nombre })
      } catch (e) {
        throw rechazoInvoke(e)
      }
    },
    async ajusteNotebook() {
      if (!enPrograma) throw new ErrorUsuario(soloApp())
      try {
        await invoke!('abrir_ajuste_notebook')
      } catch (e) {
        throw rechazoInvoke(e)
      }
    },
  }
}
