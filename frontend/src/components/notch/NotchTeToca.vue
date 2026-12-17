<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { t } from '../../i18n'
import { cmpTeToca, type SesionNotch } from '../../lib/notchCeldas'
import { ordenarConHijas, tituloDeMadre } from '../../lib/notchHijas'
import { animarFlip, desplazamientosFlip, entrarTarjeta, irATarjeta, medirTops, plegar, pulsoTarjeta } from '../../lib/notchMovimientoPanel'
import { MAX_TARJETAS } from '../../lib/notchTarjeta'
import { isSoft, useGsap } from '../../motion'
import { pulsarTarjeta, soltar, tarjetas } from '../../state/notchTarjetas'
import NotchTarjeta, { bloquesHermanos } from './NotchTarjeta.vue'
import { entrarJuntas, marcarEntrando, seVe } from './notchDesplegable'

const props = defineProps<{ sesiones: SesionNotch[]; now: number }>()
const emit = defineEmits<{ 'abrir-sesion': [sid: string] }>()

const { run } = useGsap()
const raiz = ref<HTMLElement | null>(null)
const resto = ref<HTMLElement | null>(null)
const desplegada = ref(false)

/** Lo último que se vio de cada sesión que esperaba: la tarjeta respondida lo sigue mostrando mientras sale. */
const vistas = reactive(new Map<string, SesionNotch>())

watch(
  () => props.sesiones,
  (list) => {
    for (const s of list) if (s.estado === 'te-toca') vistas.set(s.session_id, s)
    for (const sid of [...vistas.keys()]) if (!tarjetas.has(sid) && !list.some((s) => s.session_id === sid && s.estado === 'te-toca')) vistas.delete(sid)
  },
  { immediate: true },
)

/**
 * Las que esperan y las que ya no esperan pero tienen su tarjeta en pie (respondida que sale, o con algo escrito):
 * esas se quedan hasta que la tarjeta se suelta.
 */
const lista = computed(() => {
  const esperan = props.sesiones.filter((s) => s.estado === 'te-toca')
  const ids = new Set(esperan.map((s) => s.session_id))
  const retenidas = [...vistas.values()].filter((s) => !ids.has(s.session_id) && tarjetas.has(s.session_id))
  return ordenarConHijas([...esperan, ...retenidas].sort(cmpTeToca))
})

const madreDe = (s: SesionNotch) => tituloDeMadre(s, props.sesiones)

const primeras = computed(() => lista.value.slice(0, MAX_TARJETAS))
const demas = computed(() => lista.value.slice(MAX_TARJETAS))

watch(
  () => demas.value.length,
  (n) => {
    if (!n) desplegada.value = false
  },
)

const mostradas = computed(() => (desplegada.value ? lista.value : primeras.value).map((x) => x.sesion.session_id))
/** Las tarjetas que ya estaban en pantalla: solo las nuevas entran animadas. */
let vistasAntes = new Set<string>()
let montado = false

function elDe(sid: string): HTMLElement | null {
  const els = raiz.value?.querySelectorAll<HTMLElement>('[data-sid]') ?? []
  return [...els].find((e) => e.dataset.sid === sid) ?? null
}

watch(
  mostradas,
  (sids) => {
    const nuevas = montado ? sids.filter((s) => !vistasAntes.has(s)) : []
    vistasAntes = new Set(sids)
    // Con el panel cerrado no se anima: GSAP sacaría la tarjeta del DOM para medirla y desordenaría la lista.
    const els = nuevas.map(elDe).filter((el): el is HTMLElement => !!el && seVe(el))
    const soft = isSoft()
    if (els.length === 1) marcarEntrando(els, run(() => entrarTarjeta(els[0], bloquesHermanos(els[0]), soft)))
    else if (els.length > 1) run(() => entrarJuntas(els, soft))
  },
  { flush: 'post' },
)

onMounted(() => {
  vistasAntes = new Set(mostradas.value)
  montado = true
  // Al abrir: lo que terminó con el panel cerrado no se muestra saliendo; se suelta. Lo escrito sí se queda.
  const esperan = new Set(props.sesiones.filter((s) => s.estado === 'te-toca').map((s) => s.session_id))
  for (const [sid, tj] of tarjetas) {
    if (!esperan.has(sid) && (tj.fase === 'enviado' || tj.fase === 'ya-contestada')) soltar(sid)
  }
})

/** "y N más": el resto se despliega con sus renglones en cascada y lo de abajo baja con FLIP. */
async function desplegar(): Promise<void> {
  if (desplegada.value) return
  const ancla = raiz.value
  const hermanos = ancla ? bloquesHermanos(ancla) : []
  const antes = medirTops(hermanos)
  for (const x of demas.value) vistasAntes.add(x.sesion.session_id)
  desplegada.value = true
  await nextTick()
  const soft = isSoft()
  const el = resto.value
  run(() => {
    if (el) plegar(el, true, soft)
    animarFlip(desplazamientosFlip(antes, medirTops(hermanos)), soft)
  })
}

// La barra pide mostrar una tarjeta (pregunta pendiente): se despliega si estaba escondida, se la lleva a la vista y pulsa.
watch(pulsarTarjeta, async (p) => {
  if (!p) return
  const i = lista.value.findIndex((x) => x.sesion.session_id === p.sid)
  if (i < 0) return
  if (i >= MAX_TARJETAS) await desplegar()
  await nextTick()
  const el = elDe(p.sid)
  if (!el) return
  const cuerpo = el.closest<HTMLElement>('.cuerpo') ?? raiz.value ?? el
  const soft = isSoft()
  run(() => {
    irATarjeta(cuerpo, el, soft)
    pulsoTarjeta(el, soft)
  })
})
</script>

<template>
  <section v-if="lista.length" ref="raiz" class="te-toca" data-te-toca :aria-label="t('notch.panel.teToca')">
    <h3 class="titulo" data-bloque>{{ t('notch.panel.teToca') }}</h3>
    <div class="tarjetas">
      <NotchTarjeta
        v-for="x in primeras"
        :key="x.sesion.session_id"
        :sesion="x.sesion"
        :nivel="x.nivel"
        :madre-titulo="madreDe(x.sesion)"
        :now="now"
        @abrir-sesion="emit('abrir-sesion', $event)"
      />
      <div v-if="desplegada && demas.length" ref="resto" class="resto">
        <NotchTarjeta
          v-for="x in demas"
          :key="x.sesion.session_id"
          :sesion="x.sesion"
          :nivel="x.nivel"
          :madre-titulo="madreDe(x.sesion)"
          :now="now"
          @abrir-sesion="emit('abrir-sesion', $event)"
        />
      </div>
    </div>
    <button v-if="demas.length && !desplegada" type="button" class="mas notch-toque" data-mas data-bloque @click="desplegar">
      {{ t('notch.panel.mas', { n: demas.length }) }}
    </button>
  </section>
</template>

<style scoped>
/* Los títulos de sección son texto de la interfaz, no rótulos: sin mayúsculas, sin mono ni letras espaciadas
   (mismo estilo en Te toca, Trabajando y Hoy). Más aire arriba que abajo, así el título se pega a lo suyo. */
.titulo {
  margin: 0;
  padding: 6px 4px 8px;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--text-2);
}
/* La tarjeta que sale queda absoluta en su lugar (salirTarjeta): el contenedor la ubica. */
.tarjetas {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}
.resto {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}
/* Alineado con "Ver las N sesiones" de Trabajando (mismo padding, sin margen extra). */
.mas {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  min-height: 32px;
  margin: 2px 0 0;
  padding: 0 8px;
  border: 0;
  border-radius: var(--r-pill);
  background: transparent;
  font: inherit;
  font-size: var(--t-xs);
  font-weight: 500;
  color: var(--text-3);
  cursor: pointer;
}
.mas:hover {
  color: var(--text);
}
.mas:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>
