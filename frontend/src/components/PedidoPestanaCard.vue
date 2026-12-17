<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PedidoPestana, VistaCierrePedido } from '../api/types'
import {
  ariaAceptarPedidoPestana,
  ariaRechazarPedidoPestana,
  botonPedidoPestana,
  conteoCierre,
  dondeCierre,
  esCopiaAparte,
  mensajeLargo,
  nombreSesionPedidoPestana,
  pedidoNoLanzable,
  recortarCarpeta,
  textoTrabajando,
  textoVencePedidoPestana,
  tituloPedidoPestana,
  venceUrgente,
} from '../lib/pedidosPestana'
import { useNow } from '../lib/time'
import { TECLAS_ACEPTAR, atajoPedido, hayAtajosPedido } from '../lib/atajosPedido'
import { etiquetaCombo } from '../lib/teclas'
import { t } from '../i18n'
import { nombreIa, nombreObreraDe } from '../lib/ias'
import Icon from './Icon.vue'

const props = defineProps<{
  pedido: PedidoPestana
  busy?: boolean
  /** Campana / listas compactas */
  compact?: boolean
  /** Vista del notch: ancho completo, sin encabezado duplicado */
  notch?: boolean
  error?: string
  /** Solo pedidos de cierre: si la sesión está trabajando, el botón pasa a "Cerrar igual". */
  vista?: VistaCierrePedido
}>()

const emit = defineEmits<{
  abrir: [id: string, opciones?: { confirmo_colmena: true }]
  rechazar: [id: string]
}>()

const now = useNow()
const sesion = computed(() => nombreSesionPedidoPestana(props.pedido))
const cierre = computed(() => (props.pedido.accion === 'cerrar' ? props.pedido.cierre : undefined))
const esCierre = computed(() => !!cierre.value)
const esCerrar = computed(() => props.pedido.accion === 'cerrar' && !cierre.value && !!props.pedido.terminal)
const cualquierCierre = computed(() => esCerrar.value || esCierre.value)
const objetivoTxt = computed(() => t(`tarjetas.pedidoPestana.objetivo.${cierre.value?.objetivo ?? 'sesion'}`))
const trabajando = computed(() => esCierre.value && !!props.vista?.trabajando)
const avisoTrabajo = computed(() => t('tarjetas.pedidoPestana.avisoTrabajo', { trabajando: textoTrabajando(props.vista?.estados ?? []) }))
const conteo = computed(() => (cierre.value && cierre.value.objetivo !== 'sesion' ? conteoCierre(cierre.value) : ''))
const nota = computed(() => !trabajando.value && esCierre.value && (cierre.value?.sesiones ?? 0) > 0)
/** Pestaña, tarjeta o tarea sin ticket en el repo de Colmena: franja roja y confirmación explícita. */
const enColmena = computed(() => props.pedido.colmena === true)
const botonTxt = computed(() =>
  enColmena.value ? (props.pedido.accion === 'tarea' ? t('tarjetas.pedidoPestana.crearIgual') : t('tarjetas.pedidoPestana.abrirIgual')) : botonPedidoPestana(props.pedido, props.vista),
)
const botonAria = computed(() => {
  const aria = ariaAceptarPedidoPestana(props.pedido, trabajando.value ? props.vista : undefined)
  return enColmena.value ? t('tarjetas.pedidoPestana.ariaIgualColmena', { aria }) : aria
})
const noAria = computed(() => ariaRechazarPedidoPestana(props.pedido))
const donde = computed(() => (cierre.value ? dondeCierre(cierre.value) : ''))
const esCursor = computed(() => props.pedido.accion === 'cursor')
const esMensaje = computed(() => props.pedido.accion === 'mensaje')
const esProgramada = computed(() => props.pedido.accion === 'programada')
const esTarea = computed(() => props.pedido.accion === 'tarea')
const esMrSesion = computed(() => props.pedido.accion === 'mr_sesion' && !!props.pedido.mr_sesion)
const esCopia = computed(() => esCopiaAparte(props.pedido))
const partePedido = computed(() => {
  const ta = props.pedido.tarea
  if (ta?.base !== 'mi_rama') return t('tarjetas.pedidoPestana.ramaDefecto')
  const quien = ta.origen_nombre?.trim()
  const rama = ta.origen_rama || t('tarjetas.pedidoPestana.ramaSesion')
  return quien ? t('tarjetas.pedidoPestana.ramaConSesion', { rama, quien }) : rama
})
const esMcp = computed(() => esMensaje.value || esProgramada.value || esTarea.value)
const esMulti = computed(
  () => !cualquierCierre.value && !esCursor.value && !esMcp.value && !esMrSesion.value && (props.pedido.pestanas?.length ?? 0) > 0,
)
const esAbrir1 = computed(
  () => !cualquierCierre.value && !esCursor.value && !esMcp.value && !esMrSesion.value && !esMulti.value,
)
const cuandoProgramada = computed(() => {
  const p = props.pedido.programada
  if (!p) return ''
  return p.cuando ? t('tarjetas.pedidoPestana.paraLas', { cuando: p.cuando }) : p.cuando_texto || ''
})
const hermana = computed(() => props.pedido.relacion === 'hermana')
const leyo = computed(() => props.pedido.leyo_otra_sesion?.nombre?.trim() ?? '')
const obreraCursor = computed(() => nombreObreraDe(props.pedido.cursor?.ia, props.pedido.cursor?.iaDesconocida))
const sinLanzar = computed(() => pedidoNoLanzable(props.pedido))
const iaCursor = computed(() => props.pedido.cursor?.iaDesconocida ?? nombreIa(props.pedido.cursor?.ia ?? 'cursor'))
const modeloCursor = computed(() => props.pedido.cursor?.modelo?.trim() ?? '')
const cursorLargo = computed(() => mensajeLargo(props.pedido.mensaje, 6, 360))
const cursorAbierto = ref(false)
const term = computed(() => props.pedido.terminal)
const termNombre = computed(() => term.value?.titulo || term.value?.proceso || t('tarjetas.pedidoPestana.terminal'))
const carpetas = computed(() => {
  if (!esMulti.value) {
    const t = props.pedido.carpeta.trim()
    if (props.notch) return t
    return recortarCarpeta(t, props.compact ? 36 : 56)
  }
  const unicas = [...new Set((props.pedido.pestanas ?? []).map((p) => p.carpeta.trim() || props.pedido.carpeta.trim()))]
  if (unicas.length === 1) return recortarCarpeta(unicas[0], props.compact ? 36 : 48)
  return t('tarjetas.pedidoPestana.carpetas', { n: unicas.length })
})
const venceVivo = computed(() => {
  const ahoraS = Math.floor(now.value / 1000)
  return { texto: textoVencePedidoPestana(props.pedido.vence, ahoraS), urgente: venceUrgente(props.pedido.vence, ahoraS) }
})
/** Mientras la tarjeta tiene el foco el "vence" no cambia bajo los ojos de quien la está leyendo. */
const venceQuieto = ref<{ texto: string; desde: number } | null>(null)
/** Con foco el texto se congela como mucho 30 s y se suelta al entrar en los últimos 2 minutos o al vencer; el ámbar siempre es vivo. */
const QUIETO_MAX_MS = 30_000
const vence = computed(() => {
  const q = venceQuieto.value
  const suelto = !q || venceVivo.value.urgente || now.value - q.desde >= QUIETO_MAX_MS || props.pedido.vence * 1000 <= now.value
  return suelto ? venceVivo.value.texto : q.texto
})
const urgente = computed(() => venceVivo.value.urgente)
function onFocoEntra() {
  venceQuieto.value ??= { texto: venceVivo.value.texto, desde: Date.now() }
}
function onFocoSale(e: FocusEvent) {
  const dentro = e.relatedTarget instanceof Node && (e.currentTarget as HTMLElement).contains(e.relatedTarget)
  if (!dentro) venceQuieto.value = null
}
const expandido = defineModel<boolean>('expandido', { default: false })

const msgCorto = computed(() => {
  const m = props.pedido.mensaje.trim()
  if (!props.compact || expandido.value || m.length <= 120) return m
  return `${m.slice(0, 120)}…`
})

const abiertos = ref<number[]>([])
function tabAbierta(i: number) {
  return abiertos.value.includes(i)
}
function alternarTab(i: number) {
  abiertos.value = tabAbierta(i) ? abiertos.value.filter((x) => x !== i) : [...abiertos.value, i]
}

const resumen = computed(() => {
  if (!esMulti.value) return ''
  const n = props.pedido.pestanas!.length
  const tarj = props.pedido.tarjeta?.trim()
  if (tarj) return t('tarjetas.pedidoPestana.tarjetaNueva', { tarj, n }, n)
  return t('tarjetas.pedidoPestana.enOrigen', { n }, n)
})

function iconoTipo(tipo: 'claude' | 'terminal') {
  return tipo === 'claude' ? 'sparkle' : 'terminal'
}

/** El botón que se tocó: el spinner va adentro de ese, no en los dos. */
const tocado = ref<'si' | 'no' | null>(null)
const girando = (b: 'si' | 'no') => !!props.busy && tocado.value === b

function onAbrir() {
  if (props.busy) return
  tocado.value = 'si'
  if (enColmena.value) emit('abrir', props.pedido.id, { confirmo_colmena: true })
  else emit('abrir', props.pedido.id)
}

function onRechazar() {
  if (props.busy) return
  tocado.value = 'no'
  emit('rechazar', props.pedido.id)
}

// Atajos solo en PC y con el foco en esta tarjeta. Lo peligroso (cierres, repo de Colmena) no se acepta con teclado.
const atajos = hayAtajosPedido()
const aceptarConAtajo = computed(() => atajos && !sinLanzar.value && !cualquierCierre.value && !enColmena.value)
const kbdAceptar = etiquetaCombo('mod+enter')
function onTecla(e: KeyboardEvent) {
  if (!atajos || props.busy) return
  if (atajoPedido(e, { aceptarConAtajo: aceptarConAtajo.value }) !== 'aceptar') return
  e.preventDefault()
  e.stopPropagation()
  onAbrir()
}

</script>

<template>
  <article class="ppc" :class="{ compact, notch, multi: esMulti }" tabindex="-1" @focusin="onFocoEntra" @focusout="onFocoSale" @keydown="onTecla">
    <header v-if="!notch" class="top">
      <span class="kicker"><Icon :name="cualquierCierre ? 'close' : esCursor ? 'sparkle' : 'terminal'" :size="13" /> {{ esCierre || esMcp || esMrSesion ? tituloPedidoPestana(pedido) : esCerrar ? t('tarjetas.pedidoPestana.cerrarTerminal') : esCursor ? obreraCursor : t('tarjetas.pedidoPestana.pedidoPestana') }}</span>
      <span class="vence mono" :class="{ urgente }"><Transition name="vence-x" mode="out-in"><span :key="vence">{{ vence }}</span></Transition></span>
    </header>
    <p class="sesion">
      <template v-if="esMrSesion">
        {{ t('tarjetas.pedidoPestana.abrirSesionEn') }} <b class="mono">{{ pedido.mr_sesion!.rama }}</b> {{ t('tarjetas.pedidoPestana.deRepo') }} <b>{{ pedido.mr_sesion!.repo_corto }}</b>
      </template>
      <b v-else>{{ sesion }}</b>
      <!-- El compilador se come el espacio del principio de cada rama: va aparte. -->
      <template v-if="!esMrSesion">{{ ' ' }}</template>
      <span class="verbo"><template v-if="esMrSesion" />
      <template v-else-if="esCierre"> {{ t('tarjetas.pedidoPestana.pideCerrar', { que: objetivoTxt }) }}</template>
      <template v-else-if="esCerrar"> {{ t('tarjetas.pedidoPestana.pideCerrarTerminal') }}</template>
      <template v-else-if="esCursor"> {{ t('tarjetas.pedidoPestana.pideCursor', { obrera: obreraCursor }) }}</template>
      <template v-else-if="esMensaje"> {{ t('tarjetas.pedidoPestana.pideMensaje', { nombre: pedido.envio?.nombre || t('tarjetas.pedidoPestana.otraSesion') }) }}</template>
      <template v-else-if="esProgramada">
        {{ t('tarjetas.pedidoPestana.pideProgramar', { cuando: cuandoProgramada, nombre: pedido.programada?.nombre || t('tarjetas.pedidoPestana.otraSesion') }) }}
      </template>
      <template v-else-if="esCopia"> {{ t('tarjetas.pedidoPestana.pideCopia') }}</template>
      <template v-else-if="esTarea"> {{ t('tarjetas.pedidoPestana.pideTarea', { ticket: pedido.tarea?.ticket }) }}</template>
      <template v-else-if="esMulti"> {{ t('tarjetas.pedidoPestana.pidePestanas', { n: pedido.pestanas!.length }, pedido.pestanas!.length) }}</template>
      <template v-else> {{ t('tarjetas.pedidoPestana.pidePestana') }}</template></span>
      <span v-if="notch" class="vence mono sesion-vence" :class="{ urgente }"><Transition name="vence-x" mode="out-in"><span :key="vence">{{ vence }}</span></Transition></span>
    </p>
    <p v-if="enColmena" class="colmena-aviso">
      <Icon name="warn" :size="14" class="colmena-ico" />
      <span>{{ t('tarjetas.pedidoPestana.repoColmena') }}</span>
    </p>
    <p v-if="hermana" class="leyo">{{ t('tarjetas.pedidoPestana.hermana') }}</p>
    <p v-if="leyo" class="leyo">{{ t('tarjetas.pedidoPestana.leyo', { nombre: leyo }) }}</p>
    <p v-if="esMulti && resumen" class="tarjeta-nom">{{ resumen }}</p>
    <div v-if="cierre" class="term">
      <p v-if="donde" class="term-donde">{{ donde }}</p>
      <p class="term-nom" :title="cierre.target_id">{{ cierre.label || t('tarjetas.pedidoPestana.sinNombre') }}</p>
      <p v-if="cierre.carpeta" class="term-cwd mono" :title="cierre.carpeta">{{ recortarCarpeta(cierre.carpeta, compact ? 36 : 56) }}</p>
      <span v-if="conteo" class="term-chip mono">{{ conteo }}</span>
    </div>
    <div v-if="esCierre" role="status" class="trabajo-vivo">
      <Transition name="aviso-trabajo">
        <p v-if="trabajando" class="trabajo">{{ avisoTrabajo }}</p>
      </Transition>
    </div>
    <p v-if="nota" class="seguro">{{ t('tarjetas.pedidoPestana.antesCerrar') }}</p>
    <div v-if="esCerrar && term" class="term">
      <p v-if="term.donde" class="term-donde mono">{{ term.donde }}</p>
      <p class="term-nom">{{ termNombre }}</p>
      <p v-if="term.cwd" class="term-cwd mono" :title="term.cwd">{{ recortarCarpeta(term.cwd, compact ? 36 : 56) }}</p>
      <span class="term-chip mono" :class="term.estado"><i class="dot" />{{ term.estado === 'prompt' ? t('tarjetas.pedidoPestana.enPrompt') : term.proceso || t('tarjetas.pedidoPestana.corriendo') }}</span>
    </div>
    <p v-if="esAbrir1 || esCursor || esTarea || esMrSesion" class="carpeta mono" :title="pedido.carpeta">{{ carpetas }}</p>
    <div v-if="esCursor" class="cursor-ped">
      <p v-if="pedido.nombre?.trim()" class="cursor-nom">{{ pedido.nombre }}</p>
      <blockquote class="tab-quote cursor-quote">
        <span class="tab-quote-et">{{ t('tarjetas.pedidoPestana.pedidoCursor', { ia: iaCursor }) }}</span>
        <span class="cursor-msg" :class="{ recortado: cursorLargo && !cursorAbierto }">{{ pedido.mensaje }}</span>
        <button v-if="cursorLargo" type="button" class="ver hit" @click="cursorAbierto = !cursorAbierto">
          {{ cursorAbierto ? t('tarjetas.pedidoPestana.verMenos') : t('tarjetas.pedidoPestana.verTodo') }}
        </button>
      </blockquote>
      <p v-if="modeloCursor" class="cursor-modelo">{{ t('tarjetas.pedidoPestana.modelo') }} <span class="mono">{{ modeloCursor }}</span></p>
      <p class="seguro">{{ t('tarjetas.pedidoPestana.cursorEdita', { ia: iaCursor }) }}</p>
    </div>
    <ul v-if="esMulti" class="tabs">
      <li v-for="(p, i) in pedido.pestanas" :key="i">
        <Icon :name="iconoTipo(p.tipo)" :size="13" class="ico-tipo" />
        <span class="tab-nom">{{ p.nombre }}</span>
        <span class="tab-cwd mono" :title="p.carpeta || pedido.carpeta">{{
          recortarCarpeta(p.carpeta || pedido.carpeta, compact ? 28 : 40)
        }}</span>
        <code v-if="p.comando" class="tab-cmd mono">{{ p.comando }}</code>
        <blockquote v-if="p.tipo === 'claude' && p.mensaje?.trim()" class="tab-quote">
          <span class="tab-quote-et">{{ t('tarjetas.pedidoPestana.mensajeClaude') }}</span>
          <span class="tab-msg" :class="{ recortado: mensajeLargo(p.mensaje) && !tabAbierta(i) }">{{ p.mensaje }}</span>
          <button v-if="mensajeLargo(p.mensaje)" type="button" class="ver hit" @click="alternarTab(i)">
            {{ tabAbierta(i) ? t('tarjetas.pedidoPestana.verMenos') : t('tarjetas.pedidoPestana.verTodo') }}
          </button>
        </blockquote>
      </li>
    </ul>
    <dl v-if="esCopia" class="copia">
      <div>
        <dt>{{ t('tarjetas.pedidoPestana.ramaNueva') }}</dt>
        <dd class="mono">{{ pedido.tarea?.rama }}</dd>
      </div>
      <div>
        <dt>{{ t('tarjetas.pedidoPestana.parteDe') }}</dt>
        <dd>{{ partePedido }}</dd>
      </div>
    </dl>
    <blockquote v-if="esMcp && pedido.mensaje.trim()" class="tab-quote cursor-quote">
      <span class="tab-quote-et">{{ esCopia ? t('tarjetas.pedidoPestana.pedidoCopia') : esTarea ? t('tarjetas.pedidoPestana.notaTarea') : t('tarjetas.pedidoPestana.mensaje') }}</span>
      <span class="cursor-msg" :class="{ recortado: cursorLargo && !cursorAbierto }">{{ pedido.mensaje }}</span>
      <button v-if="cursorLargo" type="button" class="ver hit" @click="cursorAbierto = !cursorAbierto">
        {{ cursorAbierto ? t('tarjetas.pedidoPestana.verMenos') : t('tarjetas.pedidoPestana.verTodo') }}
      </button>
    </blockquote>
    <blockquote v-if="esMrSesion && pedido.mensaje.trim()" class="tab-quote cursor-quote">
      <span class="tab-quote-et">{{ t('tarjetas.pedidoPestana.mensajeSesion') }}</span>
      <span class="cursor-msg" :class="{ recortado: cursorLargo && !cursorAbierto }">{{ pedido.mensaje }}</span>
      <button v-if="cursorLargo" type="button" class="ver hit" @click="cursorAbierto = !cursorAbierto">
        {{ cursorAbierto ? t('tarjetas.pedidoPestana.verMenos') : t('tarjetas.pedidoPestana.verTodo') }}
      </button>
    </blockquote>
    <div v-if="esAbrir1" class="msg-wrap" :class="{ compact: compact && !expandido }">
      <pre class="msg">{{ compact ? msgCorto : pedido.mensaje }}</pre>
    </div>
    <button
      v-if="esAbrir1 && compact && pedido.mensaje.trim().length > 120"
      type="button"
      class="ver"
      @click="expandido = !expandido"
    >
      {{ expandido ? t('tarjetas.pedidoPestana.verMenos') : t('tarjetas.pedidoPestana.verTodo') }}
    </button>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <div class="actions">
      <button
        v-if="!sinLanzar"
        type="button"
        class="btn primary hit"
        data-aceptar
        :disabled="busy"
        :class="{ peligro: cualquierCierre || enColmena }"
        :aria-label="botonAria"
        :aria-keyshortcuts="aceptarConAtajo ? TECLAS_ACEPTAR : undefined"
        :aria-busy="girando('si') || undefined"
        @click="onAbrir"
      >
        <span v-if="girando('si')" class="spin" aria-hidden="true" />{{ botonTxt }}<kbd v-if="aceptarConAtajo" class="kbd" aria-hidden="true">{{ kbdAceptar }}</kbd>
      </button>
      <button
        type="button"
        class="btn ghost hit"
        :disabled="busy"
        :aria-label="noAria"
        :aria-busy="girando('no') || undefined"
        @click="onRechazar"
      >
        <span v-if="girando('no')" class="spin" aria-hidden="true" />{{ t('tarjetas.pedidoPestana.no') }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.ppc {
  display: grid;
  gap: 8px;
  min-width: 0;
  text-align: left;
}
.ppc.compact {
  gap: 6px;
}
.ppc:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--r-sm);
}
/* Pistas de teclado: solo con mouse y teclado; en el celu no existen. */
.kbd {
  display: none;
}
@media (hover: hover) and (pointer: fine) {
  .ppc:focus-within .kbd {
    display: inline-block;
  }
  .kbd {
    padding: 0 5px;
    border-radius: var(--r-xs);
    font-family: var(--font-ui);
    font-size: var(--t-xs);
    font-weight: 500;
    line-height: 1.5;
    opacity: 0.72;
    box-shadow: inset 0 0 0 1px currentColor;
  }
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
.vence {
  font-size: var(--t-xs);
  color: var(--text-4);
  font-variant-numeric: tabular-nums;
  transition: color 0.3s var(--ease-out);
}
/* Los últimos 2 minutos: ámbar, y el texto cambia con un fundido corto en vez de saltar. */
.vence.urgente,
.ppc.notch .sesion-vence.urgente {
  color: var(--st-blocked);
}
.vence-x-enter-active {
  transition: opacity 0.18s var(--ease-out);
}
.vence-x-leave-active {
  transition: opacity 0.12s ease-in;
}
.vence-x-enter-from,
.vence-x-leave-to {
  opacity: 0;
}
.sesion {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.35;
  color: var(--text);
}
.term {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 9px 11px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.term p {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.term-donde {
  font-size: var(--t-xs);
  color: var(--text-4);
}
.term-nom {
  font-size: var(--t-lg);
  font-weight: 600;
  color: var(--text);
}
.term-cwd {
  font-size: var(--t-sm);
  color: var(--text-3);
}
.term-chip {
  justify-self: start;
  margin-top: 4px;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--r-pill);
  font-size: var(--t-xs);
  color: var(--text-2);
  background: var(--st-idle-soft);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.term-chip .dot { flex: none; width: 6px; height: 6px; border-radius: var(--r-circulo); background: var(--st-idle); }
.term-chip.corriendo { color: var(--st-working); background: var(--st-working-soft); }
.term-chip.corriendo .dot { background: var(--st-working); }
.term-chip.prompt .dot { background: var(--st-done); }
.tarjeta-nom {
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--accent);
}
.carpeta {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--accent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tabs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
  padding: 8px 10px;
  max-height: min(32vh, 240px);
  overflow: auto;
  overscroll-behavior: contain;
}
.tabs li {
  display: grid;
  grid-template-columns: auto minmax(0, max-content) minmax(0, 1fr);
  align-items: baseline;
  gap: 6px 8px;
  font-size: var(--t-sm);
  line-height: 1.35;
}
.ico-tipo {
  color: var(--text-3);
  flex: none;
}
.tab-nom {
  font-weight: 600;
  color: var(--text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-cwd {
  font-size: var(--t-xs);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  justify-self: end;
  max-width: 100%;
}
.tab-cmd {
  grid-column: 2 / -1;
  font-size: var(--t-xs);
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tab-quote {
  grid-column: 2 / -1;
  display: grid;
  gap: 3px;
  min-width: 0;
  margin: 2px 0 0;
  padding: 4px 0 4px 9px;
  border-left: 2px solid var(--line-2);
}
.tab-quote-et {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-4);
}
.tab-msg {
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-2);
}
.tab-msg.recortado {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  line-clamp: 4;
  overflow: hidden;
}
.tab-quote .ver {
  font-size: var(--t-xs);
}
.cursor-ped {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.cursor-nom {
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text);
  overflow-wrap: anywhere;
}
.cursor-quote {
  grid-column: auto;
}
.cursor-msg {
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-2);
}
.cursor-msg.recortado {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 6;
  line-clamp: 6;
  overflow: hidden;
}
.cursor-quote .ver {
  justify-self: start;
  font-size: var(--t-xs);
}
.cursor-modelo {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-3);
}
/* Región viva siempre montada; sin caja propia para no sumar un hueco en la grilla. */
.trabajo-vivo {
  display: contents;
}
.trabajo {
  margin: 0;
  padding: 8px 11px;
  border-radius: var(--r-md);
  font-size: var(--t-sm);
  line-height: 1.35;
  color: var(--st-working);
  background: var(--st-working-soft);
}
.aviso-trabajo-enter-active {
  transition: opacity 0.18s ease-out;
}
.aviso-trabajo-enter-from {
  opacity: 0;
}
.copia {
  margin: 0;
  display: grid;
  gap: 6px;
}
.copia div {
  display: grid;
  gap: 1px;
  min-width: 0;
}
.copia dt {
  font-size: var(--t-xs);
  color: var(--text-3);
}
.copia dd {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.35;
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.leyo {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.35;
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.colmena-aviso {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0;
  padding: 8px 11px;
  border-radius: var(--r-md);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: var(--t-sm);
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.colmena-ico {
  flex: none;
  margin-top: 1px;
}
.seguro {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.35;
  color: var(--text-3);
}
.msg-wrap {
  max-height: min(28vh, 220px);
  overflow: auto;
  overscroll-behavior: contain;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
}
.msg-wrap.compact {
  max-height: 3.2em;
  overflow: hidden;
}
.msg {
  margin: 0;
  padding: 10px 12px;
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-2);
}
.ver {
  justify-self: start;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--accent);
  padding: 0;
}
.err {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--st-blocked);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.btn {
  min-height: 36px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  transition: filter 0.2s, scale 0.25s var(--spring);
}
.btn .spin {
  flex: none;
  width: 13px;
  height: 13px;
}
.primary {
  background: var(--accent-fill);
  color: var(--accent-fill-ink);
  box-shadow: var(--sombra-aro-fill);
}
.primary.peligro {
  background: var(--danger);
  color: var(--danger-ink);
}
.ghost {
  color: var(--text-2);
  border: 1px solid var(--line-2);
  background: var(--surface);
}
.ppc.notch .sesion {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* El nombre manda: entra entero hasta dos tercios; lo que se recorta es el verbo. */
.ppc.notch .sesion b {
  flex: none;
  max-width: 65%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ppc.notch .verbo {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ppc.notch .sesion-vence {
  margin-left: auto;
  flex: none;
  font-size: var(--t-xs);
  color: var(--text-4);
}
.ppc.notch .actions {
  flex-wrap: nowrap;
}
.ppc.notch .tabs {
  max-height: 5.5em;
}
.ppc.multi.notch .tabs {
  max-height: 7em;
}
@media (prefers-reduced-motion: reduce) {
  .aviso-trabajo-enter-active,
  .vence-x-enter-active,
  .vence-x-leave-active {
    transition-duration: 0.01ms;
  }
}
</style>
