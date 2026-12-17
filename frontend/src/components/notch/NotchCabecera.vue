<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../../i18n'
import { LADO_COLMENA, lugarXY } from '../../lib/enjambreMotor'
import { anillosDeSalida } from '../../lib/notchAcciones'
import { gsap, isSoft } from '../../motion'

/**
 * Las acciones del panel abierto: Colmena en la esquina izquierda, Meet (Reunión) en la derecha. Pedido de
 * Ando: salen de adentro de una celda de la colmena, como si los escupiera, y al cerrar vuelven a entrar. Cada botón
 * dice de qué lugar de la colmena sale (`data-anillo`).
 */
const props = defineProps<{ reunionDisponible: boolean; ocupados?: readonly number[] }>()
/** Cada botón sale de una celda que existe (si la suya está vacía, de una ocupada de su lado; sin sesiones, del centro). */
const salida = computed(() => anillosDeSalida(['colmena', 'meet'], props.ocupados ?? [0, 1, 2, 3, 4, 5]))
const emit = defineEmits<{ 'abrir-reunion': []; 'abrir-colmena': []; suelta: [lugar: number] }>()

const raiz = ref<HTMLElement | null>(null)
/** El nodo, guardado al montar: al desmontar la ref ya puede estar en null y el nodo sigue en pantalla 150 ms. */
let nodo: HTMLElement | null = null

/** Cuánto hay que correr cada botón para que su centro quede en el centro de su anillo. */
function desplazamientos(): { el: HTMLElement; lugar: number; x: number; y: number }[] {
  const marca = nodo?.closest('.pill')?.querySelector<HTMLElement>('.mark-wrap')
  if (!nodo || !marca) return []
  const m = marca.getBoundingClientRect()
  // La colmena se escala con su hueco (36 cerrada, 54 abierta).
  const k = m.width ? m.width / LADO_COLMENA : 1
  return [...nodo.querySelectorAll<HTMLElement>('button[data-anillo]')].map((el) => {
    const b = el.getBoundingClientRect()
    const lugar = Number(el.dataset.anillo)
    const l = lugarXY(lugar)
    return { el, lugar, x: m.left + l.x * k - (b.left + b.width / 2), y: m.top + l.y * k - (b.top + b.height / 2) }
  })
}

onMounted(() => {
  nodo = raiz.value
  if (isSoft()) return
  desplazamientos().forEach(({ el, lugar, x, y }, n) => {
    gsap.fromTo(
      el,
      { x, y, scale: 0.2, opacity: 0 },
      { x: 0, y: 0, scale: 1, opacity: 1, duration: 0.55, delay: 0.18 + n * 0.07, ease: 'back.out(1.7)', clearProps: 'transform,opacity',
        // El anillo late cuando lo suelta.
        onStart: () => emit('suelta', lugar) },
    )
  })
})

onBeforeUnmount(() => {
  if (isSoft()) return
  // La salida del Transition deja el nodo 150 ms: alcanza para que vuelvan a entrar a su anillo.
  for (const { el, x, y } of desplazamientos()) gsap.to(el, { x, y, scale: 0.2, opacity: 0, duration: 0.15, ease: 'power2.in' })
})
</script>

<template>
  <div ref="raiz" class="cabecera">
    <button
      type="button"
      class="icono notch-toque"
      data-abrir-colmena
      :data-anillo="salida.colmena"
      :aria-label="t('notch.panel.abrirColmena')"
      :title="t('notch.panel.abrirColmena')"
      @click="emit('abrir-colmena')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
        <path d="M3.5 9h17" />
      </svg>
    </button>
    <span class="hueco" />
    <button
      v-if="reunionDisponible"
      type="button"
      class="icono notch-toque"
      data-reunion
      :data-anillo="salida.meet"
      :aria-label="t('notch.panel.reunion')"
      :title="t('notch.panel.reunion')"
      @click="emit('abrir-reunion')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
        <path d="M15.5 10.5 21 7.5v9l-5.5-3" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
/* Encima de la cara (absoluta): las acciones a la altura del centro de la colmena. La fila no captura toques:
   tocarla fuera de los íconos sigue siendo la cara, que cierra el panel. */
.cabecera {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding-top: 17px;
  pointer-events: none;
}
.hueco {
  flex: 1;
}
.icono {
  pointer-events: auto;
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: var(--r-circulo);
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  touch-action: manipulation;
  transition:
    background-color 150ms ease-out,
    color 150ms ease-out,
    scale 150ms ease-out;
}
/* Sin aro ni fondo: son herramientas, no lo que manda. El fondo aparece con el puntero; se tocan en 44 px. */
.icono {
  position: relative;
}
.icono::before {
  content: '';
  position: absolute;
  inset: -2px;
  border-radius: var(--r-circulo);
}
.icono:active {
  scale: 0.96;
}
.icono:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .icono:hover {
    background: var(--surface-hover);
    color: var(--text);
  }
}
.icono svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
