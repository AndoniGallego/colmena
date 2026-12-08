import { ref } from 'vue'
import type { ItemIndice, ItemPapelera } from '../api/indiceApi'
import { t } from '../i18n'

/** Textos de la papelera de Cambios y la confirmación de dos pasos de Descartar. */

export type { ItemPapelera }

const nombre = (p: string) => p.split('/').pop() || p

export function textoDescarte(items: ItemIndice[]): string {
  if (items.length !== 1) return t('cambios.lib.descarteArchivos', { n: items.length })
  const [it] = items
  const n = it.hunks?.length ?? 0
  if (!n) return t('cambios.lib.descarteUno', { nombre: nombre(it.path) })
  return t('cambios.lib.descartePartes', { n, nombre: nombre(it.path) }, n)
}

export function tituloEntrada(e: { rutas: string[]; items: ItemPapelera[] }): string {
  if (!e.rutas.length) return t('cambios.lib.sinArchivos')
  if (e.rutas.length > 1) return t('cambios.lib.yMas', { ruta: e.rutas[0], n: e.rutas.length - 1 })
  const n = e.items.find((i) => i.path === e.rutas[0])?.hunks ?? 0
  if (!n) return e.rutas[0]
  return t('cambios.lib.partesDe', { n, ruta: e.rutas[0] }, n)
}

/** `ts` en segundos (como lo guarda el servidor), `ahora` en milisegundos. */
export function cuandoFue(ts: number, ahora: number): string {
  const s = Math.max(0, ahora / 1000 - ts)
  if (s < 60) return t('cambios.lib.recien')
  if (s < 3600) return t('cambios.lib.haceMin', { n: Math.floor(s / 60) })
  if (s < 86400) return t('cambios.lib.haceH', { n: Math.floor(s / 3600) })
  const d = Math.floor(s / 86400)
  return t('cambios.lib.haceDias', { n: d }, d)
}

/** Primer toque arma (por clave), el segundo confirma. Se desarma solo al rato o con `cancelar`. */
export function dosPasos(ms = 4000) {
  const armado = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  function cancelar() {
    clearTimeout(timer)
    armado.value = ''
  }
  function tocar(clave: string): boolean {
    if (armado.value === clave) {
      cancelar()
      return true
    }
    clearTimeout(timer)
    armado.value = clave
    timer = setTimeout(() => (armado.value = ''), ms)
    return false
  }
  return { armado, tocar, cancelar }
}
