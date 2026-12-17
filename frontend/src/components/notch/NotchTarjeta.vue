<script lang="ts">
import { ATRIBUTO_ENTRANDO } from './notchDesplegable'
import NotchHijaMarca from './NotchHijaMarca.vue'
import NotchLugar from './NotchLugar.vue'

/**
 * Los bloques del panel que se mueven con una tarjeta (FLIP): los `[data-bloque]` del cuerpo, sin la tarjeta, sus
 * ancestros, los que ya se mueven adentro de otro bloque ni los que están entrando (matarles el tween los cortaría).
 */
export function bloquesHermanos(el: HTMLElement): HTMLElement[] {
  const raiz = el.closest<HTMLElement>('.cuerpo') ?? el.closest<HTMLElement>('[data-te-toca]')?.parentElement ?? el.parentElement
  if (!raiz) return []
  const todos = [...raiz.querySelectorAll<HTMLElement>('[data-bloque]')].filter(
    (h) => h !== el && !h.contains(el) && !el.contains(h) && !h.hasAttribute(ATRIBUTO_ENTRANDO),
  )
  return todos.filter((h) => !todos.some((o) => o !== h && o.contains(h)))
}
</script>

<script setup lang="ts">
import AvatarAnillo from '../AvatarAnillo.vue'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { t } from '../../i18n'
import { faltan, type Valores } from '../../lib/formulario'
import { opcionesApiladas, type SesionNotch } from '../../lib/notchCeldas'
import {
  animarFlip,
  desplazamientosFlip,
  dibujarTilde,
  DUR,
  fundirTexto,
  medirTops,
  PAUSA_ENVIADO_MS,
  PAUSA_YA_CONTESTADA_MS,
  plegar,
  salirTarjeta,
} from '../../lib/notchMovimientoPanel'
import { vistaDe } from '../../lib/notchTarjeta'
import { ago } from '../../lib/time'
import { gsap, isSoft, useGsap } from '../../motion'
import { ponerEnBarra } from '../../state/notchBarra'
import { mandarComoMensaje, reintentar, responder, soltar, tarjetas, type RespuestaTarjeta } from '../../state/notchTarjetas'
import { seVe } from './notchDesplegable'

const props = withDefaults(defineProps<{ sesion: SesionNotch; now: number; nivel?: number; madreTitulo?: string | null }>(), {
  nivel: 0,
  madreTitulo: null,
})
const emit = defineEmits<{ 'abrir-sesion': [sid: string] }>()

const { run } = useGsap()
const sid = computed(() => props.sesion.session_id)
const est = computed(() => tarjetas.get(sid.value))
const fase = computed(() => est.value?.fase ?? 'cargando')
const vista = computed(() => (est.value ? vistaDe(est.value.forma, est.value.bloques) : ({ tipo: 'cargando' } as const)))
const bloqueado = computed(() => fase.value !== 'lista')

const raiz = ref<HTMLElement | null>(null)
const contenido = ref<HTMLElement | null>(null)
const tilde = ref<SVGPathElement | null>(null)
const campoLibre = ref<HTMLElement | null>(null)
const inputLibre = ref<HTMLInputElement | null>(null)

/** El botón que se tocó: muestra el spinner mientras la respuesta está en vuelo. */
const tocado = ref<string | null>(null)
/** Lo que queda en la tarjeta después de responder; null mientras todavía se ve la pregunta. */
const fin = ref<'enviado' | 'ya-contestada' | null>(null)
const libreAbierto = ref(false)
const paso = ref(0)
const elegidas = ref<(number | string)[]>([])
const valores = reactive<Valores>({})

const indiceRecomendado = (ops: { recomendada: boolean }[]) => Math.max(0, ops.findIndex((o) => o.recomendada))

/** La recomendada de la pregunta de sesión; si no hay, la primera. */
const recomendada = computed(() => {
  const b = est.value?.bloques[0]
  return b?.tipo === 'opciones' ? indiceRecomendado(b.opciones) : 0
})

const pasoActual = computed(() => {
  const v = vista.value
  if (v.tipo !== 'pasos') return null
  const b = v.bloques[Math.min(paso.value, v.bloques.length - 1)]
  if (b.tipo !== 'opciones') return null
  return { pregunta: b.pregunta, labels: b.opciones.map((o) => o.label), rec: indiceRecomendado(b.opciones), total: v.bloques.length }
})

/** Lo que dibujan los chips: las opciones sueltas o las del paso en curso. */
const chips = computed(() => {
  const v = vista.value
  if (v.tipo === 'opciones') return { labels: v.opciones, rec: recomendada.value, libre: v.via === 'sesion' || v.otro }
  const p = pasoActual.value
  return p ? { labels: p.labels, rec: p.rec, libre: true } : null
})
const apiladas = computed(() => (chips.value ? opcionesApiladas(chips.value.labels) : false))
/** Pregunta abierta (sin opciones): la caja para escribir ya está a la vista. */
const soloTexto = computed(() => !!chips.value && chips.value.libre && chips.value.labels.length === 0)
const pregunta = computed(() => {
  if (pasoActual.value) return pasoActual.value.pregunta
  return vista.value.tipo === 'opciones' ? vista.value.pregunta : ''
})

const formulario = computed(() => (vista.value.tipo === 'formulario' ? vista.value.formulario : null))
const faltaAlgo = computed(() => (formulario.value ? faltan(formulario.value, valores).length > 0 : true))

/** "Responder…" escribe en el estado de la tarjeta: si la sesión deja de esperar, lo escrito la retiene (5.8). */
const borrador = computed({
  get: () => est.value?.borrador ?? '',
  set: (v: string) => {
    if (est.value) est.value.borrador = v
  },
})

const girando = (clave: string) => fase.value === 'enviando' && tocado.value === clave

/** Cambia el contenido y lleva lo de abajo a su lugar nuevo con FLIP, sin salto. */
async function acomodar(cambiar: () => void): Promise<void> {
  const el = raiz.value
  const hermanos = el ? bloquesHermanos(el) : []
  const antes = medirTops(hermanos)
  cambiar()
  await nextTick()
  run(() => animarFlip(desplazamientosFlip(antes, medirTops(hermanos)), isSoft()))
}

/** Contenido nuevo (llegó la pregunta o la sesión siguió con otra): entra con fundido. */
function aparecer(el: HTMLElement | null) {
  if (!el || !seVe(el)) return
  const soft = isSoft()
  run(() => {
    gsap.killTweensOf(el)
    gsap.fromTo(
      el,
      { opacity: 0, y: soft ? 0 : 4 },
      { opacity: 1, y: 0, duration: soft ? DUR.suave : DUR.texto[1], ease: 'power3.out', overwrite: 'auto', clearProps: 'opacity,transform' },
    )
  })
}

function mandar(clave: string, r: RespuestaTarjeta) {
  if (bloqueado.value) return
  tocado.value = clave
  void responder(sid.value, r)
}

function tocarChip(i: number) {
  if (bloqueado.value) return
  const v = vista.value
  if (v.tipo === 'opciones') mandar(`opcion-${i}`, { tipo: 'opcion', i })
  else if (v.tipo === 'pasos') elegirPaso(i)
}

function elegirPaso(eleccion: number | string) {
  const v = vista.value
  if (v.tipo !== 'pasos') return
  const nuevas = [...elegidas.value]
  nuevas[paso.value] = eleccion
  elegidas.value = nuevas
  if (paso.value >= v.bloques.length - 1) {
    mandar(typeof eleccion === 'number' ? `opcion-${eleccion}` : 'texto', { tipo: 'pasos', elegidas: nuevas })
    return
  }
  const avanzar = () => {
    paso.value++
    borrador.value = ''
    libreAbierto.value = false
  }
  const el = contenido.value
  if (!el) return avanzar()
  run(() => fundirTexto(el, () => void acomodar(avanzar), isSoft()))
}

async function abrirLibre() {
  if (bloqueado.value) return
  await acomodar(() => (libreAbierto.value = true))
  inputLibre.value?.focus()
  const el = campoLibre.value
  if (el) run(() => plegar(el, true, isSoft()))
}

function cerrarLibre() {
  borrador.value = ''
  if (libreAbierto.value) void acomodar(() => (libreAbierto.value = false))
}

function mandarLibre() {
  const texto = borrador.value.trim()
  if (!texto || bloqueado.value) return
  if (vista.value.tipo === 'pasos') elegirPaso(texto)
  else mandar('texto', { tipo: 'texto', texto })
}

function teclaLibre(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    mandarLibre()
  } else if (e.key === 'Escape') {
    // Esc cierra el campo, no el panel.
    e.preventDefault()
    e.stopPropagation()
    cerrarLibre()
  }
}

function elegirValor(campo: string, i: number) {
  if (!bloqueado.value) valores[campo] = i
}

function enviarFormulario() {
  if (faltaAlgo.value || bloqueado.value) return
  const v: Valores = {}
  for (const [k, x] of Object.entries(valores)) if (x !== undefined && x !== '') v[k] = x
  mandar('enviar', { tipo: 'formulario', valores: v })
}

function abrir() {
  emit('abrir-sesion', sid.value)
}

// --- Salida ---

let reloj: ReturnType<typeof setTimeout> | undefined
let saliendo: Promise<void> | null = null
let desmontada = false

/** Sale con FLIP; una segunda llamada devuelve la misma salida. */
function irse(): Promise<void> {
  const el = raiz.value
  // Con el panel cerrado no se anima: GSAP sacaría la tarjeta del DOM para medirla.
  if (!el || !seVe(el)) return Promise.resolve()
  saliendo ??= run(() => salirTarjeta(el, bloquesHermanos(el), isSoft()))
  return saliendo
}

/** Desde el primer toque en "Mandarlo como mensaje" o "Descartar": los dos quedan deshabilitados. */
const yendo = ref(false)
/** La acción elegida, si todavía no corrió: se completa también si la tarjeta se desmonta durante la salida. */
let accionPendiente: (() => void) | null = null

function salirY(accion: () => void) {
  if (yendo.value) return
  yendo.value = true
  let hecha = false
  const una = () => {
    if (hecha) return
    hecha = true
    accionPendiente = null
    accion()
  }
  accionPendiente = una
  void irse().then(una)
}

function descartar() {
  const s = sid.value
  salirY(() => soltar(s))
}

function comoMensaje() {
  const s = sid.value
  salirY(() => ponerEnBarra(s, mandarComoMensaje(s)))
}

/** 5.7.3/5.7.4: el contenido se funde en "Enviado ✓" (o "Ya contestada"), una pausa y la tarjeta se va. */
function terminar(f: 'enviado' | 'ya-contestada') {
  clearTimeout(reloj)
  const poner = () =>
    void acomodar(() => (fin.value = f)).then(() => {
      const path = tilde.value
      if (f === 'enviado' && path && seVe(path)) run(() => dibujarTilde(path, isSoft()))
    })
  const el = contenido.value
  if (el && !fin.value && seVe(el)) run(() => fundirTexto(el, poner, isSoft()))
  else poner()
  const s = sid.value
  reloj = setTimeout(
    () => {
      if (!desmontada) void irse().then(() => soltar(s))
    },
    f === 'enviado' ? PAUSA_ENVIADO_MS : PAUSA_YA_CONTESTADA_MS,
  )
}

watch(
  fase,
  (f, previa) => {
    if (f === 'enviado' || f === 'ya-contestada') return terminar(f)
    if (f === 'lista') tocado.value = null
    if (previa === 'cargando' && f !== 'cargando') void acomodar(() => {}).then(() => aparecer(contenido.value))
  },
  { immediate: true },
)

// La sesión siguió con otra pregunta: se redibuja de cero, con fundido.
watch(
  () => est.value?.huella,
  (h, previa) => {
    if (previa === undefined || h === previa) return
    paso.value = 0
    elegidas.value = []
    for (const k of Object.keys(valores)) delete valores[k]
    libreAbierto.value = false
    if (fase.value === 'lista') aparecer(contenido.value)
  },
)

onBeforeUnmount(() => {
  desmontada = true
  clearTimeout(reloj)
  // El panel se cerró en medio de la salida: lo que Ando eligió no se pierde.
  accionPendiente?.()
})
</script>

<template>
  <article
    ref="raiz"
    class="tarjeta"
    :class="{ 'en-cola': fase === 'en-cola' }"
    data-bloque
    :data-sid="sesion.session_id"
    :aria-busy="fase === 'enviando' || fase === 'cargando' ? 'true' : undefined"
  >
    <NotchLugar :sesion="sesion" :madre="nivel === 0 ? madreTitulo : null" />
    <div class="cab">
      <AvatarAnillo class="dot" :id="sesion.pane_id" estado="tetoca" :urgente="sesion.traba" :size="16" />
      <NotchHijaMarca v-if="nivel > 0 && madreTitulo" :madre="madreTitulo" />
      <button
        type="button"
        class="titulo notch-toque"
        data-titulo
        :title="t('notch.tarjeta.abrirEnColmena')"
        :aria-label="t('notch.tarjeta.abrirTitulo', { titulo: sesion.titulo })"
        @click="abrir"
      >
        <span class="titulo-texto">{{ sesion.titulo }}</span>
        <svg class="titulo-flecha" width="10" height="10" viewBox="0 0 11 11" aria-hidden="true">
          <path d="M4.5 1.5h5v5M9.5 1.5L2 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <span v-if="fase === 'en-cola'" class="cola" data-en-cola>{{ t('notch.tarjeta.enCola') }}</span>
      <span v-else class="cuando">{{ ago(sesion.last_activity, now) }}</span>
    </div>

    <div ref="contenido" class="contenido">
      <p v-if="fin" class="fin" :class="fin" data-fin role="status">
        <svg v-if="fin === 'enviado'" class="tilde" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path ref="tilde" d="M2.5 7.4 5.6 10.4 11.5 3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>{{ fin === 'enviado' ? t('notch.tarjeta.enviado') : t('notch.tarjeta.yaContestada') }}</span>
      </p>

      <div v-else-if="vista.tipo === 'cargando'" class="esqueleto" data-esqueleto role="status" :aria-label="t('notch.tarjeta.cargando')">
        <span class="linea" />
        <span class="linea corta" />
        <span class="linea botones" />
      </div>

      <template v-else-if="fase === 'no-espera'">
        <p class="aviso">{{ t('notch.tarjeta.noEspera') }}</p>
        <p v-if="borrador" class="cita">{{ borrador }}</p>
        <div class="acciones">
          <button type="button" class="btn rec notch-toque" data-como-mensaje :disabled="yendo" @click="comoMensaje">{{ t('notch.tarjeta.comoMensaje') }}</button>
          <button type="button" class="btn notch-toque" data-descartar :disabled="yendo" @click="descartar">{{ t('notch.tarjeta.descartar') }}</button>
        </div>
      </template>

      <template v-else-if="fase === 'error'">
        <p v-if="pregunta" class="pregunta">{{ pregunta }}</p>
        <p class="error" role="alert">{{ est?.error }}</p>
        <div class="acciones">
          <button type="button" class="btn rec notch-toque" data-reintentar @click="reintentar(sesion.session_id)">{{ t('notch.tarjeta.reintentar') }}</button>
          <button type="button" class="btn notch-toque" data-abrir-colmena @click="abrir">{{ t('notch.tarjeta.abrirEnColmena') }}</button>
        </div>
      </template>

      <template v-else-if="chips">
        <p v-if="pasoActual" class="paso" data-paso>{{ t('notch.tarjeta.paso', { n: paso + 1, total: pasoActual.total }) }}</p>
        <p class="pregunta">{{ pregunta }}</p>
        <div v-if="!soloTexto" class="opciones" :class="{ apiladas }">
          <button
            v-for="(op, i) in chips.labels"
            :key="`${paso}-${i}`"
            type="button"
            class="btn notch-toque"
            :class="{ rec: i === chips.rec, girando: girando(`opcion-${i}`) }"
            data-opcion
            :disabled="bloqueado"
            @click="tocarChip(i)"
          >
            <span v-if="apiladas" class="n" aria-hidden="true">{{ i + 1 }}</span>
            <span class="lb">{{ op }}</span>
            <span v-if="girando(`opcion-${i}`)" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
          <button v-if="chips.libre && !libreAbierto" type="button" class="btn fantasma notch-toque" data-responder :disabled="bloqueado" @click="abrirLibre">
            {{ t('notch.tarjeta.responder') }}
          </button>
        </div>
        <div v-if="libreAbierto || soloTexto" ref="campoLibre" class="libre">
          <input
            ref="inputLibre"
            v-model="borrador"
            type="text"
            :placeholder="t('notch.tarjeta.escribiRespuesta')"
            :aria-label="t('notch.tarjeta.tuRespuesta')"
            :disabled="bloqueado"
            @keydown="teclaLibre"
          />
          <button
            type="button"
            class="btn rec notch-toque"
            :class="{ girando: girando('texto') }"
            :disabled="bloqueado || !borrador.trim()"
            @click="mandarLibre"
          >
            <span class="lb">{{ t('notch.tarjeta.enviar') }}</span>
            <span v-if="girando('texto')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
        </div>
      </template>

      <template v-else-if="formulario">
        <p v-if="formulario.titulo" class="pregunta">{{ formulario.titulo }}</p>
        <div v-for="c in formulario.campos" :key="c.id" class="campo" :data-campo="c.id">
          <p class="campo-pregunta">{{ c.pregunta }}</p>
          <div v-if="c.opciones.length" class="opciones">
            <button
              v-for="(o, i) in c.opciones"
              :key="i"
              type="button"
              class="btn chico notch-toque"
              :class="{ elegida: valores[c.id] === i }"
              :aria-pressed="valores[c.id] === i"
              :data-valor="i"
              :disabled="bloqueado"
              @click="elegirValor(c.id, i)"
            >
              {{ o.label }}
            </button>
          </div>
          <div v-else class="libre">
            <input v-model="valores[c.id]" type="text" :aria-label="c.pregunta" :disabled="bloqueado" @keydown.enter.prevent="enviarFormulario" />
          </div>
        </div>
        <div class="acciones">
          <button
            type="button"
            class="btn rec notch-toque"
            :class="{ girando: girando('enviar') }"
            data-enviar
            :disabled="bloqueado || faltaAlgo"
            @click="enviarFormulario"
          >
            <span class="lb">{{ t('notch.tarjeta.enviar') }}</span>
            <span v-if="girando('enviar')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
        </div>
      </template>

      <template v-else-if="vista.tipo === 'permiso'">
        <p class="pregunta">{{ vista.titulo }}</p>
        <p v-if="vista.detalle" class="detalle">{{ vista.detalle }}</p>
        <div class="acciones">
          <button
            v-if="vista.puedePermitir"
            type="button"
            class="btn rec notch-toque"
            :class="{ girando: girando('permitir') }"
            data-permitir
            :disabled="bloqueado"
            @click="mandar('permitir', { tipo: 'permiso', accion: 'permitir' })"
          >
            <span class="lb">{{ t('notch.tarjeta.permitir') }}</span>
            <span v-if="girando('permitir')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
          <button v-else type="button" class="btn rec notch-toque" data-ver-colmena @click="abrir">{{ t('notch.tarjeta.verEnColmena') }}</button>
          <button
            type="button"
            class="btn notch-toque"
            :class="{ girando: girando('rechazar') }"
            data-rechazar
            :disabled="bloqueado"
            @click="mandar('rechazar', { tipo: 'permiso', accion: 'rechazar' })"
          >
            <span class="lb">{{ t('notch.tarjeta.no') }}</span>
            <span v-if="girando('rechazar')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
        </div>
      </template>

      <template v-else-if="vista.tipo === 'pedido'">
        <p class="pregunta">{{ vista.titulo }}</p>
        <p v-if="vista.detalle" class="detalle">{{ vista.detalle }}</p>
        <p v-if="vista.donde" class="detalle">{{ vista.donde }}</p>
        <p v-if="vista.aviso" class="nota" role="status">{{ vista.aviso }}</p>
        <div class="acciones">
          <button
            v-if="!vista.sinLanzar"
            type="button"
            class="btn rec notch-toque"
            :class="{ peligro: vista.cierra, girando: girando('aceptar') }"
            data-pedido-aceptar
            :aria-label="vista.ariaAceptar"
            :disabled="bloqueado"
            @click="mandar('aceptar', { tipo: 'pedido', accion: 'aceptar' })"
          >
            <span class="lb">{{ vista.boton }}</span>
            <span v-if="girando('aceptar')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
          <button
            type="button"
            class="btn notch-toque"
            :class="{ girando: girando('rechazar') }"
            :aria-label="vista.ariaRechazar"
            :disabled="bloqueado"
            @click="mandar('rechazar', { tipo: 'pedido', accion: 'rechazar' })"
          >
            <span class="lb">{{ t('notch.tarjeta.no') }}</span>
            <span v-if="girando('rechazar')" class="spin" role="status" :aria-label="t('notch.tarjeta.enviando')" />
          </button>
        </div>
      </template>

      <template v-else-if="vista.tipo === 'abrir'">
        <p class="pregunta">{{ vista.pregunta || vista.motivo }}</p>
        <p v-if="vista.pregunta && vista.mas" class="detalle" data-mas>{{ t('notch.tarjeta.masPreguntas', { n: vista.mas }) }}</p>
        <div class="acciones">
          <button type="button" class="btn rec notch-toque" data-abrir-colmena @click="abrir">{{ t('notch.tarjeta.abrirEnColmena') }}</button>
        </div>
      </template>
    </div>
  </article>
</template>

<style scoped>
/* La tarjeta es neutra: lo que dice que espera es el anillo miel y el botón principal, no el fondo ni el borde
   (miel en todo pesaba más que la pregunta). */
.tarjeta {
  padding: 10px 12px 12px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
}

/* La línea del lugar queda alineada con el título (después del anillo). */
.tarjeta > .lugar {
  margin: 0 0 2px;
  padding-left: 17px;
}
.cab {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-size: var(--t-sm);
}
.dot {
  flex: none;
  align-self: center;
  margin: 0 -2px 0 -3px;
}
.titulo {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}
.titulo-texto {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.titulo-flecha {
  flex: none;
  color: var(--text-3);
  opacity: 0;
  transition: opacity 150ms ease;
}
.titulo:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--r-xs);
}
.titulo:hover .titulo-texto,
.titulo:focus-visible .titulo-texto {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.titulo:hover .titulo-flecha,
.titulo:focus-visible .titulo-flecha {
  opacity: 1;
}
.cuando,
.cola {
  flex: none;
  margin-left: auto;
  font-size: var(--t-xs);
  color: var(--text-3);
  white-space: nowrap;
}
.cola {
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--text-2);
  font-weight: 600;
}

/* 5.7.10: en cola, el contenido baja a .6 con un fundido de 150 ms y vuelve igual. */
.contenido {
  transition: opacity 150ms ease;
}
.tarjeta.en-cola .contenido {
  opacity: 0.6;
}

.pregunta {
  margin: 6px 0 8px;
  font-size: var(--t-md);
  line-height: 1.4;
  color: var(--text);
}
.paso {
  margin: 6px 0 -2px;
  font-size: var(--t-xs);
  font-weight: 600;
  color: var(--miel);
  font-variant-numeric: tabular-nums;
}
.detalle {
  margin: -4px 0 8px;
  padding: 4px 8px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: var(--t-xs);
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.nota {
  margin: 0 0 8px;
  font-size: var(--t-xs);
  color: var(--st-working);
}
.aviso {
  margin: 6px 0 4px;
  font-size: var(--t-md);
  color: var(--text-2);
}
.cita {
  margin: 0 0 8px;
  padding-left: 8px;
  border-left: 2px solid var(--miel);
  font-size: var(--t-sm);
  color: var(--text);
  overflow-wrap: anywhere;
}
.error {
  margin: 6px 0 8px;
  font-size: var(--t-sm);
  color: var(--danger);
}

.opciones,
.acciones {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.opciones.apiladas {
  flex-direction: column;
  align-items: stretch;
}

.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 32px;
  padding: 6px 12px;
  border: 0;
  border-radius: var(--r-md);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
  font: inherit;
  font-size: var(--t-sm);
  font-weight: 600;
  line-height: 1.3;
  color: var(--text);
  cursor: pointer;
}
.btn:hover:not(:disabled) {
  background: var(--surface-hover);
}
.btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.btn:disabled {
  cursor: default;
  opacity: 0.5;
}
.btn.girando:disabled {
  opacity: 1;
}
/* El principal: miel suave, sin relleno pleno. El texto se mezcla con --text para que se lea en los dos temas. */
.btn.rec {
  background: color-mix(in srgb, var(--miel) 20%, transparent);
  box-shadow: none;
  color: color-mix(in srgb, var(--miel) 78%, var(--text));
}
.btn.rec:hover:not(:disabled) {
  background: color-mix(in srgb, var(--miel) 26%, transparent);
}
.btn.rec.peligro {
  background: var(--danger);
  color: var(--danger-ink);
}
.btn.fantasma {
  background: transparent;
  box-shadow: none;
  color: var(--text-3);
  font-weight: 500;
}
.btn.fantasma:hover:not(:disabled) {
  background: transparent;
  color: var(--text);
}
.btn.chico {
  min-height: 26px;
  padding: 4px 10px;
  font-weight: 500;
}
.btn.elegida {
  background: var(--miel-soft);
  box-shadow: var(--sombra-aro-bloqueado);
}
/* El spinner va en el lugar del texto, sin cambiar el ancho del botón. */
.btn.girando .lb,
.btn.girando .n {
  visibility: hidden;
}
.btn .spin {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 12px;
  height: 12px;
}
.opciones.apiladas .btn {
  justify-content: flex-start;
  text-align: left;
  font-weight: 500;
}
.opciones.apiladas .btn.rec {
  font-weight: 600;
}
.opciones.apiladas .n {
  flex: none;
  width: 14px;
  font-size: var(--t-xs);
  font-variant-numeric: tabular-nums;
  text-align: center;
  opacity: 0.7;
}

.libre {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.libre input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--r-md);
  background: var(--bg);
  box-shadow: var(--sombra-aro-2);
  font: inherit;
  font-size: var(--t-sm);
  color: var(--text);
}

.campo + .campo {
  margin-top: 8px;
}
.campo-pregunta {
  margin: 0 0 6px;
  font-size: var(--t-sm);
  color: var(--text-2);
}
.campo .libre {
  margin-top: 0;
}
.campo + .acciones {
  margin-top: 10px;
}

.fin {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  font-size: var(--t-sm);
  font-weight: 600;
}
.fin.enviado {
  color: var(--st-done);
}
.fin.ya-contestada {
  color: var(--text-3);
}

.esqueleto {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 7px;
  padding-top: 8px;
}
.esqueleto .linea {
  height: 10px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
}
.esqueleto .corta {
  width: 60%;
}
.esqueleto .botones {
  width: 45%;
  height: 26px;
  margin-top: 3px;
  border-radius: var(--r-md);
}
</style>
