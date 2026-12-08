import type { ContextoIa, EstadoIas, Ia } from '../lib/ias'
import { t } from '../i18n'
import { pedir } from './cliente'

export async function getIas(f: typeof fetch = fetch): Promise<EstadoIas> {
  return (await pedir('/api/ias', {}, { f, fallo: t('ajustes.ias.errorLeer') })).json()
}

export async function putIas(trabajos: Partial<EstadoIas['trabajos']>, f: typeof fetch = fetch): Promise<EstadoIas> {
  const res = await pedir('/api/ias', { method: 'PUT', body: JSON.stringify({ trabajos }) }, { f, fallo: t('ajustes.ias.errorGuardar') })
  return res.json()
}

/** Guarda solo los umbrales de contexto que se mandan; `null` borra uno. */
export async function putContexto(contexto: Partial<Record<Ia, ContextoIa>>, f: typeof fetch = fetch): Promise<EstadoIas> {
  const res = await pedir('/api/ias', { method: 'PUT', body: JSON.stringify({ contexto }) }, { f, fallo: t('ajustes.ias.contexto.errorGuardar') })
  return res.json()
}
