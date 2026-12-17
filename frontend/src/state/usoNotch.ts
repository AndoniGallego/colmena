import { watch } from 'vue'
import { modo } from './notchEstado'
import { registrarUso, vaciarUso } from './usoRegistro'

let iniciado = false
/** Cuenta cuántas veces se abre el panel del notch y cuántos avisos asoman; el notch tiene su propia ventana. */
export function initUsoNotch() {
  if (iniciado) return
  iniciado = true
  watch(modo, (m) => (m === 'panel' || m === 'aviso') && registrarUso('notch', m))
  window.addEventListener('pagehide', vaciarUso)
}
