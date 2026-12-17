import { watch } from 'vue'
import type { NombreVista } from '../lib/usoVistas'
import { registrarUso, vaciarUso } from './usoRegistro'
import { kitOpen } from './kit'
import { entornosOpen } from './entornos'
import { tareasOpen } from './tareas'
import { mrsVisible } from './mrs'
import { libVisible } from './biblioteca'
import { paleta } from './buscador'
import { openSessionId } from './session'
import { cambios } from './cambios'
import { dz } from './despertadores'
import { lm } from './limpieza'

let iniciado = false
/** Una sola vez desde App.vue: mira los interruptores de cada pantalla y cuenta cuando se abren. */
export function initUsoVistas() {
  if (iniciado) return
  iniciado = true
  const alAbrir = (fuente: () => unknown, nombre: NombreVista) =>
    watch(fuente, (abierto) => abierto && registrarUso(nombre))
  alAbrir(() => kitOpen.value, 'kit')
  alAbrir(() => entornosOpen.value, 'entornos')
  alAbrir(() => tareasOpen.value, 'tareas')
  alAbrir(() => mrsVisible.value, 'mrs')
  alAbrir(() => libVisible.value, 'biblioteca')
  alAbrir(() => paleta.value, 'ctrlk')
  alAbrir(() => openSessionId.value, 'chat')
  alAbrir(() => cambios.sid, 'cambios')
  alAbrir(() => dz.open, 'despertador')
  alAbrir(() => lm.open, 'limpieza')
  const vaciar = vaciarUso
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && vaciar())
  window.addEventListener('pagehide', vaciar)
}
