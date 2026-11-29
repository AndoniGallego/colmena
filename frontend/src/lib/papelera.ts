import { ref } from 'vue'
import type { ItemIndice, ItemPapelera } from '../api/indiceApi'

/** Textos de la papelera de Cambios y la confirmación de dos pasos de Descartar. */

export type { ItemPapelera }

const nombre = (p: string) => p.split('/').pop() || p

export function textoDescarte(items: ItemIndice[]): string {
  if (items.length !== 1) return `Descarté ${items.length} archivos`
  const [it] = items
  const n = it.hunks?.length ?? 0
  if (!n) return `Descarté ${nombre(it.path)}`
  return `Descarté ${n === 1 ? 'una parte' : `${n} partes`} de ${nombre(it.path)}`
}

export function tituloEntrada(e: { rutas: string[]; items: ItemPapelera[] }): string {
  if (!e.rutas.length) return '(sin archivos)'
  if (e.rutas.length > 1) return `${e.rutas[0]} y ${e.rutas.length - 1} más`
  const n = e.items.find((i) => i.path === e.rutas[0])?.hunks ?? 0
  if (!n) return e.rutas[0]
  return `${n === 1 ? 'Una parte' : `${n} partes`} de ${e.rutas[0]}`
}

/** `ts` en segundos (como lo guarda el servidor), `ahora` en milisegundos. */
export function cuandoFue(ts: number, ahora: number): string {
  const s = Math.max(0, ahora / 1000 - ts)
  if (s < 60) return 'recién'
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  const d = Math.floor(s / 86400)
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`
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
