<script setup lang="ts">
import type { SesionNotch } from '../../lib/notchCeldas'
import NotchHoy from './NotchHoy.vue'
import NotchTeToca from './NotchTeToca.vue'
import NotchTrabajando from './NotchTrabajando.vue'

/**
 * El panel abierto (spec 5): Te toca · Trabajando · Hoy. La cabecera va en la fila de la cara de la pastilla (una
 * sola fila arriba, decisión de Ando en T13) y la barra de escribir, fija en el slot `pie` de `NotchPill`, fuera de lo
 * que scrollea. Las secciones vacías no se dibujan (salvo Hoy); Te toca decide sola si se ve, para que la última
 * tarjeta respondida siga montada mientras dice "Enviado ✓" y sale.
 */
withDefaults(
  defineProps<{ sesiones: SesionNotch[]; now: number; sinConexion?: boolean }>(),
  { sinConexion: false },
)
const emit = defineEmits<{ 'abrir-sesion': [sid: string] }>()
</script>

<template>
  <div class="panel" :class="{ 'sin-conexion': sinConexion }">
    <NotchTeToca :sesiones="sesiones" :now="now" @abrir-sesion="emit('abrir-sesion', $event)" />
    <NotchTrabajando :sesiones="sesiones" :now="now" @abrir-sesion="emit('abrir-sesion', $event)" />
    <NotchHoy />
  </div>
</template>

<style scoped>
.panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  transition: opacity 150ms ease-out;
}
/* Sin conexión con la notebook: lo último conocido, atenuado (la barra se apaga aparte). */
.panel.sin-conexion {
  opacity: 0.55;
}
</style>
