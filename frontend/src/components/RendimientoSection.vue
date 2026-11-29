<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ApiError, type Consumo } from '../api/types'
import { getConsumo } from '../state/app'
import { textoConsumo, textoRegresion, textoVentana } from '../lib/avisoApp'
import Icon from './Icon.vue'

const datos = ref<Consumo | null>(null)
const error = ref(false)

const app = computed(() => (datos.value ? textoConsumo(datos.value.app) : 'Cargando…'))
const back = computed(() => textoConsumo(datos.value?.back ?? null))
const backVentana = computed(() => textoVentana(datos.value?.back?.ventana ?? null))
const ventanas = computed(() => {
  const a = datos.value?.app
  if (!a) return ''
  return `${a.procesos} ${a.procesos === 1 ? 'ventana' : 'ventanas'} · ${a.webview_mb} MB`
})
const aviso = computed(() => (datos.value?.regresion ? textoRegresion(datos.value.regresion) : ''))

onMounted(async () => {
  try {
    datos.value = await getConsumo()
  } catch (e) {
    // Un back sin el endpoint nuevo contesta 404: no es una falla, solo todavía no hay nada que mostrar.
    if (e instanceof ApiError && e.status === 404) datos.value = { app: null, back: null, versiones: [], regresion: null }
    else error.value = true
  }
})
</script>

<template>
  <div class="card rows">
    <p v-if="aviso" class="alerta" role="alert"><Icon name="warn" :size="14" /> {{ aviso }}</p>
    <p v-if="error" class="vacio">No pude leer el consumo.</p>
    <template v-else>
      <div class="row">
        <span class="r-txt">App de Windows<small>{{ datos?.app ? `Versión ${datos.app.version}, última medición` : 'Mide cada 10 minutos y manda el resultado.' }}</small></span>
        <span class="valor">{{ app }}</span>
      </div>
      <div v-if="datos?.app" class="row">
        <span class="r-txt">Ventanas web de la app<small>Se miden aparte: suelen ser lo que más pesa.</small></span>
        <span class="valor">{{ ventanas }}</span>
      </div>
      <div class="row">
        <span class="r-txt">Servidor de Colmena<small>Esta notebook, ahora.</small></span>
        <span class="valor">{{ back }}</span>
      </div>
      <div v-if="datos?.back" class="row">
        <span class="r-txt">Servidor, últimos 10 minutos<small>Mediana de una medición por minuto.</small></span>
        <span class="valor">{{ backVentana }}</span>
      </div>
      <div class="row col">
        <span class="r-txt">Por versión<small>Mediana de los últimos 30 días.</small></span>
        <p v-if="datos && !datos.versiones.length" class="vacio">Todavía no hay versiones medidas.</p>
        <ul v-else-if="datos" class="vers">
          <li v-for="v in datos.versiones" :key="v.version">
            <span class="ver">{{ v.version }}</span>
            <span class="num">{{ textoConsumo(v) }}</span>
            <span class="n">{{ v.muestras }} {{ v.muestras === 1 ? 'muestra' : 'muestras' }}</span>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>

<style scoped>
.card { min-width: 0; border-radius: var(--r-card); background: var(--surface); box-shadow: var(--sombra-aro); }
.rows { padding: 4px 18px 14px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 0; }
.row + .row { border-top: 1px solid var(--line); }
.row.col { flex-direction: column; align-items: stretch; gap: 12px; }
.r-txt { display: grid; gap: 3px; font-size: 14px; font-weight: 540; color: var(--text); min-width: 0; }
.r-txt small { font-size: var(--t-sm); font-weight: 400; color: var(--text-3); text-wrap: pretty; }
.valor { flex: none; font-size: 14px; font-weight: 560; color: var(--text); font-variant-numeric: tabular-nums; text-align: right; }
.vacio { margin: 0; padding: 14px 0 4px; font-size: 13px; color: var(--text-3); }
.vers { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.vers li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; font-size: 13px; font-variant-numeric: tabular-nums; }
.ver { color: var(--text); overflow-wrap: anywhere; }
.num { color: var(--text-2); text-align: right; }
.n { grid-column: 1 / -1; font-size: 12px; color: var(--text-4); }
.alerta { display: flex; align-items: flex-start; gap: 8px; margin: 14px 0 2px; padding: 9px 12px; border-radius: var(--r-md); font-size: var(--t-md); color: var(--text); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.alerta :deep(svg) { flex: none; margin-top: 2px; }
@media (max-width: 480px) {
  .row:not(.col) { flex-direction: column; align-items: stretch; gap: 6px; }
  .valor { text-align: left; }
}
</style>
