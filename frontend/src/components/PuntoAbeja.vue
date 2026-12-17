<script setup lang="ts">
import type { EstadoAbeja } from '../lib/abejas'

/** Una abeja: un punto chico del color de su estado que respira y tiembla apenas mientras trabaja. Sesión: con aro. */
withDefaults(defineProps<{ estado: EstadoAbeja; sesion?: boolean; demora?: number }>(), { sesion: false, demora: 0 })
</script>

<template>
  <span class="pto" :class="{ larga: sesion }" :data-e="estado" :style="{ '--d': `${demora}s` }" aria-hidden="true"><span class="zum"><i /></span></span>
</template>

<style scoped>
.pto {
  --c: var(--st-idle);
  width: 14px;
  height: 14px;
  display: grid;
  place-items: center;
}
.zum {
  display: grid;
  place-items: center;
}
.pto i {
  width: 6px;
  height: 6px;
  border-radius: var(--r-circulo);
  background: var(--c);
}
.pto.larga i {
  width: 5px;
  height: 5px;
  outline: 1.5px solid var(--c);
  outline-offset: 2px;
}
.pto[data-e='trabajando'] { --c: var(--st-working); }
.pto[data-e='necesita'] { --c: var(--st-blocked); }
.pto[data-e='trabada'],
.pto[data-e='fallo'] { --c: var(--danger); }
.pto[data-e='volvio'] { --c: var(--st-done); }
.pto[data-e='trabajando'] .zum { animation: zumbido 2.6s ease-in-out infinite; animation-delay: var(--d, 0s); }
.pto[data-e='trabajando'] i { animation: respira 1.4s ease-in-out infinite alternate; animation-delay: var(--d, 0s); }
.pto[data-e='fallo'] .zum,
.pto[data-e='trabada'] .zum { animation: sacudida 420ms var(--mov-entra) 1; }
@keyframes zumbido {
  0%, 100% { transform: translate(0, 0); }
  25% { transform: translate(1px, -1.5px); }
  50% { transform: translate(0, -2px); }
  75% { transform: translate(-1px, -1px); }
}
@keyframes respira {
  from { transform: scale(1); opacity: 1; }
  to { transform: scale(1.35); opacity: 0.7; }
}
@keyframes sacudida {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-2px); }
  55% { transform: translateX(2px); }
  80% { transform: translateX(-1px); }
}
@media (prefers-reduced-motion: reduce) {
  .pto .zum,
  .pto i { animation: none; }
}
:root[data-motion='soft'] .pto .zum,
:root[data-motion='soft'] .pto i { animation: none; }
</style>
