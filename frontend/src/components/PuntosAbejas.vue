<script setup lang="ts">
import { computed } from 'vue'
import { volvieronBien, type Abeja, type EstadoAbeja } from '../lib/abejas'
import PuntoAbeja from './PuntoAbeja.vue'

/**
 * El enjambre: un punto por abeja viva (trabaja o te necesita). Las que vuelven suben y se apagan; las que quedan se
 * corren a su lugar. Todo por transform y opacity.
 */
const props = withDefaults(defineProps<{ abejas: readonly Abeja[]; max?: number }>(), { max: 8 })

const PASO = 11
// La que falló ya volvió: su punto sube y se apaga como las demás (la fila lo dice en rojo).
const VIVAS: ReadonlySet<EstadoAbeja> = new Set(['trabajando', 'necesita', 'trabada'])

const puntos = computed(() => {
  const lista = props.abejas.flatMap((a) =>
    Array.from({ length: Math.max(1, Math.min(a.cantidad, props.max)) }, (_, i) => ({ id: i ? `${a.id}#${i}` : a.id, estado: a.estado, sesion: a.tipo === 'sesion' })),
  )
  let k = 0
  return lista.map((p, i) => {
    const viva = VIVAS.has(p.estado) && k < props.max
    const x = viva ? k++ * PASO : Math.max(0, k - 1) * PASO
    return { ...p, viva, x, demora: Math.round(((i * 0.37) % 2.6) * 100) / 100 }
  })
})
const vivas = computed(() => puntos.value.filter((p) => p.viva).length)
const listo = computed(() => vivas.value === 0 && volvieronBien(props.abejas))
const ancho = computed(() => Math.max(vivas.value, 1) * PASO + 3)
</script>

<template>
  <span class="enj" :style="{ '--w': `${ancho}px` }" aria-hidden="true">
    <span v-for="p in puntos" :key="p.id" class="lugar" :class="{ fuera: !p.viva }" :style="{ '--tx': `${p.x}px` }">
      <PuntoAbeja :estado="p.estado" :sesion="p.sesion" :demora="p.demora" />
    </span>
    <span class="listo" :class="{ on: listo }" />
  </span>
</template>

<style scoped>
.enj {
  position: relative;
  flex: none;
  width: var(--w, 14px);
  height: 20px;
}
.lugar {
  position: absolute;
  left: 0;
  top: 3px;
  transform: translateX(var(--tx, 0px));
  transition: transform var(--dur-4) var(--mov-entra), opacity 380ms var(--mov-entra);
}
.lugar.fuera {
  opacity: 0;
  transform: translateX(var(--tx, 0px)) translateY(-9px) scale(0.4);
}
.listo {
  position: absolute;
  left: 2px;
  top: 6px;
  width: 8px;
  height: 8px;
  border-radius: var(--r-circulo);
  background: var(--st-done);
  opacity: 0;
  transform: scale(0.4);
  transition: transform var(--dur-3) var(--mov-entra), opacity var(--dur-3);
}
.listo.on {
  opacity: 1;
  transform: none;
}
@media (prefers-reduced-motion: reduce) {
  .lugar,
  .listo { transition: none; }
}
:root[data-motion='soft'] .lugar,
:root[data-motion='soft'] .listo { transition: none; }
</style>
