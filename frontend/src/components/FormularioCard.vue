<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { t } from '../i18n'
import { autosizeArea } from '../lib/autosize'
import { faltan, FORMULARIO_LIMITES, guardarBorrador, leerBorrador, respuestaFormulario, resumenRespuesta, type Formulario, type Valores } from '../lib/formulario'
import { gsap, haptic, isSoft, ring, useGsap } from '../motion'
import Icon from './Icon.vue'

const props = defineProps<{
  data: Formulario
  /** Identifica este formulario en este mensaje (borrador y doble respuesta). */
  sig: string
  /** Ya se contestó o la sesión está esperando otra cosa: no se puede enviar. */
  cerrado?: boolean
  /** El mensaje que vino después: si es la respuesta de esta tarjeta, se muestra el resumen. */
  respuesta?: string | null
}>()
const emit = defineEmits<{ enviar: [text: string] }>()

const root = ref<HTMLFormElement | null>(null)
const { run } = useGsap()

const valores = reactive<Valores>({ ...leerBorrador(props.sig) })
const enviado = ref<string | null>(null)
watch(() => props.sig, () => {
  for (const k of Object.keys(valores)) delete valores[k]
  Object.assign(valores, leerBorrador(props.sig))
  enviado.value = null
})
watch(valores, () => guardarBorrador(props.sig, { ...valores }), { deep: true })

const pendientes = computed(() => faltan(props.data, valores))
const obligatorios = computed(() => props.data.campos.filter((c) => !c.opcional).length)
const hechos = computed(() => obligatorios.value - pendientes.value.length)
const listo = computed(() => pendientes.value.length === 0)
const cuenta = computed(() => t('tarjetas.formulario.cuenta', { hechos: hechos.value, total: obligatorios.value }))
const avance = computed(() => (obligatorios.value ? hechos.value / obligatorios.value : 1))

/** Plegada a un resumen: recién enviada, o ya contestada con su propio mensaje. */
const resumen = computed(() => {
  const r = resumenRespuesta(props.data, enviado.value ?? (props.cerrado ? props.respuesta : null))
  return r && r.filter((x) => x.respuesta)
})
const cerrada = computed(() => props.cerrado || !!enviado.value)

const respondido = (id: string) => {
  const v = valores[id]
  return typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')
}

function elegir(id: string, i: number, ev: Event) {
  if (cerrada.value) return
  const nuevo = valores[id] === i ? undefined : i
  valores[id] = nuevo
  if (nuevo === undefined || isSoft()) return
  haptic(10)
  const btn = ev.currentTarget as HTMLElement | null
  if (!btn) return
  ring(btn.querySelector('.marca') ?? btn, getComputedStyle(btn).getPropertyValue('--accent'), 52)
  run(() => gsap.fromTo(btn, { scale: 0.97 }, { scale: 1, duration: 0.3, ease: 'power3.out' }))
}

function ajustar(ev: Event) {
  autosizeArea(ev.target as HTMLTextAreaElement, 180)
}

watch(listo, (v) => {
  const btn = root.value?.querySelector('.enviar')
  if (v && btn && !isSoft()) run(() => gsap.fromTo(btn, { scale: 0.96 }, { scale: 1, duration: 0.45, ease: 'orq.spring' }))
})

function enviar() {
  if (cerrada.value) return
  const text = respuestaFormulario(props.data, valores)
  if (!text) return
  haptic(14)
  enviado.value = text
  emit('enviar', text)
}

onMounted(async () => {
  if (isSoft() || resumen.value || !root.value) return
  await nextTick()
  const sel = gsap.utils.selector(root.value)
  const campos = sel('.campo, .pie')
  if (!campos.length) return
  run(() => gsap.from(campos, { y: 10, opacity: 0, duration: 0.32, ease: 'power3.out', stagger: 0.05, clearProps: 'transform,opacity' }))
})
</script>

<template>
  <form
    ref="root"
    class="frm ui-card"
    :class="{ cerrado: cerrada, listo: listo && !cerrada, plegado: resumen }"
    :aria-label="data.titulo || t('tarjetas.formulario.titulo')"
    @submit.prevent="enviar"
  >
    <header class="top">
      <span class="badge" aria-hidden="true"><Icon :name="resumen ? 'check' : 'ask'" :size="13" /></span>
      <p class="kicker">{{ data.titulo || t('tarjetas.formulario.titulo') }}</p>
      <span v-if="obligatorios" class="cuenta" aria-live="polite">{{ cerrada ? t('tarjetas.formulario.enviado') : cuenta }}</span>
    </header>
    <div
      v-if="obligatorios && !resumen"
      class="barra"
      role="progressbar"
      :aria-label="t('tarjetas.formulario.progreso')"
      aria-valuemin="0"
      :aria-valuemax="obligatorios"
      :aria-valuenow="hechos"
    >
      <span class="relleno" :style="{ transform: `scaleX(${avance})` }" />
    </div>
    <Transition name="plegar" mode="out-in">
      <dl v-if="resumen" key="resumen" class="resumen">
        <div v-for="(r, k) in resumen" :key="k" class="fila">
          <dt>{{ r.pregunta }}</dt>
          <dd>{{ r.respuesta }}</dd>
        </div>
      </dl>
      <div v-else key="campos" class="cuerpo">
        <div class="campos">
          <fieldset v-for="c in data.campos" :key="c.id" class="campo" :class="{ hecho: respondido(c.id) }" :disabled="cerrada">
            <legend class="preg">
              <span class="tilde" aria-hidden="true"><Icon name="check" :size="11" /></span>{{ c.pregunta }}<span v-if="c.opcional" class="opc"> {{ t('tarjetas.formulario.opcional') }}</span>
            </legend>
            <div v-if="c.opciones.length" class="opts" role="radiogroup" :aria-label="c.pregunta">
              <button
                v-for="(o, i) in c.opciones"
                :key="i"
                type="button"
                class="opt"
                :class="{ on: valores[c.id] === i, rec: o.recomendada, dim: typeof valores[c.id] === 'number' && valores[c.id] !== i }"
                role="radio"
                :aria-checked="valores[c.id] === i"
                @click="elegir(c.id, i, $event)"
              >
                <span v-if="valores[c.id] === i" class="marca" aria-hidden="true"><Icon name="check" :size="12" /></span>
                <span class="txt">
                  <span class="label">{{ o.label }}<span v-if="o.recomendada" class="rec-chip">{{ t('tarjetas.formulario.recomendada') }}</span></span>
                  <span v-if="o.detalle" class="detalle">{{ o.detalle }}</span>
                </span>
              </button>
            </div>
            <textarea
              v-else
              v-model="valores[c.id] as string"
              class="area"
              rows="2"
              :maxlength="FORMULARIO_LIMITES.respuesta"
              :aria-label="c.pregunta"
              :placeholder="t('tarjetas.formulario.escribi')"
              @input="ajustar"
            />
          </fieldset>
        </div>
        <footer class="pie">
          <button class="btn btn-primary btn-lg enviar" type="submit" :disabled="cerrada || !listo">
            <Icon name="check" :size="14" />{{ cerrada ? t('tarjetas.formulario.enviado') : t('tarjetas.formulario.enviar') }}
          </button>
        </footer>
      </div>
    </Transition>
  </form>
</template>

<style scoped>
.frm {
  display: grid;
  gap: 10px;
  padding: 14px;
  min-width: 0;
  background: var(--surface);
  border: 1px solid var(--accent-line);
  transition: border-color 0.3s, opacity 0.3s;
}
.frm.cerrado:not(.plegado) {
  opacity: 0.75;
  border-color: var(--line);
}
.frm.plegado {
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
  color: var(--accent-fill-ink);
  background: var(--accent-fill);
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
.barra {
  height: 3px;
  border-radius: var(--r-pill);
  background: var(--line);
  overflow: hidden;
}
.relleno {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent-fill);
  transform-origin: left center;
  transition: transform 0.45s cubic-bezier(0.2, 0, 0, 1);
}
.cuerpo {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.campos {
  display: grid;
  max-height: min(58vh, 520px);
  max-height: min(58dvh, 520px);
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: 0 -4px;
  padding: 0 4px;
}
.campo {
  display: grid;
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 14px 0;
  border: 0;
}
.campo + .campo {
  border-top: 1px solid var(--line);
}
.campo:first-child {
  padding-top: 4px;
}
.preg {
  display: flex;
  align-items: baseline;
  gap: 0;
  padding: 0;
  font-size: var(--t-base);
  font-weight: 580;
  line-height: 1.35;
  color: var(--text);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}
.tilde {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 0;
  height: 16px;
  margin-right: 0;
  border-radius: var(--r-pill);
  color: var(--accent-fill-ink);
  background: var(--accent-fill);
  align-self: center;
  opacity: 0;
  scale: 0.5;
  overflow: hidden;
  transition: width 0.3s cubic-bezier(0.2, 0, 0, 1), margin 0.3s cubic-bezier(0.2, 0, 0, 1), opacity 0.2s, scale 0.35s var(--spring);
}
.campo.hecho .tilde {
  width: 16px;
  margin-right: 7px;
  opacity: 1;
  scale: 1;
}
.opc {
  margin-left: 4px;
  font-weight: 400;
  color: var(--text-3);
}
.opts {
  display: grid;
  gap: 8px;
}
.opt {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: var(--r-lg);
  font-size: var(--t-base);
  text-align: left;
  color: var(--text);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
  touch-action: manipulation;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.25s, box-shadow 0.3s, scale 0.3s var(--spring);
}
.opt.rec {
  box-shadow: var(--sombra-aro-accent);
}
.opt.on {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 24px -8px var(--accent);
}
.marca {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: var(--r-pill);
  color: var(--accent-fill-ink);
  background: var(--accent-fill);
  animation: marca-pop 0.4s var(--spring) both;
}
@keyframes marca-pop {
  from {
    scale: 0.4;
    opacity: 0;
  }
}
.txt {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
  transition: opacity 0.3s;
}
.label {
  font-weight: 560;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.rec-chip {
  display: inline-block;
  margin-left: 8px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  vertical-align: 1px;
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--accent);
  background: var(--accent-soft);
  box-shadow: var(--sombra-aro-accent);
  white-space: nowrap;
}
.detalle {
  font-size: var(--t-md);
  line-height: 1.4;
  color: var(--text-3);
  overflow-wrap: anywhere;
}
.opt.dim .txt {
  opacity: 0.55;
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
  .opt:not(:disabled):not(.on):hover {
    background: var(--surface-hover);
  }
  .opt.dim:not(:disabled):hover .txt {
    opacity: 1;
  }
}
.area {
  width: 100%;
  min-height: 64px;
  padding: 10px 12px;
  border-radius: var(--r-lg);
  font: inherit;
  font-size: 16px;
  line-height: 1.4;
  color: var(--text);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
  resize: none;
  transition: box-shadow 0.25s;
}
.campo.hecho .area {
  box-shadow: var(--sombra-aro-accent);
}
.pie {
  display: flex;
  justify-content: flex-end;
  padding-bottom: env(safe-area-inset-bottom, 0);
}
.enviar {
  min-height: 44px;
  transition: box-shadow 0.35s, opacity 0.25s;
}
.frm.listo .enviar {
  box-shadow: 0 10px 26px -12px var(--accent);
}
.resumen {
  display: grid;
  margin: 0;
}
.fila {
  display: grid;
  gap: 2px;
  padding: 10px 0;
  min-width: 0;
}
.fila + .fila {
  border-top: 1px solid var(--line);
}
.fila:first-child {
  padding-top: 2px;
}
.fila dt {
  font-size: var(--t-md);
  color: var(--text-3);
  overflow-wrap: anywhere;
}
.fila dd {
  margin: 0;
  font-weight: 580;
  color: var(--text);
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.plegar-leave-active {
  transition: opacity 0.16s ease-in, transform 0.16s ease-in;
}
.plegar-enter-active {
  transition: opacity 0.26s ease-out, transform 0.26s cubic-bezier(0.2, 0, 0, 1);
}
.plegar-leave-to {
  opacity: 0;
  transform: scale(0.98);
}
.plegar-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
@media (prefers-reduced-motion: reduce) {
  .marca {
    animation: none;
  }
  .plegar-enter-from,
  .plegar-leave-to {
    transform: none;
  }
}
:root[data-motion='soft'] .marca {
  animation: none;
}
@media (max-width: 480px) {
  .enviar {
    width: 100%;
  }
}
</style>
