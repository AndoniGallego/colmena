import { watch } from 'vue'
import { idioma, preferenciaIdioma, tomarPreferencia, usarIdioma } from '../i18n'
import { IDIOMAS, normalizarPreferencia, type Idioma } from '../i18n/idioma'
import { avisarIdioma } from './notchPuente'
import { CLAVES, guardarTexto, leerTexto } from './storage'

const esIdioma = (x: unknown): x is Idioma => (IDIOMAS as readonly unknown[]).includes(x)

/**
 * El idioma del notch. En automático manda la app de Windows (`idioma_leer`), no el `navigator.languages` de
 * WebView2, que sigue el idioma de la interfaz de Windows y no el de Ando. El notch viejo guardaba ese idioma como
 * elegido; la app lo borra una sola vez al arrancar (`limpiar_idioma_viejo`). Un idioma elegido se anuncia tal cual
 * (`idioma_elegido`), y volver a Automático le manda `auto`, que vuelve al de Windows. Para no arrancar un instante
 * en otro idioma se usa el último que dijo la app. Si en la ventana de Colmena se elige otro, el notch abierto lo
 * toma por el evento `storage`.
 */
export function iniciarIdiomaNotch(w: Window = window): () => void {
  const invoke = w.__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') return () => {}

  const recordado = () => {
    const i = leerTexto(CLAVES.idiomaApp)
    return esIdioma(i) ? i : null
  }
  const usarRecordado = () => {
    const i = recordado()
    if (i && preferenciaIdioma.value === 'auto') usarIdioma(i)
  }
  const preguntarALaApp = () => {
    invoke('idioma_leer')
      .then((i) => {
        if (!esIdioma(i)) return
        if (!guardarTexto(CLAVES.idiomaApp, i)) console.warn('[idioma] no pude recordar el idioma de la app')
        if (preferenciaIdioma.value === 'auto') usarIdioma(i)
      })
      .catch((e: unknown) => console.warn('[idioma] la app no dijo su idioma; sigue el del webview', e))
  }
  /** Al arrancar en automático solo se pregunta: el idioma viejo mal guardado ya lo borró la app una vez. */
  const alinearAlArrancar = () => {
    if (preferenciaIdioma.value === 'auto') preguntarALaApp()
    else avisarIdioma(preferenciaIdioma.value, w)
  }
  /** Al cambiar la preferencia: volver a Automático le pide a la app que olvide el elegido y use el de Windows. */
  const alinear = () => {
    if (preferenciaIdioma.value !== 'auto') {
      avisarIdioma(preferenciaIdioma.value, w)
      return
    }
    // Una app vieja no entiende "auto": igual se le pregunta su idioma.
    Promise.resolve()
      .then(() => invoke('idioma_elegido', { idioma: 'auto' }))
      .catch((e: unknown) => console.warn('[idioma] la app no aceptó volver al automático', e))
      .finally(preguntarALaApp)
  }

  const onStorage = (e: Event) => {
    const ev = e as StorageEvent
    if (ev.key !== CLAVES.idioma) return
    tomarPreferencia(normalizarPreferencia(ev.newValue))
    usarRecordado()
  }
  w.addEventListener('storage', onStorage)
  const parar = watch([preferenciaIdioma, idioma], ([p], [pAntes]) => {
    if (p !== pAntes) alinear()
    else if (p !== 'auto') avisarIdioma(p, w)
  })
  usarRecordado()
  alinearAlArrancar()
  return () => {
    w.removeEventListener('storage', onStorage)
    parar()
  }
}
