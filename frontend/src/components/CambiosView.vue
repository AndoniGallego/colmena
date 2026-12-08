<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { mover, teclaMovimiento } from '../lib/cambios'
import { parseDiff } from '../lib/diff'
import {
  armarMensaje, etiquetaRango, largoEstimado, limites, MAX_COMENTARIOS, MAX_MENSAJE, rangoDe, seleccionable, tocar, yaNoEsta,
  type RangoDiff, type Seleccion,
} from '../lib/diffComentarios'
import { cambios, cargarArchivo, cargarCambios, elegirAlcance, elegirBase, revisarFirma } from '../state/cambios'
import { agregar, editar, faseDe, mandar, pendientes, quitar, sincronizar } from '../state/diffComentarios'
import { irAMr, mrDeSesion } from '../state/mrs'
import CambiosBaseSheet from './CambiosBaseSheet.vue'
import CambiosCabecera from './CambiosCabecera.vue'
import CambiosCommit from './CambiosCommit.vue'
import CambiosLista from './CambiosLista.vue'
import DiffComentarioForm from './DiffComentarioForm.vue'
import DiffComentarioSheet from './DiffComentarioSheet.vue'
import DiffComentariosLista from './DiffComentariosLista.vue'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'

const props = defineProps<{ sid: string; desktop: boolean; status?: string }>()

const root = ref<HTMLElement | null>(null)
const sel = ref('')
const enDiff = ref(false)
const ajustar = ref(!props.desktop)
const baseAbierta = ref(false)
const mandadoTrabajando = ref(false)
const copiado = ref(false)

const data = computed(() => cambios.data)
const archivos = computed(() => data.value?.archivos ?? [])
/** Mismo orden que la lista: los generados al final. */
const orden = computed(() => [...archivos.value.filter((a) => !a.generado), ...archivos.value.filter((a) => a.generado)])
const idx = computed(() => orden.value.findIndex((a) => a.path === sel.value))
const actual = computed(() => (idx.value >= 0 ? orden.value[idx.value] : null))
const diffActual = computed(() => (actual.value ? cambios.diffs[actual.value.path] : undefined))
const lineas = computed(() => parseDiff(diffActual.value?.diff ?? ''))
const mr = computed(() => mrDeSesion(props.sid))
const trabajando = computed(() => props.status === 'working')
/** Revisar (diff y comentarios) o Commitear (preparar por partes y commitear). */
const modo = ref<'revisar' | 'commitear'>('revisar')

const selec = ref<Seleccion | null>(null)
const form = ref<{ rango: RangoDiff; ultimo: number; editId: string } | null>(null)
const texto = ref('')
const listaAbierta = ref(false)
const avisoLocal = ref('')

const pend = computed(() => pendientes(props.sid))
const fase = computed(() => faseDe(props.sid))
const ctx = computed(() => ({ alcance: data.value?.alcance ?? 'todo', base: data.value?.base ?? '', head: data.value?.head ?? '' }))
const rangoSel = computed(() => {
  if (!selec.value) return null
  const [a, b] = limites(selec.value)
  return rangoDe(lineas.value, a, b)
})
/** Lo que viaja en el próximo envío: de a MAX_COMENTARIOS; el resto queda para después. */
const tanda = computed(() => pend.value.slice(0, MAX_COMENTARIOS))
const demasiado = computed(() => largoEstimado(tanda.value, ctx.value) > MAX_MENSAJE)
/** Comentarios que ya no encajan con lo que se ve: se marcan, no se borran. */
const fuera = computed(() => {
  const paths = new Set(archivos.value.map((a) => a.path))
  const out = new Set<string>()
  for (const c of pend.value) {
    const d = cambios.diffs[c.path]
    if (yaNoEsta(c, paths, d && !d.loading && !d.error ? d.diff : undefined)) out.add(c.id)
  }
  return data.value ? out : new Set<string>()
})
/** Los que no encajan dentro de la tanda: esos frenan Mandar; los de después se marcan en la lista. */
const fueraTanda = computed(() => tanda.value.filter((c) => fuera.value.has(c.id)).length)
const cuenta = computed(() => (pend.value.length > tanda.value.length ? t('cambios.cuenta', { n: tanda.value.length, total: pend.value.length }) : `${pend.value.length}`))
const cerrada = computed(() => fase.value.fase === 'error' && (fase.value.original ?? fase.value.error).includes('ya no está abierta'))
const errorEnvio = computed(() => (props.status === 'blocked' && fase.value.fase === 'error' ? t('cambios.bloqueada') : fase.value.error))
const textoMandar = computed(() => (trabajando.value ? t('cambios.mandar.trabajando', { cuenta: cuenta.value }) : t('cambios.mandar.normal', { cuenta: cuenta.value })))
const noSePuedeMandar = computed(() => demasiado.value || fueraTanda.value > 0 || fase.value.fase === 'enviando')
const ultimoForm = computed(() => (form.value ? Math.min(form.value.ultimo, lineas.value.length - 1) : -1))
const etiquetaForm = computed(() => (form.value ? `${actual.value?.path ?? ''}:${etiquetaRango(form.value.rango)}` : ''))
const vacio = computed(() => {
  const a = data.value?.alcance ?? 'todo'
  if (a.startsWith('commit:')) return t('cambios.vacio.commit')
  if (a === 'sin_commitear') return t('cambios.vacio.sinCommitear')
  return t('cambios.vacio.base', { base: data.value?.base || t('cambios.vacio.laBase') })
})

/** Por índice de línea: los comentarios pendientes de este archivo que la cubren (el último trae el chip). */
const marcas = computed(() => {
  const out = new Map<number, { n: number; id: string; ultimo: boolean }[]>()
  const path = actual.value?.path
  pend.value.forEach((c, k) => {
    if (c.path !== path) return
    const idxs: number[] = []
    lineas.value.forEach((l, i) => {
      const n = c.lado === 'nuevo' ? l.b : l.k === 'del' ? l.a : null
      if (n !== null && n >= c.desde && n <= c.hasta) idxs.push(i)
    })
    idxs.forEach((i, j) => out.set(i, [...(out.get(i) ?? []), { n: k + 1, id: c.id, ultimo: j === idxs.length - 1 }]))
  })
  return out
})

const enSel = (i: number) => !!selec.value && i >= limites(selec.value)[0] && i <= limites(selec.value)[1]

function marcarLinea(i: number, extender = false) {
  if (form.value || !seleccionable(lineas.value[i])) return
  const sig = extender && selec.value ? { ancla: selec.value.ancla, fin: i } : tocar(selec.value, i)
  const [a, b] = limites(sig)
  if (!rangoDe(lineas.value, a, b)) return
  selec.value = sig
}

function clicLinea(i: number, e: MouseEvent) {
  if (!props.desktop) return
  const s = typeof window !== 'undefined' ? window.getSelection() : null
  if (s && !s.isCollapsed && !e.shiftKey) return
  marcarLinea(i, e.shiftKey)
}

function abrirForm() {
  const r = rangoSel.value
  if (!r || !selec.value) return
  avisoLocal.value = ''
  texto.value = ''
  form.value = { rango: r, ultimo: limites(selec.value)[1], editId: '' }
}

function editarDesdeChip(id: string, ultimo: number) {
  const c = pend.value.find((x) => x.id === id)
  if (!c) return
  selec.value = null
  texto.value = c.texto
  form.value = { rango: { lado: c.lado, desde: c.desde, hasta: c.hasta, fragmento: c.fragmento }, ultimo, editId: id }
}

function cerrarForm() {
  form.value = null
  texto.value = ''
}

function guardarForm() {
  const f = form.value
  const txt = texto.value.trim()
  if (!f || !txt || !actual.value) return
  if (f.editId) editar(props.sid, f.editId, txt)
  else if (!agregar(props.sid, { path: actual.value.path, ...f.rango, texto: txt })) {
    avisoLocal.value = t('cambios.limite', { max: MAX_COMENTARIOS })
    return
  }
  selec.value = null
  cerrarForm()
}

async function enviar() {
  const enCola = trabajando.value
  copiado.value = false
  if (await mandar(props.sid, ctx.value)) mandadoTrabajando.value = enCola
}

async function copiar() {
  try {
    await navigator.clipboard.writeText(armarMensaje(pend.value, ctx.value))
    copiado.value = true
  } catch {
    avisoLocal.value = t('cambios.noCopio')
  }
}

// Si Actualizar cambia el diff, lo marcado ya no apunta a lo mismo; el comentario que se está escribiendo se conserva.
watch(
  () => diffActual.value?.diff,
  () => {
    selec.value = null
  },
)

watch(sel, () => {
  selec.value = null
  cerrarForm()
})

watch(
  orden,
  (lista) => {
    if (lista.some((a) => a.path === sel.value)) return
    sel.value = props.desktop && lista.length ? lista[0].path : ''
    enDiff.value = false
  },
  { immediate: true },
)

watch(
  // La entrada del archivo cuenta: si una carga vieja se descarta, se vuelve a pedir.
  () => [actual.value?.path, cambios.diffs, actual.value ? cambios.diffs[actual.value.path] : undefined] as const,
  () => {
    const a = actual.value
    if (a && !a.binario && !a.submodulo && !cambios.diffs[a.path]) cargarArchivo(a.path)
  },
  { immediate: true },
)

// Terminó un turno: si la sesión tocó algo, se ofrece Actualizar (sin recargar solo).
watch(
  () => props.status,
  (ahora, antes) => {
    if (antes === 'working' && ahora !== 'working') revisarFirma()
  },
)

function onVisible() {
  if (document.visibilityState === 'visible') revisarFirma()
}

function elegir(path: string) {
  sel.value = path
  if (!props.desktop) enDiff.value = true
}

function irA(delta: number) {
  const i = mover(idx.value, delta, orden.value.length)
  if (i < 0) return
  sel.value = orden.value[i].path
  nextTick(() => root.value?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' }))
}

function onKey(e: KeyboardEvent) {
  if (modo.value === 'commitear') return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const tgt = e.target as HTMLElement | null
  if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return
  if (e.key === 'Escape' && selec.value && !form.value) {
    e.preventDefault()
    selec.value = null
    return
  }
  if (e.key === 'c' && props.desktop && rangoSel.value && !form.value) {
    e.preventDefault()
    abrirForm()
    return
  }
  const d = teclaMovimiento(e.key)
  if (!d) return
  e.preventDefault()
  irA(d)
}

async function base(b: string | null) {
  baseAbierta.value = false
  await elegirBase(b)
}

const refrescar = () => cargarCambios(props.sid, true)

onMounted(() => {
  cargarCambios(props.sid)
  sincronizar(props.sid)
  document.addEventListener('visibilitychange', onVisible)
  if (props.desktop) root.value?.focus({ preventScroll: true })
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
</script>

<template>
  <section ref="root" class="cambios" tabindex="0" :aria-label="t('cambios.aria')" @keydown="onKey">
    <div v-if="!(enDiff && !desktop && modo === 'revisar')" class="modos" role="tablist" :aria-label="t('cambios.modos.aria')">
      <button
        v-for="m in (['revisar', 'commitear'] as const)"
        :key="m"
        type="button"
        role="tab"
        class="modo hit"
        data-test="modo"
        :aria-selected="modo === m ? 'true' : 'false'"
        @click="modo = m"
      >{{ t(m === 'revisar' ? 'cambios.modos.revisar' : 'cambios.modos.commitear') }}</button>
    </div>

    <CambiosCommit v-if="modo === 'commitear'" :sid="sid" :desktop="desktop" :status="status" />

    <template v-else>
    <p v-if="cambios.error" class="aviso err" role="alert">{{ cambios.error }}</p>

    <template v-if="data">
      <CambiosCabecera
        v-if="data.repo && !(enDiff && !desktop)"
        :data="data"
        :alcance="cambios.alcance"
        :loading="cambios.loading"
        :nuevos="cambios.nuevos"
        :con-mr="!!mr"
        @actualizar="refrescar"
        @alcance="elegirAlcance"
        @base="baseAbierta = true"
        @mr="mr && irAMr(mr.ref)"
      />
      <div v-if="pend.length && !(enDiff && !desktop)" class="linea acc">
        <button type="button" class="chip prim hit" data-test="mandar" :disabled="noSePuedeMandar" :aria-busy="fase.fase === 'enviando'" @click="enviar">
          {{ textoMandar }}
        </button>
        <button type="button" class="chip hit" data-test="ver-comentarios" @click="listaAbierta = true">{{ t('cambios.mandar.ver') }}</button>
      </div>

      <div v-if="fase.fase === 'ok' || fase.fase === 'error' || demasiado || avisoLocal || fueraTanda" class="avisos">
        <p v-if="fase.fase === 'ok'" class="ok" role="status">{{ mandadoTrabajando ? t('cambios.mandado') : t('cambios.mandados') }}</p>
        <InlineAlert v-if="fase.fase === 'error'">{{ errorEnvio }}</InlineAlert>
        <div v-if="cerrada && pend.length" class="copiar">
          <button type="button" class="chip hit" data-test="copiar-comentarios" @click="copiar">{{ t('cambios.copiar') }}</button>
          <span v-if="copiado" class="ok" role="status">{{ t('cambios.copiados') }}</span>
        </div>
        <InlineAlert v-if="fueraTanda" tone="warn">
          {{ t('cambios.fuera', { n: fueraTanda }, fueraTanda) }}
        </InlineAlert>
        <InlineAlert v-if="demasiado" tone="warn">{{ t('cambios.demasiado') }}</InlineAlert>
        <InlineAlert v-if="avisoLocal" tone="warn">{{ avisoLocal }}</InlineAlert>
      </div>

      <p v-if="!data.repo" class="vacio">{{ data.aviso || t('cambios.noGit') }}</p>
      <p v-else-if="!archivos.length" class="vacio">{{ vacio }}</p>

      <div v-else class="cuerpo" :class="{ ancho: desktop }">
        <CambiosLista v-if="desktop || !enDiff" :archivos="archivos" :sel="sel" :total="data.archivos_total" @elegir="elegir" />

        <div v-if="actual && (desktop || enDiff)" class="visor" data-test="diff">
          <div class="vh">
            <button v-if="!desktop" type="button" class="chip hit" data-test="volver-lista" @click="enDiff = false">
              <Icon name="back" :size="13" /><span>{{ t('cambios.archivos') }}</span>
            </button>
            <span class="ruta mono" :title="actual.path"><bdi>{{ actual.path }}</bdi></span>
            <button type="button" class="chip nav hit" data-test="anterior" :aria-label="t('cambios.anterior')" :disabled="idx <= 0" @click="irA(-1)"><Icon name="prev" :size="13" /></button>
            <button type="button" class="chip nav hit" data-test="siguiente" :aria-label="t('cambios.siguiente')" :disabled="idx >= orden.length - 1" @click="irA(1)"><Icon name="next" :size="13" /></button>
            <button v-if="!desktop" type="button" class="chip hit" data-test="ajustar" :aria-pressed="!ajustar" @click="ajustar = !ajustar">{{ ajustar ? t('cambios.sinAjustar') : t('cambios.ajustar') }}</button>
          </div>
          <div v-if="!desktop && pend.length" class="vh acc">
            <button type="button" class="chip prim hit" data-test="mandar" :disabled="noSePuedeMandar" :aria-busy="fase.fase === 'enviando'" @click="enviar">
              {{ textoMandar }}
            </button>
            <button type="button" class="chip hit" data-test="ver-comentarios" @click="listaAbierta = true">{{ t('cambios.mandar.verCorto') }}</button>
          </div>
          <div class="codigo">
            <p v-if="actual.binario" class="nota">{{ t('cambios.binario') }}</p>
            <p v-else-if="actual.submodulo" class="nota">{{ t('cambios.submodulo', { nombre: actual.submodulo }) }}</p>
            <div v-else-if="diffActual?.error" class="nota">
              <InlineAlert>{{ diffActual.error }}</InlineAlert>
              <button type="button" class="chip hit reintentar" data-test="reintentar" @click="cargarArchivo(actual.path, true)">{{ t('cambios.reintentar') }}</button>
            </div>
            <div v-else-if="!diffActual || (diffActual.loading && !lineas.length)" class="esqueleto" data-test="esqueleto" role="status" :aria-label="t('cambios.leyendoDiff')">
              <i v-for="n in 6" :key="n" class="hueso" :style="{ width: `${[72, 48, 86, 60, 78, 40][n - 1]}%` }" />
            </div>
            <p v-else-if="!lineas.length" class="nota">{{ t('cambios.sinDiff') }}</p>
            <div v-else class="lineas mono" :class="{ ajustar }">
              <template v-for="(l, i) in lineas" :key="i">
                <div
                  data-test="linea"
                  class="ln"
                  :class="[l.k, { sel: enSel(i), comentada: marcas.has(i), elegible: l.k !== 'hunk' }]"
                  :aria-selected="enSel(i) ? 'true' : undefined"
                  @click="clicLinea(i, $event)"
                >
                  <button
                    v-if="l.k !== 'hunk'"
                    type="button"
                    class="gut"
                    data-test="marcar"
                    :aria-label="t('cambios.linea', { n: l.b ?? l.a })"
                    @click.stop="marcarLinea(i, $event.shiftKey)"
                  >
                    <span class="num" data-test="num-a">{{ l.a ?? '' }}</span>
                    <span class="num" data-test="num-b">{{ l.b ?? '' }}</span>
                  </button>
                  <template v-else>
                    <span class="num" data-test="num-a">{{ l.a ?? '' }}</span>
                    <span class="num" data-test="num-b">{{ l.b ?? '' }}</span>
                  </template>
                  <span class="sig">{{ l.k === 'add' ? '+' : l.k === 'del' ? '−' : '' }}</span>
                  <span class="txt">{{ l.t || ' ' }}</span>
                  <template v-for="m in marcas.get(i) ?? []" :key="m.id">
                    <button
                      v-if="m.ultimo"
                      type="button"
                      class="chipc"
                      data-test="chip-comentario"
                      :aria-label="t('cambios.comentarioEditar', { n: m.n })"
                      @click.stop="editarDesdeChip(m.id, i)"
                    >{{ m.n }}</button>
                  </template>
                </div>
                <DiffComentarioForm
                  v-if="form && desktop && ultimoForm === i"
                  v-model="texto"
                  class="dcf-inline"
                  :etiqueta="etiquetaForm"
                  :fragmento="form.rango.fragmento"
                  :editando="!!form.editId"
                  autoenfocar
                  @agregar="guardarForm"
                  @cancelar="cerrarForm"
                />
              </template>
            </div>
            <p v-if="diffActual?.truncado" class="nota">{{ t('cambios.recortado') }}</p>
          </div>
          <div v-if="rangoSel && !form" class="barra" data-test="barra-comentar">
            <button type="button" class="btn btn-primary hit" data-test="comentar" @click="abrirForm">{{ t('cambios.comentar', { rango: etiquetaRango(rangoSel) }) }}</button>
            <button type="button" class="btn btn-ghost hit" data-test="limpiar-seleccion" @click="selec = null">{{ t('cambios.limpiar') }}</button>
          </div>
        </div>
      </div>
    </template>

    <p v-else-if="cambios.loading" class="vacio" role="status">{{ t('cambios.leyendo') }}</p>
    </template>

    <DiffComentarioSheet :open="!!form && !desktop" :titulo="t('cambios.comentar', { rango: form ? etiquetaRango(form.rango) : '' })" test-id="comentario-sheet" @close="cerrarForm">
      <DiffComentarioForm
        v-if="form && !desktop"
        v-model="texto"
        :etiqueta="etiquetaForm"
        :fragmento="form.rango.fragmento"
        :editando="!!form.editId"
        autoenfocar
        @agregar="guardarForm"
        @cancelar="cerrarForm"
      />
    </DiffComentarioSheet>
    <DiffComentariosLista :open="listaAbierta" :comentarios="pend" :fuera="fuera" @close="listaAbierta = false" @editar="(id, tx) => editar(sid, id, tx)" @quitar="(id) => quitar(sid, id)" />
    <CambiosBaseSheet
      v-if="data"
      :open="baseAbierta"
      :candidatas="data.base_candidatas"
      :base="data.base"
      :automatica="data.base_automatica"
      :manual="!data.base_auto"
      @close="baseAbierta = false"
      @elegir="base"
    />
  </section>
</template>

<style scoped>
.cambios { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--bg); outline: none; overflow: hidden; }
.chip { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: var(--r-sm); font-size: var(--t-sm); font-weight: 600; color: var(--text-2); box-shadow: var(--sombra-aro-2); text-decoration: none; }
.chip:disabled { opacity: 0.55; cursor: not-allowed; }
.modos { flex: none; display: flex; gap: 4px; margin: 8px var(--gutter) 0; padding: 3px; border-radius: var(--r-md); background: var(--surface-2); }
.modo { flex: 1; min-height: 32px; border-radius: var(--r-sm); font-size: var(--t-md); font-weight: 600; color: var(--text-3); touch-action: manipulation; transition: background-color 150ms var(--ease-out), color 150ms var(--ease-out); }
.modo[aria-selected='true'] { color: var(--text); background: var(--bg); box-shadow: var(--sombra-aro-2); }
.aviso.err { margin: 10px var(--gutter); color: var(--danger); font-size: var(--t-md); }
.vacio { margin: 0; padding: 36px var(--gutter); text-align: center; color: var(--text-3, var(--text-2)); font-size: var(--t-lg); }
.cuerpo { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.cuerpo.ancho { display: grid; grid-template-columns: minmax(220px, 340px) minmax(0, 1fr); }
.visor { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.vh { flex: none; display: flex; align-items: center; gap: 10px; padding: 8px var(--gutter); border-bottom: 1px solid var(--line); font-size: var(--t-md); color: var(--text-2); }
.codigo { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.lineas { min-width: max-content; font-size: var(--t-sm); line-height: 1.55; padding: 4px 0; }
.ln { --tint: transparent; display: flex; white-space: pre; background: var(--tint); }
.gut { flex: none; position: sticky; left: 0; z-index: 1; display: flex; padding: 0; background: linear-gradient(var(--tint), var(--tint)), var(--bg); color: inherit; font: inherit; cursor: pointer; touch-action: manipulation; }
.num { flex: none; width: 4ch; padding: 0 6px; text-align: right; color: var(--text-4); user-select: none; }
.sig { flex: none; width: 2ch; color: var(--text-4); user-select: none; }
.txt { padding-right: 14px; }
.ln.add { --tint: color-mix(in srgb, var(--st-done-soft) 80%, transparent); }
.ln.add .sig, .ln.add .txt { color: var(--st-done); }
.ln.del { --tint: color-mix(in srgb, var(--danger-soft) 80%, transparent); }
.ln.del .sig, .ln.del .txt { color: var(--danger); }
.ln.hunk { --tint: var(--surface-2); color: var(--text-4); }
.ln.hunk .txt { padding-left: 2ch; }
.ln.sel { --tint: var(--accent-soft); box-shadow: var(--sombra-aro-accent-45); }
.ln.comentada { box-shadow: inset 3px 0 0 var(--accent); }
.ln.comentada .gut { box-shadow: inset 3px 0 0 var(--accent); }
.ln.sel .gut { box-shadow: var(--sombra-aro-accent-45); }
.ln.sel.comentada .gut { box-shadow: inset 3px 0 0 var(--accent), inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
.ln.sel.comentada { box-shadow: inset 3px 0 0 var(--accent), inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
.chipc { flex: none; align-self: center; min-width: 20px; height: 18px; margin: 0 6px 0 auto; padding: 0 6px; border-radius: var(--r-pill); font-size: var(--t-xs); font-weight: 700; line-height: 18px; color: var(--accent-fill-ink); background: var(--accent-fill); position: sticky; right: 8px; }
.dcf-inline { position: sticky; left: 0; width: min(560px, calc(100vw - 2 * var(--gutter))); margin: 6px var(--gutter) 8px; box-sizing: border-box; }
.barra { flex: none; display: flex; gap: 8px; padding: 8px var(--gutter) max(8px, env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--bg); }
.barra .btn { touch-action: manipulation; }
.chip.prim { color: var(--accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
.linea.acc { flex-wrap: wrap; }
.avisos { flex: none; display: grid; gap: 6px; padding: 8px var(--gutter) 0; }
.ok { margin: 0; font-size: var(--t-md); color: var(--st-done); }
@media (pointer: coarse) {
  .ln.elegible { min-height: 36px; align-items: center; }
  .gut { align-self: stretch; align-items: center; }
  .gut .num { width: 5ch; }
}
.nota { margin: 0; padding: 12px var(--gutter); font-size: var(--t-md); color: var(--text-4); }
.linea { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px var(--gutter) 0; font-size: var(--t-md); }
.vh .ruta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.vh.acc { gap: 8px; }
.chip.nav { padding: 0 8px; }
.copiar { display: flex; align-items: center; gap: 10px; }
.reintentar { margin-top: 8px; }
.esqueleto { display: grid; gap: 8px; padding: 12px var(--gutter); }
.hueso { display: block; height: 12px; border-radius: var(--r-4); background: var(--surface-2); animation: hueso 1.2s ease-in-out infinite alternate; }
@keyframes hueso { from { opacity: 0.55; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .hueso { animation: none; } }
:root[data-motion='soft'] .hueso { animation: none; }
.lineas.ajustar { min-width: 0; }
.lineas.ajustar .ln { white-space: pre-wrap; overflow-wrap: anywhere; }
.lineas.ajustar .gut { position: static; }
.lineas.ajustar .txt { min-width: 0; flex: 1; }
@media (hover: hover) and (pointer: fine) {
  .chip:hover:not(:disabled) { color: var(--text); background: var(--accent-soft); }
}
</style>
