<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '../i18n'
import { renderMarkdown } from '../lib/markdown'
import { createStreamingMarkdownThrottle } from '../lib/streamingMarkdown'
import type { Diagrama } from '../lib/diagrama'
import type { Segment } from '../lib/segments'
import DiagramaCard from './DiagramaCard.vue'
import EstadoCard from './EstadoCard.vue'
import PruebasCard from './PruebasCard.vue'
import ComandoCard from './ComandoCard.vue'
import FormularioCard from './FormularioCard.vue'
import PlanCard from './PlanCard.vue'
import KanbanCard from './KanbanCard.vue'
import TimelineCard from './TimelineCard.vue'
import GraficoCard from './GraficoCard.vue'
import { cerradoPorRespuesta, signatureFormulario } from '../lib/formulario'

const props = defineProps<{
  segments: Segment[]
  /** text of the user message that came after this one, if any */
  answer?: string | null
  disabled?: boolean
  quiet?: boolean
  streaming?: boolean
  /** library item of each diagrama block, in order */
  diagramaLibIds?: (string | null)[]
  /** ruta de captura -> id de la Biblioteca, para la evidencia de los bloques pruebas */
  evidencias?: Record<string, string>
  /** Para los bloques comando: sesión, id del mensaje y posición del primero de este ítem en ese mensaje. */
  sessionId?: string
  cmid?: string
  cstart?: number
  ccwd?: string
  /** Por qué la sesión no puede correr un comando ahora; vacío si puede. */
  comandoOcupada?: string
}>()
const emit = defineEmits<{ pick: [text: string]; other: [] }>()

const CARET = '<span class="caret" aria-hidden="true"></span>'
function withCaret(html: string) {
  if (!html) return CARET
  const m = /(<\/(?:p|li|td|th|h[1-6]|code|blockquote)>)(\s*(?:<\/[a-z0-9]+>\s*)*)$/i.exec(html)
  return m ? html.slice(0, m.index) + CARET + html.slice(m.index) : html + CARET
}

const KINDS_ARMANDO = ['diagrama', 'pregunta', 'aviso', 'estado', 'pruebas', 'comando', 'formulario', 'plan', 'kanban', 'timeline', 'grafico']
const armando = (kind: string) => t(`tarjetas.armando.${KINDS_ARMANDO.includes(kind) ? kind : 'preguntas'}`)

const lastIdx = computed(() => props.segments.length - 1)
const streamMdHtml = ref('')
const throttle = createStreamingMarkdownThrottle((text) => {
  streamMdHtml.value = renderMarkdown(text)
})

const lastStreamText = computed(() => {
  if (!props.streaming) return null
  const last = props.segments[lastIdx.value]
  return last?.type === 'md' ? last.text : null
})

watch(
  lastStreamText,
  (text) => {
    if (text === null) {
      throttle.finish()
      streamMdHtml.value = ''
      return
    }
    throttle.update(text)
  },
  { immediate: true },
)

watch(
  () => props.streaming,
  (on) => {
    if (!on) throttle.finish()
  },
)

onBeforeUnmount(() => throttle.finish())

const items = computed(() => {
  let fk = -1
  let ck = -1
  return props.segments.map((s, i) => {
    const d: Diagrama | null = s.type === 'diagrama' ? s.data : null
    let html = ''
    if (s.type === 'md') {
      const live = props.streaming && i === lastIdx.value
      html = live ? streamMdHtml.value : renderMarkdown(s.text)
      html = live ? withCaret(html) : html
    }
    const cIdx = s.type === 'comando' ? (props.cstart ?? 0) + ++ck : 0
    const sig = s.type === 'formulario' ? signatureFormulario(props.cmid ?? '', s.data) : ''
    return { s, d, libId: d ? (props.diagramaLibIds?.[++fk] ?? null) : null, html, cIdx, sig }
  })
})
</script>

<template>
  <div class="segs">
    <template v-for="(x, i) in items" :key="i">
      <div v-if="x.s.type === 'md'" class="md seg" v-html="x.html" />
      <DiagramaCard v-else-if="x.d" class="seg" :diagrama="x.d" :lib-id="x.libId" :quiet="quiet" />
      <pre v-else-if="x.s.type === 'pregunta' || x.s.type === 'aviso'" class="md seg"><code>{{ JSON.stringify(x.s.data) }}</code></pre>
      <EstadoCard v-else-if="x.s.type === 'estado'" class="seg" :data="x.s.data" />
      <PruebasCard v-else-if="x.s.type === 'pruebas'" class="seg" :data="x.s.data" :evidencias="evidencias" />
      <ComandoCard v-else-if="x.s.type === 'comando'" class="seg" :data="x.s.data" :session-id="sessionId" :mid="cmid" :indice="x.cIdx" :cwd="ccwd" :ocupada="comandoOcupada" :vieja="answer != null" />
      <FormularioCard v-else-if="x.s.type === 'formulario'" class="seg" :data="x.s.data" :sig="x.sig" :cerrado="cerradoPorRespuesta(x.s.data, answer) || !!disabled" :respuesta="answer" @enviar="emit('pick', $event)" />
      <PlanCard v-else-if="x.s.type === 'plan'" class="seg" :data="x.s.data" />
      <KanbanCard v-else-if="x.s.type === 'kanban'" class="seg" :data="x.s.data" />
      <TimelineCard v-else-if="x.s.type === 'timeline'" class="seg" :data="x.s.data" />
      <GraficoCard v-else-if="x.s.type === 'grafico'" class="seg" :data="x.s.data" />
      <div v-else-if="x.s.type === 'pending'" class="seg tr-pending mono"><span class="spin" /> {{ armando(x.s.kind) }}</div>
    </template>
  </div>
</template>

<style scoped>
.segs {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.seg + .seg {
  margin-top: 0.7em;
}
.segs :deep(.caret) {
  display: inline-block;
  width: 0.5em;
  height: 1.05em;
  margin-left: 2px;
  vertical-align: -0.17em;
  border-radius: var(--r-2);
  background: var(--accent-marca);
  position: relative;
  box-shadow: 0 0 2px var(--accent);
  animation: caret 0.9s var(--ease-in-out) infinite;
}
.segs :deep(.caret)::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: var(--sombra-brillo-10);
  pointer-events: none;
  animation: caret-glow 0.9s var(--ease-in-out) infinite;
}
@keyframes caret {
  50% { opacity: 0.25; transform: scaleY(0.82); }
}
@keyframes caret-glow {
  50% { opacity: 0; }
}
.tr-pending {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: var(--r-md);
  border: 1px dashed var(--accent-line);
  color: var(--accent);
  font-size: var(--t-sm);
  letter-spacing: 0.04em;
}
.spin {
  flex: none;
  width: 11px;
  height: 11px;
  border-radius: var(--r-circulo);
  border: 1.5px solid var(--accent);
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
:root[data-motion='soft'] .segs :deep(.caret),
:root[data-motion='soft'] .segs :deep(.caret)::after {
  animation: none;
}
</style>
