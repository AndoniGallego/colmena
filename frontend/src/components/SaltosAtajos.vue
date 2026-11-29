<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { coincide } from '../lib/teclas'
import { direccionDeSalto, proximaQueEspera, sesionDeTarjeta, sesionNDeLaAbierta, tarjetaDeSesion } from '../lib/saltos'
import { desktop } from '../lib/viewport'
import { capturandoAtajo, comboDe } from '../state/atajosEstado'
import { ordenPestanasGuardado } from '../state/ordenTablero'
import { numerosDeSalto, type NumerosDeSalto, ocultarNumerosDeSalto, type SaltoElegido, tarjetasVisibles } from '../state/saltos'
import { saltarA } from '../state/saltoApertura'
import { openSessionId } from '../state/session'

/** Espera antes de mostrar los números: Alt+Tab y compañía no tienen que hacerlos parpadear. */
const ESPERA_ALT_MS = 250
let espera: ReturnType<typeof setTimeout> | undefined

const punteroFino = () => !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches

function cancelarEspera() {
  clearTimeout(espera)
  espera = undefined
}

function ocultar() {
  cancelarEspera()
  ocultarNumerosDeSalto()
}

function modoDeNumeros(shift: boolean): NumerosDeSalto {
  return !shift && tarjetaDeSesion(tarjetasVisibles.value, openSessionId.value) ? 'sesiones' : 'tarjetas'
}

let shiftApretado = false

/** Con los números ya visibles, Shift los cambia al instante, sin esperar de nuevo. */
function actualizarModo(e: KeyboardEvent) {
  shiftApretado = e.shiftKey
  if (numerosDeSalto.value !== 'nada') numerosDeSalto.value = modoDeNumeros(shiftApretado)
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Alt') {
    shiftApretado = e.shiftKey
    if (!e.repeat && !espera && numerosDeSalto.value === 'nada' && desktop.value && punteroFino())
      espera = setTimeout(() => {
        espera = undefined
        numerosDeSalto.value = modoDeNumeros(shiftApretado)
      }, ESPERA_ALT_MS)
    return
  }
  if (e.key === 'Shift') {
    if (e.altKey) actualizarModo(e)
    return
  }
  cancelarEspera()
  if (capturandoAtajo.value) return
  let destino: string | null = null
  let elegido: SaltoElegido | undefined
  if (coincide(e, comboDe('proxima-espera'))) destino = proximaQueEspera(tarjetasVisibles.value, openSessionId.value)
  else {
    // e.code y no e.key: en Mac, Alt+dígito cambia la tecla.
    const tarjeta = /^Digit([1-9])$/.exec(e.code ?? '')
    if (tarjeta && e.altKey && !e.ctrlKey && !e.metaKey) {
      const n = Number(tarjeta[1])
      const sesion = e.shiftKey
        ? undefined
        : sesionNDeLaAbierta(tarjetasVisibles.value, openSessionId.value, n, ordenPestanasGuardado.value)
      destino = sesion === undefined ? sesionDeTarjeta(tarjetasVisibles.value, n) : sesion
      elegido = { modo: sesion === undefined ? 'tarjetas' : 'sesiones', n }
    }
  }
  if (!destino) return
  e.preventDefault()
  // Que la terminal no reciba además la tecla.
  e.stopPropagation()
  saltarA(destino, direccionDeSalto(tarjetasVisibles.value, ordenPestanasGuardado.value, openSessionId.value, destino), elegido)
}

function onKeyUp(e: KeyboardEvent) {
  if (e.key === 'Alt') ocultar()
  else if (e.key === 'Shift') actualizarModo(e)
}

function onVisibilidad() {
  if (document.visibilityState === 'hidden') ocultar()
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', ocultar)
  document.addEventListener('visibilitychange', onVisibilidad)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('keyup', onKeyUp, true)
  window.removeEventListener('blur', ocultar)
  document.removeEventListener('visibilitychange', onVisibilidad)
  ocultar()
})
</script>

<template>
  <span hidden />
</template>
