<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { t } from '../../i18n'
import { TOAST_MS } from '../../lib/notchMovimientoPanel'

export type TipoToast = 'exito' | 'aviso' | 'error'

/**
 * El aviso de la barra (5.7.8): va superpuesto encima de ella, sin mover el layout. Entra y sale con la transición
 * que le pone quien lo usa, adentro de una región `status` o `alert` que ya estaba (vacía) para que se anuncie;
 * los de éxito y los avisos se van solos a los `TOAST_MS`, los de error recién al cerrarlos.
 */
const props = defineProps<{ texto: string; tipo: TipoToast }>()
const emit = defineEmits<{ cerrar: [] }>()

let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (props.tipo !== 'error') timer = setTimeout(() => emit('cerrar'), TOAST_MS)
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="toast" :class="tipo">
    <span class="texto">{{ texto }}</span>
    <button v-if="tipo === 'error'" type="button" class="cerrar notch-toque" :aria-label="t('notch.barra.cerrarAviso')" @click="emit('cerrar')">
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>
    </button>
  </div>
</template>

<style scoped>
.toast {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  z-index: 3;
  translate: -50% 0;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 16px);
  padding: 6px 12px;
  border-radius: var(--r-pill);
  font-size: 0.74rem;
  font-weight: 600;
  line-height: 1.3;
  pointer-events: auto;
}
.texto {
  min-width: 0;
}
.exito {
  background: var(--accent-fill);
  color: var(--accent-fill-ink);
  white-space: nowrap;
  box-shadow: 0 10px 26px -12px var(--accent);
}
.exito .texto {
  overflow: hidden;
  text-overflow: ellipsis;
}
.aviso,
.error {
  background: color-mix(in srgb, var(--miel) 16%, var(--surface-2));
  color: var(--text);
  box-shadow: inset 0 0 0 1.5px var(--miel), 0 10px 30px -18px var(--miel);
  border-radius: var(--r-lg);
}
.error {
  background: color-mix(in srgb, var(--st-blocked) 16%, var(--surface-2));
  box-shadow: var(--sombra-aro-bloqueado);
}
.cerrar {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin: -2px -6px -2px 0;
  padding: 0;
  color: var(--text-2);
  background: none;
  border: 0;
  border-radius: var(--r-circulo);
}
.cerrar:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--text) 10%, transparent);
}
.cerrar svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}
</style>
