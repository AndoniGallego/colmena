<script setup lang="ts">
import { t } from '../../i18n'
import { ref, watch } from 'vue'
import { debeLatir } from '../../lib/notchReunionVentana'
import { gsap, isSoft, useGsap } from '../../motion'

/**
 * Pastilla de la ventana Reunión guardada en el notch: Escuchando, y cuántas preguntas o pedidos llegaron.
 * Es una puerta giratoria: el frente es el botón REUNIÓN por donde entra la abejita; el dorso, la pastilla.
 */
const props = withDefaults(defineProps<{ nuevas: number; cara?: 'frente' | 'dorso' }>(), { cara: 'dorso' })
/** Manda el centro de la pastilla (px CSS de la ventana del notch): de ahí sale la abejita. */
const emit = defineEmits<{ abrir: [punto: [number, number]] }>()

function tocar(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  emit('abrir', [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)])
}

const { run } = useGsap()
const cuenta = ref<HTMLElement | null>(null)

// El mismo latido que la marca del notch al guardar una nota (latirMarca de NotchApp).
watch(
  () => props.nuevas,
  (ahora, antes) => {
    if (!debeLatir(antes ?? 0, ahora, isSoft())) return
    run(() => {
      if (!cuenta.value) return
      gsap.killTweensOf(cuenta.value)
      gsap.fromTo(
        cuenta.value,
        { scale: 1 },
        { scale: 1.12, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.out', clearProps: 'transform' },
      )
    })
  },
  { flush: 'post' },
)
</script>

<template>
  <button
    type="button"
    class="chip-reunion"
    :class="{ llegando: cara === 'frente' }"
    :aria-label="nuevas > 0 ? t('notch.reunion.chip.volverNuevas', { n: nuevas }) : t('notch.reunion.chip.volver')"
    :title="t('notch.reunion.chip.volver')"
    @click="tocar"
  >
    <span class="puerta" :class="{ 'en-dorso': cara === 'dorso' }">
      <span class="cara frente" aria-hidden="true">
        <svg class="entrada" viewBox="0 0 10 10" width="9" height="9"><polygon points="5,0.5 9,2.75 9,7.25 5,9.5 1,7.25 1,2.75" /></svg>
        <span class="rotulo">{{ t('notch.reunion.titulo') }}</span>
      </span>
      <span class="cara dorso">
        <span class="escucha loop" aria-hidden="true" />
        <span class="rotulo">{{ t('notch.reunion.titulo') }}</span>
        <b v-if="nuevas > 0" ref="cuenta" class="cuenta">{{ nuevas }}</b>
      </span>
    </span>
  </button>
</template>

<style scoped>
.chip-reunion {
  display: inline-flex;
  height: 26px;
  /* Va al borde derecho de la cara del notch: el margen le da el mismo aire que el botón tiene a la izquierda. */
  margin-right: 8px;
  padding: 0;
  border: 0;
  border-radius: var(--r-pill);
  background: none;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  perspective: 240px;
  transition:
    color 120ms ease-out,
    scale 150ms var(--ease-out);
}
/* Las dos caras se apilan en la misma celda: la puerta mide lo que la más ancha. */
.puerta {
  display: grid;
  transform-style: preserve-3d;
  transition: transform 320ms var(--ease-out);
}
.puerta.en-dorso {
  transform: rotateY(180deg);
}
.cara {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  backface-visibility: hidden;
  transition: background-color 120ms ease-out;
}
.dorso {
  transform: rotateY(180deg);
}
.entrada {
  flex: none;
  fill: var(--accent);
}
/* Mientras la abejita entra por el frente, el botón no se toca. */
.chip-reunion.llegando {
  pointer-events: none;
}
.chip-reunion:active {
  scale: var(--press-scale);
}
.chip-reunion:focus-visible {
  outline: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
  outline-offset: -1px;
  box-shadow: var(--sombra-borde-accent-18);
}
@media (hover: hover) and (pointer: fine) {
  .chip-reunion:hover {
    color: var(--text);
  }
  .chip-reunion:hover .cara {
    background: color-mix(in srgb, var(--text) 9%, transparent);
  }
}
.escucha {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: var(--r-circulo);
  background: var(--miel);
  box-shadow: var(--sombra-foco-miel);
  animation: escucha-late 1.8s ease-in-out infinite;
}
@keyframes escucha-late {
  50% {
    opacity: 0.45;
  }
}
.rotulo {
  font: 600 var(--t-2xs) var(--font-mono);
  letter-spacing: 0.01em;
}
.cuenta {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  box-sizing: border-box;
  border-radius: var(--r-pill);
  background: var(--miel);
  color: var(--accent-ink);
  font: 700 10px/18px var(--font-mono);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .escucha {
    animation: none;
  }
  .chip-reunion,
  .puerta {
    transition: none;
  }
}
</style>
