<script setup lang="ts">
import { computed, useId } from 'vue'
import { ApiError } from '../api/types'
import {
  carpetaDistinta,
  claveComando,
  estadoComando,
  ponerEstadoComando,
  tramosComando,
  type Comando,
} from '../lib/comando'
import { claveNo } from '../lib/telemetria'
import { t } from '../i18n'
import Icon from './Icon.vue'

const props = defineProps<{
  data: Comando
  /** Sin sesión o sin id de mensaje (vista previa, Biblioteca) la tarjeta solo muestra el comando. */
  sessionId?: string
  mid?: string
  indice?: number
  /** El cwd real de la sesión en ese mensaje (lo anota Claude Code); es donde corre el comando. */
  cwd?: string
  /** Por qué la sesión no puede recibirlo ahora (trabajando, esperando una aprobación); vacío si puede. */
  ocupada?: string
  /** Después de este pedido la conversación siguió: el servidor lo rechazaría por viejo. */
  vieja?: boolean
}>()

const YA_CORRIDO = 'Ese comando ya se corrió'

const clave = computed(() => (props.sessionId && props.mid ? claveComando(props.sessionId, props.mid, props.indice ?? 0) : ''))
const estado = computed(() => (clave.value ? estadoComando(clave.value) : { fase: 'listo' as const }))
const tramos = computed(() => tramosComando(props.data.comando))
const raro = computed(() => tramos.value.some((x) => x.raro))
const invalido = computed(() => props.data.error ?? (carpetaDistinta(props.data.carpeta, props.cwd) ? t('tarjetas.comando.carpetaDistinta') : ''))
const puede = computed(() => !!clave.value && !invalido.value)
const abierta = computed(() => puede.value && (estado.value.fase === 'listo' || estado.value.fase === 'error'))
/** Correr queda a la vista pero apagado, con el motivo, en vez de dejar intentar y fallar. */
const noAhora = computed(() => (props.vieja ? t('tarjetas.comando.vieja') : props.ocupada || ''))
const idNoAhora = useId()

async function correr() {
  if (!abierta.value || noAhora.value || !props.sessionId || !props.mid) return
  const k = clave.value
  ponerEstadoComando(k, { fase: 'corriendo' })
  try {
    // Import tardío: state/app toca window al cargarse y esta tarjeta también se dibuja fuera del navegador.
    const { correrComando } = await import('../state/app')
    await correrComando(props.sessionId, { mid: props.mid, indice: props.indice ?? 0, comando: props.data.comando })
    ponerEstadoComando(k, { fase: 'corrido' })
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.original === YA_CORRIDO) {
      ponerEstadoComando(k, { fase: 'corrido', ya: true })
      return
    }
    const detalle = e instanceof ApiError && e.detail ? e.detail : t('tarjetas.comando.errorCorrer')
    ponerEstadoComando(k, { fase: 'error', detalle })
  }
}

function descartar() {
  if (!abierta.value) return
  ponerEstadoComando(clave.value, { fase: 'descartado' })
  void avisarNo()
}

async function avisarNo() {
  if (!props.sessionId || !props.mid) return
  try {
    const k = await claveNo(props.sessionId, props.mid, props.indice ?? 0)
    if (!k) return
    const { telemetriaComandoNo } = await import('../state/app')
    await telemetriaComandoNo(k)
  } catch {
    // La telemetría nunca rompe la tarjeta.
  }
}

function onKey(e: KeyboardEvent) {
  if (!abierta.value) return
  if (e.key === 'Enter' && e.target === e.currentTarget) {
    e.preventDefault()
    void correr()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    descartar()
  }
}
</script>

<template>
  <article
    class="cc"
    :class="estado.fase"
    :tabindex="abierta ? 0 : undefined"
    :aria-label="t('tarjetas.comando.aria', { comando: data.comando })"
    @keydown="onKey"
  >
    <header class="top">
      <span class="kicker"><Icon name="terminal" :size="13" /> {{ t('tarjetas.comando.pide') }}</span>
      <span v-if="abierta && !noAhora" class="kbd mono" aria-hidden="true">{{ t('tarjetas.comando.teclas') }}</span>
    </header>
    <pre class="cmd mono" dir="ltr"><template v-for="(tr, i) in tramos" :key="i"><mark v-if="tr.raro" class="rara">{{ tr.texto }}</mark><template v-else>{{ tr.texto }}</template></template></pre>
    <p v-if="raro" class="aviso-raro">{{ t('tarjetas.comando.raro') }}</p>
    <p v-if="data.motivo" class="motivo">{{ data.motivo }}</p>
    <p v-if="cwd" class="carpeta mono" :title="cwd">{{ t('tarjetas.comando.correEn', { cwd }) }}</p>
    <p v-else class="carpeta mono">{{ t('tarjetas.comando.correEnSesion') }}</p>
    <p v-if="invalido" class="err" role="alert">{{ t('tarjetas.comando.noSePuede', { motivo: invalido }) }}</p>
    <p v-else-if="estado.fase === 'error'" class="err" role="alert">{{ estado.detalle }}</p>
    <p v-if="abierta && noAhora" :id="idNoAhora" class="no-ahora" role="status">{{ noAhora }}</p>
    <div v-if="abierta" class="actions">
      <button
        type="button"
        class="btn primary correr"
        :disabled="!!noAhora"
        :aria-describedby="noAhora ? idNoAhora : undefined"
        @click="correr"
      >{{ t('tarjetas.comando.correr') }}</button>
      <button type="button" class="btn ghost no" @click="descartar">{{ t('tarjetas.comando.no') }}</button>
    </div>
    <p v-else-if="estado.fase === 'corriendo'" class="fin mono" role="status"><span class="spin" /> {{ t('tarjetas.comando.corriendo') }}</p>
    <p v-else-if="estado.fase === 'corrido'" class="fin ok mono" role="status">
      <Icon name="check" :size="13" /> {{ estado.ya ? t('tarjetas.comando.yaCorrido') : t('tarjetas.comando.corrido') }} · {{ t('tarjetas.comando.salida') }}
    </p>
    <p v-else-if="estado.fase === 'descartado'" class="fin mono" role="status">{{ t('tarjetas.comando.descartado') }}</p>
  </article>
</template>

<style scoped>
.cc {
  display: grid;
  gap: 8px;
  min-width: 0;
  padding: 12px 14px;
  border-radius: var(--r-12);
  border: 1px solid var(--accent-line);
  background: var(--surface);
  outline: none;
}
.cc:focus-visible {
  box-shadow: 0 0 0 2px var(--accent);
}
.cc.descartado,
.cc.corrido {
  border-color: var(--line);
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.kicker {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--t-sm);
  font-weight: 500;
  color: var(--text-3);
}
.kbd {
  display: none;
  font-size: var(--t-xs);
  color: var(--text-4);
}
@media (hover: hover) and (pointer: fine) {
  .cc:focus-within .kbd {
    display: inline;
  }
}
.cmd {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: var(--t-md);
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
  direction: ltr;
  unicode-bidi: isolate;
  text-align: left;
}
.rara {
  border-radius: var(--r-3);
  background: color-mix(in srgb, var(--st-blocked) 22%, transparent);
  color: inherit;
  outline: 1px solid var(--st-blocked);
}
.aviso-raro {
  margin: 0;
  font-size: var(--t-md);
  color: var(--st-blocked);
}
.motivo {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.45;
  color: var(--text-2);
}
.carpeta {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-3);
  overflow-wrap: anywhere;
}
.err {
  margin: 0;
  font-size: var(--t-md);
  color: var(--st-blocked);
}
.no-ahora {
  margin: 0;
  font-size: var(--t-md);
  color: var(--text-3);
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  scale: 1;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.btn {
  min-height: 36px;
  padding: 0 16px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  transition: filter 0.2s, scale 0.25s var(--spring);
}
.btn:active {
  scale: var(--press-scale);
}
.primary {
  background: var(--accent-fill);
  color: var(--accent-fill-ink);
  box-shadow: var(--sombra-aro-fill);
}
.ghost {
  color: var(--text-2);
  border: 1px solid var(--line-2);
  background: var(--surface);
}
.fin {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.fin.ok {
  color: var(--accent);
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
</style>
