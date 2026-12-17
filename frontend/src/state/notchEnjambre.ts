// Estado del enjambre del notch: qué sesión va en qué lugar.
import { computed, ref, watch } from 'vue'
import { abejasDelEnjambre, asignarLugares } from '../lib/enjambreLugares'
import { sesiones } from './notchEstado'

export const asignacionEnjambre = ref<(string | null)[]>([])

watch(
  sesiones,
  (s) => {
    asignacionEnjambre.value = asignarLugares(asignacionEnjambre.value, s)
  },
  { immediate: true },
)

export const abejas = computed(() => abejasDelEnjambre(asignacionEnjambre.value, sesiones.value))

export const urgente = computed(() => abejas.value.some((b) => b.urgente))
