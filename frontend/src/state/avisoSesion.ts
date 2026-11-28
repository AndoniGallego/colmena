import { watch } from 'vue'
import { auth } from './app'
import { reiniciarAvisosAccion } from './avisoAccion'

/** Sin sesión no se manda ningún borrado pendiente: se cancelan todos y vuelven a mostrarse. */
export function cancelarAvisosAlPerderSesion(): () => void {
  return watch(auth, (a) => {
    if (a === 'login' || a === 'forbidden') reiniciarAvisosAccion()
  })
}
