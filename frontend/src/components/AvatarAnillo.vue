<script setup lang="ts">
// Avatar-anillo de una sesión (lista 16 px, cabecera del chat 20 px, tarjeta 28 px). Lo mueve el bucle compartido
// (lib/anillosBucle): acá solo se registra el lienzo y se avisan los cambios. Decorativo: el estado ya está en texto.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isSoft } from '../motion'
import type { EstadoAnillo } from '../lib/anillo'
import { fijarQuieto, registrarAnillo, type RegistroAvatar } from '../lib/anillosBucle'

const props = withDefaults(defineProps<{ id: string; estado: EstadoAnillo; urgente?: boolean; size?: number }>(), {
  urgente: false,
  size: 16,
})

const cv = ref<HTMLCanvasElement | null>(null)
let reg: RegistroAvatar | null = null

function registrar() {
  reg?.soltar()
  reg = cv.value ? registrarAnillo(cv.value, { id: props.id, estado: props.estado, urgente: props.urgente, px: props.size }) : null
}

watch(() => isSoft(), (v) => fijarQuieto(v), { immediate: true })
watch([() => props.estado, () => props.urgente], ([e, u]) => reg?.actualizar(e, u))
watch([() => props.id, () => props.size], registrar)

onMounted(registrar)
onBeforeUnmount(() => {
  reg?.soltar()
  reg = null
})
</script>

<template>
  <span class="avatar-anillo" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true"><canvas ref="cv" /></span>
</template>

<style scoped>
/* La caja mide lo que el avatar; el lienzo sangra afuera (margen negativo que pone el bucle) para el brillo. */
.avatar-anillo { display: inline-flex; flex: none; pointer-events: none; }
.avatar-anillo canvas { display: block; flex: none; }
</style>
