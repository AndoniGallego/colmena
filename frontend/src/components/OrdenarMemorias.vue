<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ApiError } from '../api/types'
import { httpEngramOrdenApi as api, type BorradorJunta, type GrupoParecidas, type MemoriaEngram, type PanoramaEngram } from '../api/engramOrdenApi'
import { mensajeError } from '../lib/errores'
import { haptic } from '../motion'
import { t } from '../i18n'
import Icon from './Icon.vue'
import ConfirmSheet from './ConfirmSheet.vue'
import MemoriaItem from './MemoriaItem.vue'

type Pendiente =
  | { tipo: 'descartar'; m: MemoriaEngram }
  | { tipo: 'archivar'; cuantos: number; dias: number }
  | { tipo: 'juntar'; ids: number[]; b: BorradorJunta }

const p = ref<PanoramaEngram | null>(null)
const error = ref<string | null>(null)
const aviso = ref<string | null>(null)
/** id de la memoria en curso, o la tarea larga ('parecidas', 'buscar', 'borrador:<tema>'). */
const ocupado = ref<number | string | null>(null)
const pendiente = ref<Pendiente | null>(null)
const confirmando = ref(false)
const grupos = ref<GrupoParecidas[] | null>(null)
const notaParecidas = ref('')
const q = ref('')
const resultados = ref<MemoriaEngram[] | null>(null)
const tituloEl = ref<HTMLElement | null>(null)

const claveGrupo = (g: GrupoParecidas) => g.items.map((i) => i.id).join('-')
const sobre = (accion: string, m: MemoriaEngram) => t('secciones.orden.sobre', { accion, titulo: m.titulo })

/** Si el botón con foco desapareció con su memoria, el foco vuelve al título en vez de perderse. */
async function cuidarFoco() {
  await nextTick()
  const a = document.activeElement
  if (!a || a === document.body || !a.isConnected) tituloEl.value?.focus()
}

const hoja = computed(() => {
  const x = pendiente.value
  if (!x) return { titulo: '', boton: '', ocupado: '' }
  if (x.tipo === 'descartar') return { titulo: t('secciones.orden.descartarTitulo', { titulo: x.m.titulo }), boton: t('secciones.orden.descartar'), ocupado: t('secciones.orden.descartando') }
  if (x.tipo === 'archivar') return { titulo: t('secciones.orden.archivarTitulo', { n: x.cuantos }, x.cuantos), boton: t('secciones.orden.archivar'), ocupado: t('secciones.orden.archivando') }
  return { titulo: t('secciones.orden.juntarTitulo'), boton: t('secciones.orden.juntar'), ocupado: t('secciones.orden.juntando') }
})

function texto(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.detail && !e.sinCuerpo && e.status !== 401 && e.status !== 403) return e.detail
  return mensajeError(e, fallback)
}

async function cargar() {
  try {
    p.value = await api.panorama()
    error.value = null
  } catch (e) {
    error.value = texto(e, t('secciones.orden.errorLeer'))
  }
}

function sacarDeListas(ids: number[]) {
  if (resultados.value) resultados.value = resultados.value.filter((r) => !ids.includes(r.id))
  if (grupos.value) grupos.value = grupos.value.filter((g) => !g.items.some((i) => ids.includes(i.id)))
}

async function hacer(id: number, fn: () => Promise<void>, despues?: () => void) {
  if (ocupado.value !== null) return
  ocupado.value = id
  aviso.value = null
  haptic(10)
  try {
    await fn()
    despues?.()
    await cargar()
    await cuidarFoco()
  } catch (e) {
    aviso.value = texto(e, t('secciones.orden.noPudo'))
  } finally {
    ocupado.value = null
  }
}

function fijar(m: MemoriaEngram, si: boolean) {
  return hacer(m.id, () => api.fijar(m.id, si), () => {
    const r = resultados.value?.find((x) => x.id === m.id)
    if (r) r.fijada = si
  })
}
const revisada = (m: MemoriaEngram) => hacer(m.id, () => api.revisada(m.id))

async function confirmar() {
  const x = pendiente.value
  if (!x || confirmando.value) return
  confirmando.value = true
  try {
    if (x.tipo === 'descartar') {
      await api.descartar(x.m.id)
      sacarDeListas([x.m.id])
      aviso.value = t('secciones.orden.descarte', { titulo: x.m.titulo })
    } else if (x.tipo === 'archivar') {
      const r = await api.archivar(x.dias)
      aviso.value = r.archivados
        ? `${t('secciones.orden.archive', { n: r.archivados }, r.archivados)}${r.respaldo ? ` ${t('secciones.orden.respaldo', { ruta: r.respaldo })}` : ''}`
        : t('secciones.orden.noQuedaban')
    } else {
      await api.juntar(x.ids, x.b)
      sacarDeListas(x.ids)
      aviso.value = t('secciones.orden.junte', { n: x.ids.length, titulo: x.b.titulo })
    }
    haptic(12)
    pendiente.value = null
    await cargar()
    await cuidarFoco()
  } catch (e) {
    aviso.value = texto(e, t('secciones.orden.noPudo'))
    pendiente.value = null
  } finally {
    confirmando.value = false
  }
}

async function buscarParecidas() {
  if (ocupado.value !== null) return
  ocupado.value = 'parecidas'
  aviso.value = null
  notaParecidas.value = ''
  try {
    const r = await api.parecidas()
    grupos.value = r.grupos
    notaParecidas.value = r.nota
  } catch (e) {
    aviso.value = texto(e, t('secciones.orden.noParecidas'))
  } finally {
    ocupado.value = null
  }
}

async function juntar(g: GrupoParecidas) {
  if (ocupado.value !== null) return
  ocupado.value = `borrador:${claveGrupo(g)}`
  aviso.value = null
  const ids = g.items.map((i) => i.id)
  try {
    pendiente.value = { tipo: 'juntar', ids, b: await api.borrador(ids) }
  } catch (e) {
    aviso.value = texto(e, t('secciones.orden.noTextoUnido'))
  } finally {
    ocupado.value = null
  }
}

async function buscar() {
  const buscado = q.value.trim()
  if (buscado.length < 2 || ocupado.value !== null) return
  ocupado.value = 'buscar'
  aviso.value = null
  try {
    resultados.value = await api.buscar(buscado)
  } catch (e) {
    aviso.value = texto(e, t('secciones.orden.noBuscar'))
  } finally {
    ocupado.value = null
  }
}


onMounted(cargar)
</script>

<template>
  <div class="card om">
    <div class="om-cab">
      <h3 ref="tituloEl" class="om-t" tabindex="-1">{{ t('secciones.orden.titulo') }}</h3>
      <small v-if="p" class="om-sub">{{ t('secciones.orden.enEngram', { n: p.total }, p.total) }}</small>
    </div>

    <div v-if="error" class="om-error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="btn hit" @click="cargar">{{ t('secciones.orden.reintentar') }}</button>
    </div>
    <p v-else-if="!p" class="om-vacio">{{ t('secciones.memoria.cargando') }}</p>

    <template v-else>
      <section class="om-sec fijadas">
        <h4>{{ t('secciones.orden.fijadas') }} <span class="n">{{ p.fijadas.length }}</span></h4>
        <p class="om-ayuda">{{ t('secciones.orden.fijadasAyuda') }}</p>
        <ul v-if="p.fijadas.length" class="om-lista">
          <MemoriaItem v-for="m in p.fijadas" :key="m.id" :m="m">
            <button type="button" class="btn hit" :disabled="ocupado !== null" :aria-label="sobre(t('secciones.orden.desfijar'), m)" @click="fijar(m, false)">{{ t('secciones.orden.desfijar') }}</button>
          </MemoriaItem>
        </ul>
        <p v-else class="om-vacio">{{ t('secciones.orden.ningunaFijada') }}</p>
      </section>

      <section v-if="p.sugeridas.length" class="om-sec sugeridas">
        <h4>{{ t('secciones.orden.paraFijar') }} <span class="n">{{ p.sugeridas.length }}</span></h4>
        <p class="om-ayuda">{{ t('secciones.orden.paraFijarAyuda') }}</p>
        <ul class="om-lista">
          <MemoriaItem v-for="m in p.sugeridas" :key="m.id" :m="m">
            <button type="button" class="btn hit" :disabled="ocupado !== null" :aria-label="sobre(t('secciones.orden.fijar'), m)" @click="fijar(m, true)">{{ t('secciones.orden.fijar') }}</button>
          </MemoriaItem>
        </ul>
      </section>

      <section v-if="p.vencidas_total" class="om-sec vencidas">
        <h4>{{ t('secciones.orden.paraRevisar') }} <span class="n">{{ p.vencidas_total }}</span></h4>
        <p class="om-ayuda">
          {{ t('secciones.orden.vencidaAyuda') }}
          <template v-if="p.vencidas_total > p.vencidas.length">{{ t('secciones.orden.muestroViejas', { n: p.vencidas.length }) }}</template>
        </p>
        <ul class="om-lista">
          <MemoriaItem v-for="m in p.vencidas" :key="m.id" :m="m">
            <button type="button" class="btn hit" :disabled="ocupado !== null" :aria-label="sobre(t('secciones.orden.sigueValiendo'), m)" @click="revisada(m)">{{ t('secciones.orden.sigueValiendo') }}</button>
            <button type="button" class="btn danger hit" :disabled="ocupado !== null" :aria-label="sobre(t('secciones.orden.descartar'), m)" @click="pendiente = { tipo: 'descartar', m }">{{ t('secciones.orden.descartar') }}</button>
          </MemoriaItem>
        </ul>
      </section>

      <section class="om-sec resumenes">
        <div class="om-fila">
          <span class="om-fila-txt">
            {{ t('secciones.orden.resumenesViejos') }}
            <small v-if="p.resumenes_viejos">{{ t('secciones.orden.hayResumenes', { n: p.resumenes_viejos, dias: p.dias }, p.resumenes_viejos) }}</small>
            <small v-else>{{ t('secciones.orden.noHayResumenes', { dias: p.dias }) }}</small>
          </span>
          <button
            type="button"
            class="btn hit"
            :disabled="ocupado !== null || !p.resumenes_viejos"
            @click="pendiente = { tipo: 'archivar', cuantos: p.resumenes_viejos, dias: p.dias }"
          >
            <Icon name="broom" :size="14" /> {{ t('secciones.orden.archivar') }}
          </button>
        </div>
      </section>

      <section class="om-sec parecidas">
        <div class="om-fila">
          <span class="om-fila-txt">
            {{ t('secciones.orden.parecidas') }}
            <small>{{ t('secciones.orden.parecidasAyuda') }}</small>
          </span>
          <button type="button" class="btn hit" :disabled="ocupado !== null" @click="buscarParecidas">
            <span v-if="ocupado === 'parecidas'" class="spin" aria-hidden="true" />
            {{ ocupado === 'parecidas' ? t('secciones.orden.mirando') : t('secciones.orden.buscarParecidas') }}
          </button>
        </div>
        <p v-if="notaParecidas" class="nota-ia">{{ notaParecidas }}</p>
        <p v-if="grupos && !grupos.length" class="om-vacio">{{ t('secciones.orden.sinRepetidas') }}</p>
        <ul v-else-if="grupos" class="grupos">
          <li v-for="g in grupos" :key="claveGrupo(g)" class="grupo">
            <div class="grupo-cab">
              <span class="grupo-t">{{ g.tema }}</span>
              <button type="button" class="btn hit" :disabled="ocupado !== null" :aria-label="t('secciones.orden.juntarTema', { tema: g.tema })" @click="juntar(g)">
                <span v-if="ocupado === `borrador:${claveGrupo(g)}`" class="spin" aria-hidden="true" />
                {{ ocupado === `borrador:${claveGrupo(g)}` ? t('secciones.orden.armando') : t('secciones.orden.juntar') }}
              </button>
            </div>
            <ul class="grupo-items">
              <li v-for="i in g.items" :key="i.id">{{ i.titulo }}</li>
            </ul>
          </li>
        </ul>
      </section>

      <section class="om-sec buscar">
        <h4>{{ t('secciones.orden.buscar') }}</h4>
        <form class="om-form" role="search" @submit.prevent="buscar">
          <input
            v-model="q"
            type="search"
            enterkeyhint="search"
            autocomplete="off"
            spellcheck="false"
            maxlength="100"
            :placeholder="t('secciones.orden.placeholder')"
            :aria-label="t('secciones.orden.buscarMemorias')"
          />
          <button type="submit" class="btn hit" :disabled="ocupado !== null || q.trim().length < 2">{{ t('secciones.orden.buscar') }}</button>
        </form>
        <p v-if="resultados && !resultados.length" class="om-vacio">{{ t('secciones.orden.nada') }}</p>
        <ul v-else-if="resultados" class="om-lista resultados">
          <MemoriaItem v-for="m in resultados" :key="m.id" :m="m">
            <button type="button" class="btn hit" :disabled="ocupado !== null"           :aria-label="sobre(m.fijada ? t('secciones.orden.desfijar') : t('secciones.orden.fijar'), m)" @click="fijar(m, !m.fijada)">{{ m.fijada ? t('secciones.orden.desfijar') : t('secciones.orden.fijar') }}</button>
            <button type="button" class="btn danger hit" :disabled="ocupado !== null" :aria-label="sobre(t('secciones.orden.descartar'), m)" @click="pendiente = { tipo: 'descartar', m }">{{ t('secciones.orden.descartar') }}</button>
          </MemoriaItem>
        </ul>
      </section>
    </template>

    <Transition name="aviso">
      <p v-if="aviso" class="aviso" role="status">{{ aviso }}</p>
    </Transition>
  </div>

  <ConfirmSheet
    :open="!!pendiente"
    :busy="confirmando"
    :title="hoja.titulo"
    :confirm-label="hoja.boton"
    :busy-label="hoja.ocupado"
    @confirm="confirmar"
    @cancel="pendiente = null"
  >
    <template v-if="pendiente?.tipo === 'descartar'">
      {{ t('secciones.orden.descartarCuerpo') }}
    </template>
    <template v-else-if="pendiente?.tipo === 'archivar'">
      {{ t('secciones.orden.archivarCuerpo', { dias: pendiente.dias }) }}
    </template>
    <template v-else-if="pendiente?.tipo === 'juntar'">
      <span class="previa-t">{{ pendiente.b.titulo }}</span>
      <span class="previa">{{ pendiente.b.contenido }}</span>
      <span v-if="pendiente.b.nota" class="previa-nota nota-ia">{{ pendiente.b.nota }}</span>
      <span class="previa-nota">{{ t('secciones.orden.originales', { n: pendiente.ids.length }) }}</span>
    </template>
  </ConfirmSheet>
</template>

<style scoped>
.card { min-width: 0; border-radius: var(--r-card); background: var(--surface); box-shadow: var(--sombra-aro); }
.om { margin-top: 16px; padding: 16px 18px 14px; }
.om-cab { display: grid; gap: 3px; padding-bottom: 4px; }
.om-t:focus { outline: none; }
.om-t:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--r-sm); }
.om-t { margin: 0; font-size: var(--t-base); font-weight: 600; color: var(--text); text-wrap: balance; }
.om-sub { font-size: var(--t-sm); color: var(--text-3); font-variant-numeric: tabular-nums; }
.om-sec { padding: 16px 0 4px; border-top: 1px solid var(--line); margin-top: 12px; }
.om-sec h4 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--t-lg); font-weight: 560; color: var(--text); text-wrap: balance; }
.n { font-size: var(--t-sm); font-weight: 500; color: var(--text-3); font-variant-numeric: tabular-nums; }
.om-ayuda { margin: 3px 0 0; font-size: var(--t-sm); line-height: 1.4; color: var(--text-4); text-wrap: pretty; }
.om-vacio { margin: 10px 0 6px; font-size: var(--t-md); color: var(--text-3); text-wrap: pretty; }
.om-lista { list-style: none; margin: 4px 0 0; padding: 0; }
.om-fila { display: flex; flex-direction: column; align-items: stretch; gap: 12px; }
.om-fila-txt { display: grid; gap: 3px; font-size: var(--t-lg); font-weight: 560; color: var(--text); min-width: 0; }
.om-fila-txt small { font-size: var(--t-sm); font-weight: 400; line-height: 1.4; color: var(--text-4); text-wrap: pretty; }
.om-error { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; font-size: var(--t-md); color: var(--text-2); }
.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: var(--h-md);
  padding: 0 14px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  font-weight: 580;
  color: var(--text-2);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
  transition: background 0.2s, scale 0.3s var(--spring), opacity 0.2s;
}
.btn:active { scale: var(--press-scale); }
.btn:disabled { opacity: 0.5; pointer-events: none; }
.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.btn.danger { color: var(--danger); background: var(--danger-soft); box-shadow: none; }
@media (hover: hover) and (pointer: fine) {
  .btn:hover { background: var(--surface-hover); }
}
.grupos { list-style: none; display: grid; gap: 10px; margin: 12px 0 4px; padding: 0; }
.grupo { padding: 12px 14px; border-radius: var(--r-lg); background: var(--bg-2); box-shadow: var(--sombra-aro-2); min-width: 0; }
.grupo-cab { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.grupo-t { min-width: 0; font-size: var(--t-lg); font-weight: 560; color: var(--text); overflow-wrap: anywhere; text-wrap: pretty; }
.grupo-cab .btn { flex: none; }
.grupo-items { margin: 8px 0 0; padding-left: 18px; font-size: var(--t-sm); line-height: 1.5; color: var(--text-3); overflow-wrap: anywhere; }
.om-form { display: flex; gap: 8px; margin-top: 10px; }
.om-form input {
  flex: 1;
  min-width: 0;
  height: var(--h-md);
  padding: 0 12px;
  border: 0;
  border-radius: var(--r-md);
  font: inherit;
  font-size: 16px;
  color: var(--text);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
}
.om-form input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.om-form .btn { flex: none; }
.spin {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: var(--r-circulo);
  border: 1.5px solid var(--accent);
  border-right-color: transparent;
  animation: giro 0.8s linear infinite;
}
@keyframes giro { to { transform: rotate(360deg); } }
:root[data-motion='soft'] .spin { animation-duration: 2.4s; }
.previa-t { display: block; margin-bottom: 6px; font-weight: 600; color: var(--text); overflow-wrap: anywhere; }
.previa {
  display: block;
  max-height: 40dvh;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 10px 12px;
  border-radius: var(--r-md);
  background: var(--bg-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  text-align: left;
}
.previa-nota { display: block; margin-top: 8px; }
.nota-ia { margin: 6px 0 0; font-size: var(--t-sm); color: var(--text-4); text-wrap: pretty; }
.aviso { margin: 14px 0 0; padding: 9px 12px; border-radius: var(--r-md); font-size: var(--t-md); color: var(--text-2); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); overflow-wrap: anywhere; }
.aviso-enter-active { transition: opacity 0.25s, transform 0.4s var(--spring); }
.aviso-leave-active { transition: opacity 0.15s; }
.aviso-enter-from { opacity: 0; transform: translateY(-4px); }
.aviso-leave-to { opacity: 0; }
:root[data-motion='soft'] .aviso-enter-from { transform: none; }
@media (min-width: 1024px) {
  .om-fila { flex-direction: row; align-items: center; justify-content: space-between; gap: 24px; }
  .om-fila .btn { flex: none; }
}
</style>
