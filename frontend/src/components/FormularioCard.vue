<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { faltan, FORMULARIO_LIMITES, guardarBorrador, leerBorrador, respuestaFormulario, type Formulario, type Valores } from '../lib/formulario'
import Icon from './Icon.vue'

const props = defineProps<{
  data: Formulario
  /** Identifica este formulario en este mensaje (borrador y doble respuesta). */
  sig: string
  /** Ya se contestó o la sesión está esperando otra cosa: no se puede enviar. */
  cerrado?: boolean
}>()
const emit = defineEmits<{ enviar: [text: string] }>()

const valores = reactive<Valores>({ ...leerBorrador(props.sig) })
watch(() => props.sig, () => {
  for (const k of Object.keys(valores)) delete valores[k]
  Object.assign(valores, leerBorrador(props.sig))
})
watch(valores, () => guardarBorrador(props.sig, { ...valores }), { deep: true })

const pendientes = computed(() => faltan(props.data, valores))
const obligatorios = computed(() => props.data.campos.filter((c) => !c.opcional).length)
const hechos = computed(() => obligatorios.value - pendientes.value.length)
const listo = computed(() => pendientes.value.length === 0)
const cuenta = computed(() => `${hechos.value} de ${obligatorios.value}`)

function elegir(id: string, i: number) {
  if (props.cerrado) return
  valores[id] = valores[id] === i ? undefined : i
}

function enviar() {
  if (props.cerrado) return
  const text = respuestaFormulario(props.data, valores)
  if (text) emit('enviar', text)
}
</script>

<template>
  <form class="frm ui-card" :class="{ cerrado }" :aria-label="data.titulo || 'Formulario'" @submit.prevent="enviar">
    <header class="top">
      <span class="badge" aria-hidden="true"><Icon name="ask" :size="13" /></span>
      <p class="kicker">{{ data.titulo || 'Formulario' }}</p>
      <span v-if="obligatorios" class="cuenta" aria-live="polite">{{ cerrado ? 'Enviado' : cuenta }}</span>
    </header>
    <div class="campos">
      <fieldset v-for="c in data.campos" :key="c.id" class="campo" :disabled="cerrado">
        <legend class="preg">{{ c.pregunta }}<span v-if="c.opcional" class="opc"> · opcional</span></legend>
        <div v-if="c.opciones.length" class="opts" role="radiogroup" :aria-label="c.pregunta">
          <button
            v-for="(o, i) in c.opciones"
            :key="i"
            type="button"
            class="opt"
            :class="{ on: valores[c.id] === i, rec: o.recomendada }"
            role="radio"
            :aria-checked="valores[c.id] === i"
            :title="o.detalle || undefined"
            @click="elegir(c.id, i)"
          >{{ o.label }}</button>
        </div>
        <textarea
          v-else
          v-model="valores[c.id] as string"
          class="area"
          rows="2"
          :maxlength="FORMULARIO_LIMITES.respuesta"
          :aria-label="c.pregunta"
          placeholder="Escribí acá"
        />
      </fieldset>
    </div>
    <footer class="pie">
      <button class="btn btn-primary btn-lg enviar" type="submit" :disabled="cerrado || !listo">
        <Icon name="check" :size="14" />{{ cerrado ? 'Enviado' : 'Enviar respuestas' }}
      </button>
    </footer>
  </form>
</template>

<style scoped>
.frm {
  display: grid;
  gap: 10px;
  padding: 12px;
  min-width: 0;
  background: var(--surface);
  border: 1px solid var(--accent-line);
}
.frm.cerrado {
  opacity: 0.75;
  border-color: var(--line);
}
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.badge {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: var(--r-sm);
  color: var(--accent-ink);
  background: var(--accent);
}
.kicker {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--accent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cuenta {
  flex: none;
  font-size: var(--t-sm);
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.campos {
  display: grid;
  gap: 14px;
  max-height: min(58vh, 520px);
  max-height: min(58dvh, 520px);
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: 0 -4px;
  padding: 0 4px;
}
.campo {
  display: grid;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.preg {
  padding: 0;
  font-size: 15px;
  font-weight: 580;
  color: var(--text);
  overflow-wrap: anywhere;
}
.opc {
  font-weight: 400;
  color: var(--text-3);
}
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.opt {
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--r-lg);
  font-size: 15px;
  text-align: left;
  color: var(--text);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
  overflow-wrap: anywhere;
  touch-action: manipulation;
  transition: background 0.25s, box-shadow 0.3s, scale 0.3s var(--spring);
}
.opt.rec {
  box-shadow: var(--sombra-aro-accent);
}
.opt.on {
  color: var(--accent-ink);
  background: var(--accent);
  box-shadow: none;
}
.opt:focus-visible,
.area:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.opt:not(:disabled):active {
  scale: var(--press-scale);
}
@media (hover: hover) and (pointer: fine) {
  .opt:not(:disabled):hover {
    background: var(--surface-hover);
  }
}
.area {
  width: 100%;
  min-height: 64px;
  padding: 10px 12px;
  border-radius: var(--r-lg);
  font: inherit;
  font-size: 16px;
  color: var(--text);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
  resize: vertical;
}
.pie {
  display: flex;
  justify-content: flex-end;
  padding-bottom: env(safe-area-inset-bottom, 0);
}
.enviar {
  min-height: 44px;
}
@media (max-width: 480px) {
  .enviar {
    width: 100%;
  }
}
</style>
