import type { Api, Diario, Paso } from '../api/types'
import { tx } from './tx'

export type VarianteDiario = 'normal' | 'sin-te-toca' | 'vacio' | 'fallas'

export const varianteDiario = (search: string): VarianteDiario => {
  const v = new URLSearchParams(search).get('diario')
  return v === 'sin-te-toca' || v === 'vacio' || v === 'fallas' ? v : 'normal'
}

const FUENTES_OK = () => ({
  colmena: { estado: 'ok' as const, detalle: '' },
  engram: { estado: 'ok' as const, detalle: '' },
  ramas: { estado: 'ok' as const, detalle: '' },
  mrs: { estado: 'ok' as const, detalle: '' },
  jira: { estado: 'ok' as const, detalle: '' },
})

const hoyIso = () => new Date().toISOString().slice(0, 10)

export function diarioMock(variante: VarianteDiario): Diario {
  const base: Diario = {
    dia: hoyIso(), generado: new Date().toISOString(), estado: 'listo', fuentes: FUENTES_OK(),
    hoy: [], ayer: [], hosts: ['ejemplo.atlassian.net'], redaccion: 'llm', aviso: null,
  }
  if (variante === 'vacio') return { ...base, redaccion: null }
  if (variante === 'fallas') {
    const fuentes: Diario['fuentes'] = {
      colmena: { estado: 'ok', detalle: '' },
      engram: { estado: 'cargando', detalle: '' },
      ramas: { estado: 'fallo', detalle: tx('no respondió a tiempo', 'did not answer in time') },
      mrs: { estado: 'sin_configurar', detalle: tx('sin configurar', 'not configured') },
      jira: { estado: 'cargando', detalle: '' },
    }
    return { ...base, fuentes, estado: 'armando', generado: null, redaccion: null, aviso: tx('No pude redactar el diario: lo armé con los datos tal cual', 'Could not write the diary: built it from the raw data') }
  }
  const ayer = [
    { texto: tx('Dejaste andando los reintentos del cliente de pasarela', 'You left the payment gateway retries running'), estado: tx('terminado', 'done') },
    { texto: tx('Revisaste el filtro por ingrediente', 'You reviewed the ingredient filter'), estado: tx('en revisión', 'in review') },
  ]
  const hoy: Diario['hoy'] = [
    { id: 'd1', texto: tx('PS9-97: cerrar la matriz de códigos postales', 'PS9-97: finish the postal code matrix'), tipo: 'ticket', ref: 'PS9-97', url: 'https://ejemplo.atlassian.net/browse/PS9-97' },
    { id: 'd2', texto: tx('Ticket sin host configurado', 'Ticket with no configured host'), tipo: 'ticket', ref: null },
  ]
  if (variante === 'normal') {
    hoy.unshift({ id: 'd0', texto: tx('Seguir con los reintentos del cliente de pasarela', 'Keep going with the payment gateway client retries'), tipo: 'seguir', ref: 'mock-wP-p1' })
  }
  return { ...base, hoy, ayer }
}

export function createMockDiario(variante: VarianteDiario): Pick<Api, 'getDiario' | 'refrescarDiario' | 'confirmarBuenDia' | 'getDestinoNotch'> {
  return {
    getDiario: async () => diarioMock(variante),
    refrescarDiario: async () => diarioMock(variante),
    confirmarBuenDia: async () => undefined,
    getDestinoNotch: async () => (variante === 'vacio' || variante === 'fallas' ? null : 'mock-wP-p1'),
  }
}

/** El último paso de cada sesión de ejemplo: un plan, una herramienta de cada tipo y un título pelado. */
export const pasosMock = (): Record<string, Paso> => ({
  'wC:p1': { texto: tx('Correr los tests de integración', 'Run the integration tests'), fuente: 'plan', avance: '3/5' },
  'wC:p2': { texto: 'npx vitest run src/catalogo', fuente: 'herramienta', herramienta: 'Bash' },
  'wC:p3': { texto: tx('Armar los estilos', 'Build the styles'), fuente: 'plan', avance: '2/4', falla: true },
  'wP:p2': { texto: '/home/dev/api-pagos-demo/src/webhooks/reintento.ts', fuente: 'herramienta', herramienta: 'Edit' },
  'wS:p1': { texto: 'src/plantillas/base.html', fuente: 'herramienta', herramienta: 'Read' },
  'wG:p2': { texto: tx('Pruebas de la lista de compras', 'Shopping list tests'), fuente: 'titulo' },
})
