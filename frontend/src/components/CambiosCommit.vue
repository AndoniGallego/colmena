<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ArchivoIndice, Lado, ResultadoCommit } from '../api/indiceApi'
import type { ItemIndice } from '../api/indiceApi'
import { t } from '../i18n'
import { textoBarra } from '../lib/commitMensaje'
import { cuandoFue, dosPasos, textoDescarte, tituloEntrada } from '../lib/papelera'
import { avisarAccion } from '../state/avisoAccion'
import {
  abrirArchivo, cargarIndice, cargarPapelera, claveArchivo, descartarIndice, deshacerDescarte, indice, limpiarIndice, mover, restaurarPapelera,
} from '../state/indice'
import CambiosHunk from './CambiosHunk.vue'
import CommitSheet from './CommitSheet.vue'
import InlineAlert from './InlineAlert.vue'

const props = defineProps<{ sid: string; desktop: boolean; status?: string }>()

const GRUPOS: { lado: Lado }[] = [{ lado: 'staged' }, { lado: 'unstaged' }, { lado: 'nuevos' }]

const data = computed(() => indice.data)
const plegado = ref<Record<string, boolean>>({})
const abierto = ref<{ lado: Lado; path: string } | null>(null)
const hoja = ref(false)
const hecho = ref<ResultadoCommit | null>(null)

const grupos = computed(() => GRUPOS.map((g) => ({ ...g, titulo: t(`cambios.commit.grupo.${g.lado}`), archivos: data.value ? data.value[g.lado] : [] })).filter((g) => g.archivos.length))
const plano = computed(() => grupos.value.flatMap((g) => g.archivos.map((a) => ({ lado: g.lado, a }))))
const sinPreparar = computed(() => (data.value ? data.value.unstaged.length + data.value.nuevos.length : 0))
const preparados = computed(() => data.value?.staged.length ?? 0)
const trabajando = computed(() => props.status === 'working')
const esAbierto = (lado: Lado, path: string) => abierto.value?.lado === lado && abierto.value.path === path
const cargado = computed(() => (abierto.value ? indice.archivos[claveArchivo(abierto.value.lado, abierto.value.path)] : undefined))

function accionDe(lado: Lado): 'preparar' | 'sacar' {
  return lado === 'staged' ? 'sacar' : 'preparar'
}

async function alternar(lado: Lado, a: ArchivoIndice) {
  if (a.solo_lectura) return
  hecho.value = null
  await mover(accionDe(lado), [{ path: a.path }])
}

function abrir(lado: Lado, path: string) {
  if (!props.desktop && esAbierto(lado, path)) {
    abierto.value = null
    return
  }
  abierto.value = { lado, path }
  abrirArchivo(lado, path)
}

async function hacerHunk(id: string) {
  const ab = abierto.value
  if (!ab || !id) return
  hecho.value = null
  await mover(accionDe(ab.lado), [{ path: ab.path, hunks: [id] }])
}

// ---------- descartar: dos pasos, siempre a la papelera, con Deshacer ----------
const DESHACER_MS = 10_000
const confirmar = dosPasos(4000)
const papeleraAbierta = ref(false)
const ahora = ref(Date.now())
const claveDescarte = (lado: Lado, path: string) => `f:${lado}:${path}`
const puedeDescartarArchivo = computed(() => {
  const ab = abierto.value
  const d = cargado.value?.data
  return !!ab && ab.lado !== 'staged' && !!d && !d.solo_lectura
})
const archivoArmado = computed(() => !!abierto.value && confirmar.armado.value === claveDescarte(abierto.value.lado, abierto.value.path))

async function descartar(items: ItemIndice[]) {
  hecho.value = null
  const d = await descartarIndice(items)
  if (!d) return
  avisarAccion({ texto: textoDescarte(items), ms: DESHACER_MS, accion: { label: t('cambios.commit.deshacer'), hacer: () => void deshacerDescarte(d) } })
}

function tocarDescartarHunk(id: string) {
  const ab = abierto.value
  if (!ab || !id || ab.lado === 'staged') return
  if (confirmar.tocar(`h:${id}`)) descartar([{ path: ab.path, hunks: [id] }])
}

function tocarDescartarArchivo() {
  const ab = abierto.value
  if (!ab || !puedeDescartarArchivo.value) return
  if (confirmar.tocar(claveDescarte(ab.lado, ab.path))) descartar([{ path: ab.path }])
}

function alternarPapelera() {
  ahora.value = Date.now()
  papeleraAbierta.value = !papeleraAbierta.value
}

// Tras preparar o sacar, el archivo abierto se vuelve a leer donde esté (o se cierra si ya no queda nada).
watch(
  () => indice.data?.firma,
  () => {
    confirmar.cancelar()
    const ab = abierto.value
    if (!ab || !indice.data) return
    if (indice.data[ab.lado].some((a) => a.path === ab.path)) abrirArchivo(ab.lado, ab.path)
    else abierto.value = null
  },
)

function onHecho(r: ResultadoCommit) {
  hecho.value = r
  hoja.value = false
}

function abrirHoja() {
  if (!preparados.value) return
  hecho.value = null
  hoja.value = true
}

function onKey(e: KeyboardEvent) {
  if (!props.desktop || hoja.value) return
  if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
  if (e.key === 'Escape' && confirmar.armado.value) {
    e.preventDefault()
    confirmar.cancelar()
    return
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    abrirHoja()
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const lista = plano.value
  if (!lista.length) return
  const i = lista.findIndex((x) => abierto.value && esAbierto(x.lado, x.a.path))
  if (e.key === 'j' || e.key === 'k') {
    e.preventDefault()
    const n = i < 0 ? 0 : Math.max(0, Math.min(lista.length - 1, i + (e.key === 'j' ? 1 : -1)))
    abrir(lista[n].lado, lista[n].a.path)
  } else if ((e.key === 's' || e.key === 'u') && i >= 0) {
    const x = lista[i]
    if ((e.key === 's') === (x.lado !== 'staged')) {
      e.preventDefault()
      alternar(x.lado, x.a)
    }
  } else if (e.key === 'd' && puedeDescartarArchivo.value) {
    e.preventDefault()
    tocarDescartarArchivo()
  }
}

const recargar = async () => {
  await cargarIndice(props.sid)
  await cargarPapelera()
}
watch(() => props.sid, recargar)
onMounted(recargar)
onBeforeUnmount(limpiarIndice)
</script>

<template>
  <section class="commit" :class="{ ancho: desktop }" tabindex="-1" :aria-label="t('cambios.commit.aria')" @keydown="onKey">
    <div v-if="data?.repo" class="cab">
      <span class="rama mono" :title="data.rama"><bdi>{{ data.rama }}</bdi></span>
      <span v-if="data.protegida" class="prot">{{ t('cambios.commit.protegida') }}</span>
      <span class="grow" />
      <button type="button" class="chip hit" data-test="actualizar-indice" :aria-busy="indice.loading" @click="recargar">{{ t('cambios.commit.actualizar') }}</button>
    </div>

    <div class="avisos">
      <InlineAlert v-if="trabajando" tone="warn" data-test="aviso-trabajando">{{ t('cambios.commit.trabajando') }}</InlineAlert>
      <InlineAlert v-if="indice.error && !hoja">{{ indice.error }}</InlineAlert>
      <p v-if="hecho" class="ok" role="status" data-test="commit-ok">
        {{ t('cambios.commit.hecho.commit') }} <span class="mono">{{ hecho.sha.slice(0, 7) }}</span> {{ t('cambios.commit.hecho.en') }} <bdi class="mono">{{ hecho.rama }}</bdi>: {{ hecho.titulo }}
      </p>
    </div>

    <p v-if="data && !data.repo" class="vacio">{{ data.aviso || t('cambios.noGit') }}</p>
    <p v-else-if="data && !grupos.length" class="vacio">{{ t('cambios.commit.nada') }}</p>
    <p v-else-if="!data && indice.loading" class="vacio" role="status">{{ t('cambios.commit.leyendoPreparado') }}</p>

    <div v-if="data?.repo && grupos.length" class="cuerpo">
      <div class="lista">
        <section v-for="g in grupos" :key="g.lado" class="grupo" data-test="grupo">
          <button
            type="button"
            class="gt hit"
            data-test="grupo-titulo"
            :aria-expanded="!plegado[g.lado]"
            @click="plegado[g.lado] = !plegado[g.lado]"
          ><span class="flecha" :class="{ cerrado: plegado[g.lado] }" aria-hidden="true" /><span>{{ g.titulo }}</span> <span class="n">{{ g.archivos.length }}</span></button>
          <ul v-show="!plegado[g.lado]" class="archivos">
            <li v-for="a in g.archivos" :key="a.path" data-test="archivo">
              <div class="fila" :class="{ sel: esAbierto(g.lado, a.path) }">
                <button
                  type="button"
                  role="checkbox"
                  class="casilla"
                  data-test="casilla"
                  :aria-checked="g.lado === 'staged' ? 'true' : 'false'"
                  :aria-label="t(g.lado === 'staged' ? 'cambios.commit.sacarEntero' : 'cambios.commit.prepararEntero', { path: a.path })"
                  :disabled="a.solo_lectura || indice.ocupado"
                  @click="alternar(g.lado, a)"
                ><i class="caja" aria-hidden="true" /></button>
                <button
                  type="button"
                  class="abrir"
                  data-test="abrir"
                  :aria-expanded="desktop ? undefined : esAbierto(g.lado, a.path)"
                  :aria-current="desktop && esAbierto(g.lado, a.path) ? 'true' : undefined"
                  @click="abrir(g.lado, a.path)"
                >
                  <span class="ruta mono"><bdi>{{ a.path }}</bdi></span>
                  <span v-if="a.solo_lectura" class="tag">{{ t('cambios.commit.soloLectura') }}</span>
                  <span v-else-if="a.binario" class="tag">{{ t('cambios.commit.binario') }}</span>
                  <span v-else-if="g.lado !== 'nuevos'" class="cuenta mono"><span class="mas">+{{ a.adds }}</span> <span class="menos">−{{ a.dels }}</span></span>
                </button>
              </div>
              <div v-if="!desktop && esAbierto(g.lado, a.path)" class="det">
                <template v-if="cargado">
                  <InlineAlert v-if="cargado.error">{{ cargado.error }}</InlineAlert>
                  <p v-else-if="cargado.loading && !cargado.data" class="nota" role="status">{{ t('cambios.commit.leyendo') }}</p>
                  <template v-else-if="cargado.data">
                    <div v-if="puedeDescartarArchivo" class="desc-fila">
                      <button
                        type="button"
                        class="btn hit desc"
                        :class="archivoArmado ? 'btn-danger' : 'btn-danger-soft'"
                        data-test="descartar-archivo"
                        :aria-label="archivoArmado ? t('cambios.commit.confirmarDescartarEntero', { path: a.path }) : t('cambios.commit.descartarEntero', { path: a.path })"
                        :disabled="indice.ocupado"
                        @click="tocarDescartarArchivo"
                      >{{ archivoArmado ? t('cambios.commit.seguroTocar') : t('cambios.commit.descartarArchivo') }}</button>
                    </div>
                    <p v-if="cargado.data.nuevo" class="nota">{{ t('cambios.commit.nuevo') }}</p>
                    <p v-else-if="!cargado.data.por_hunk" class="nota">{{ t('cambios.commit.entero') }}</p>
                    <p v-if="!cargado.data.hunks.length" class="nota">{{ t('cambios.sinDiff') }}</p>
                    <CambiosHunk
                      v-for="(h, i) in cargado.data.hunks"
                      :key="h.id || i"
                      :hunk="h"
                      :n="i + 1"
                      :accion="cargado.data.por_hunk && h.id ? accionDe(g.lado) : ''"
                      :descartable="cargado.data.por_hunk && !!h.id && g.lado === 'unstaged'"
                      :armado="confirmar.armado.value === `h:${h.id}`"
                      :disabled="indice.ocupado"
                      @hacer="hacerHunk(h.id)"
                      @descartar="tocarDescartarHunk(h.id)"
                    />
                    <p v-if="cargado.data.truncado" class="nota">{{ t('cambios.commit.recortado') }}</p>
                  </template>
                </template>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <div v-if="desktop" class="det ancho-det" data-test="detalle">
        <p v-if="!abierto" class="nota">{{ t('cambios.commit.elegi') }}</p>
        <template v-else-if="cargado">
          <div class="desc-fila">
            <p class="ruta-det mono"><bdi>{{ abierto.path }}</bdi></p>
            <button
              v-if="puedeDescartarArchivo"
              type="button"
              class="btn hit desc"
              :class="archivoArmado ? 'btn-danger' : 'btn-danger-soft'"
              data-test="descartar-archivo"
              :aria-label="archivoArmado ? t('cambios.commit.confirmarDescartarEntero', { path: abierto.path }) : t('cambios.commit.descartarEntero', { path: abierto.path })"
              :aria-keyshortcuts="'d'"
              :disabled="indice.ocupado"
              @click="tocarDescartarArchivo"
            >{{ archivoArmado ? t('cambios.commit.seguroD') : t('cambios.commit.descartarArchivo') }}</button>
          </div>
          <InlineAlert v-if="cargado.error">{{ cargado.error }}</InlineAlert>
          <p v-else-if="cargado.loading && !cargado.data" class="nota" role="status">{{ t('cambios.commit.leyendo') }}</p>
          <template v-else-if="cargado.data">
            <p v-if="cargado.data.nuevo" class="nota">{{ t('cambios.commit.nuevo') }}</p>
            <p v-else-if="!cargado.data.por_hunk" class="nota">{{ t('cambios.commit.entero') }}</p>
            <p v-if="!cargado.data.hunks.length" class="nota">{{ t('cambios.sinDiff') }}</p>
            <CambiosHunk
              v-for="(h, i) in cargado.data.hunks"
              :key="h.id || i"
              :hunk="h"
              :n="i + 1"
              :accion="cargado.data.por_hunk && h.id ? accionDe(abierto.lado) : ''"
              :descartable="cargado.data.por_hunk && !!h.id && abierto.lado === 'unstaged'"
              :armado="confirmar.armado.value === `h:${h.id}`"
              :disabled="indice.ocupado"
              @hacer="hacerHunk(h.id)"
              @descartar="tocarDescartarHunk(h.id)"
            />
            <p v-if="cargado.data.truncado" class="nota">{{ t('cambios.commit.recortado') }}</p>
          </template>
        </template>
      </div>
    </div>

    <section v-if="data?.repo && indice.papelera.length" class="papelera" data-test="papelera">
      <button
        type="button"
        class="gt hit"
        data-test="papelera-titulo"
        :aria-expanded="papeleraAbierta"
        @click="alternarPapelera"
      ><span class="flecha" :class="{ cerrado: !papeleraAbierta }" aria-hidden="true" /><span>{{ t('cambios.commit.papelera') }}</span> <span class="n">{{ indice.papelera.length }}</span></button>
      <ul v-show="papeleraAbierta" class="pap-lista">
        <li v-for="e in indice.papelera" :key="e.id" class="pap-fila" data-test="papelera-entrada">
          <span class="pap-txt">
            <span class="ruta-pap mono"><bdi>{{ tituloEntrada(e) }}</bdi></span>
            <span class="pap-cuando">{{ cuandoFue(e.ts, ahora) }}</span>
          </span>
          <button
            type="button"
            class="chip hit"
            data-test="papelera-devolver"
            :aria-label="t('cambios.commit.devolverAria', { titulo: tituloEntrada(e) })"
            :disabled="indice.ocupado"
            @click="restaurarPapelera(e.id)"
          >{{ t('cambios.commit.devolver') }}</button>
        </li>
      </ul>
    </section>

    <div v-if="data?.repo" class="barra" data-test="barra-commit">
      <span class="res">{{ textoBarra(preparados, sinPreparar) }}</span>
      <button type="button" class="btn btn-primary hit" data-test="abrir-commit" :disabled="!preparados || indice.ocupado" @click="abrirHoja">{{ t('cambios.modos.commitear') }}</button>
    </div>

    <CommitSheet v-if="data" :open="hoja" :estado="data" @close="hoja = false" @hecho="onHecho" />
  </section>
</template>

<style scoped>
.commit { flex: 1; min-height: 0; display: flex; flex-direction: column; outline: none; }
.cab { flex: none; display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px var(--gutter) 0; font-size: var(--t-md); color: var(--text-2); }
.rama { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prot { flex: none; padding: 1px 8px; border-radius: var(--r-pill); font-size: var(--t-xs); font-weight: 600; color: var(--text); background: var(--miel-soft); }
.grow { flex: 1; }
.chip { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 10px; border-radius: var(--r-sm); font-size: var(--t-sm); font-weight: 600; color: var(--text-2); box-shadow: var(--sombra-aro-2); touch-action: manipulation; }
.avisos { flex: none; display: grid; gap: 6px; padding: 8px var(--gutter) 0; }
.avisos:empty { display: none; }
.ok { margin: 0; font-size: var(--t-md); color: var(--st-done); overflow-wrap: anywhere; }
.vacio { margin: 0; padding: 36px var(--gutter); text-align: center; color: var(--text-3); font-size: var(--t-lg); }
.cuerpo { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.lista { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 0 12px; }
.commit.ancho .cuerpo { display: grid; grid-template-columns: minmax(240px, 360px) minmax(0, 1fr); }
.ancho-det { min-height: 0; overflow-y: auto; overscroll-behavior: contain; border-left: 1px solid var(--line); }
.grupo + .grupo { margin-top: 4px; }
.gt { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 40px; padding: 0 var(--gutter); font-size: var(--t-sm); font-weight: 700; letter-spacing: 0.02em; text-transform: uppercase; color: var(--text-3); text-align: left; touch-action: manipulation; }
.flecha::before { content: "▾"; }
.flecha { display: inline-block; transition: transform 150ms var(--ease-out); }
.flecha.cerrado { transform: rotate(-90deg); }
.n { font-variant-numeric: tabular-nums; color: var(--text-4); }
.archivos { list-style: none; margin: 0; padding: 0; }
.fila { display: flex; align-items: stretch; min-height: 44px; }
.fila.sel { background: var(--accent-soft); }
.casilla { flex: none; display: grid; place-items: center; width: 48px; min-height: 44px; padding-left: calc(var(--gutter) - 12px); touch-action: manipulation; }
.casilla:disabled { opacity: 0.45; cursor: not-allowed; }
.caja { display: block; width: 18px; height: 18px; border-radius: var(--r-xs); box-shadow: var(--sombra-aro-2); background: var(--surface); transition: background-color 150ms var(--ease-out); }
.casilla[aria-checked='true'] .caja { background: var(--miel); }
.casilla[aria-checked='true'] .caja::after { content: ''; display: block; width: 5px; height: 9px; margin: 2px auto 0; border: solid var(--text); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.abrir { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 0 var(--gutter) 0 4px; text-align: left; font-size: var(--t-md); color: var(--text); touch-action: manipulation; }
.ruta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.cuenta { flex: none; font-size: var(--t-sm); font-variant-numeric: tabular-nums; }
.mas { color: var(--st-done); }
.menos { color: var(--danger); }
.tag { flex: none; font-size: var(--t-xs); color: var(--text-4); }
.det { display: grid; gap: 8px; padding: 6px var(--gutter) 12px; }
.ruta-det { margin: 0; font-size: var(--t-md); color: var(--text-2); overflow-wrap: anywhere; }
.nota { margin: 0; font-size: var(--t-md); color: var(--text-4); }
.desc-fila { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
.desc-fila .ruta-det { flex: 1; min-width: 0; }
.desc { flex: none; min-height: 32px; padding: 0 12px; font-size: var(--t-md); touch-action: manipulation; transition: background-color 150ms var(--ease-out), color 150ms var(--ease-out); }
.papelera { flex: none; border-top: 1px solid var(--line); }
.pap-lista { list-style: none; margin: 0; padding: 0 0 6px; max-height: 40dvh; overflow-y: auto; overscroll-behavior: contain; }
.pap-fila { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 var(--gutter); }
.pap-txt { flex: 1; min-width: 0; display: grid; gap: 1px; }
.ruta-pap { font-size: var(--t-md); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pap-cuando { font-size: var(--t-sm); color: var(--text-4); }
.chip:disabled { opacity: 0.45; cursor: not-allowed; }
.barra { flex: none; display: flex; align-items: center; gap: 10px; padding: 8px var(--gutter) max(8px, env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--bg); }
.res { flex: 1; min-width: 0; font-size: var(--t-md); color: var(--text-2); }
.barra .btn { flex: none; touch-action: manipulation; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .flecha, .caja, .desc { transition: none; } }
@media (hover: hover) and (pointer: fine) {
  .abrir:hover, .gt:hover { color: var(--text); }
  .fila:hover:not(.sel) { background: var(--surface-hover); }
  .chip:hover { color: var(--text); background: var(--accent-soft); }
}
</style>
