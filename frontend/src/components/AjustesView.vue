<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { revokeAllSessions, revokeSessionsErr } from '../state/app'
import { closeAjustes } from '../state/ajustes'
import { abrirLimpieza } from '../state/limpieza'
import { desktop } from '../lib/viewport'
import { useFocusTrap } from '../lib/focusTrap'
import { useKeyboard } from '../lib/keyboard'
import { setTheme, theme } from '../lib/theme'
import { motionPref, setMotion, systemReduced } from '../motion'
import { CLAVES, guardarTexto, leerTexto, type Theme } from '../lib/storage'
import { gruposDeAtajos } from '../lib/atajos'
import { cambiarPreferencia, preferenciaIdioma, t, type PreferenciaIdioma } from '../i18n'
import { armarCombo, EDITABLES, partesCombo, validarCombo } from '../lib/teclas'
import { atajosError, cambiarAtajo, capturandoAtajo, comboDe, efectivos, restaurarAtajo } from '../state/atajos'
import { soltarCaptura, tomarCaptura } from '../state/atajosEstado'
import Icon from './Icon.vue'
import { registrarUso } from '../state/usoRegistro'
import type { DetalleVista } from '../lib/usoVistas'
import SegControl from './SegControl.vue'
import ClaudePanel from './ClaudePanel.vue'
import NotificationsSection from './NotificationsSection.vue'
import MemoriaSection from './MemoriaSection.vue'
import RendimientoSection from './RendimientoSection.vue'
import IasSection from './IasSection.vue'
import PermisosHistorial from './PermisosHistorial.vue'
import PermisosInterruptor from './PermisosInterruptor.vue'
import ViewFrame from './ViewFrame.vue'

type IconName = InstanceType<typeof Icon>['$props']['name']
const keyboard = useKeyboard()
const frame = ref<{ $el: HTMLElement } | null>(null)
const panel = ref<HTMLElement | null>(null)
const root = computed(() => frame.value?.$el ?? null)
const { onKeydown } = useFocusTrap(panel, () => true, { onEscape: closeAjustes })
const tablist = ref<HTMLElement | null>(null)
const active = ref('')

const sections = computed<{ id: string; title: string; desc: string; icon: IconName }[]>(() => [
  { id: 'apariencia', title: t('ajustes.sec.apariencia.titulo'), desc: t('ajustes.sec.apariencia.desc'), icon: 'sun' },
  { id: 'ias', title: t('ajustes.sec.ias.titulo'), desc: t('ajustes.sec.ias.desc'), icon: 'sparkle' },
  { id: 'memoria', title: t('ajustes.sec.memoria.titulo'), desc: t('ajustes.sec.memoria.desc'), icon: 'brain' },
  { id: 'permisos', title: t('ajustes.sec.permisos.titulo'), desc: t('ajustes.sec.permisos.desc'), icon: 'lock' },
  { id: 'avisos', title: t('ajustes.sec.avisos.titulo'), desc: t('ajustes.sec.avisos.desc'), icon: 'pulse' },
  { id: 'atajos', title: t('ajustes.sec.atajos.titulo'), desc: t('ajustes.sec.atajos.desc'), icon: 'keyboard' },
  { id: 'rendimiento', title: t('ajustes.sec.rendimiento.titulo'), desc: t('ajustes.sec.rendimiento.desc'), icon: 'pulse' },
  ...(desktop.value ? [{ id: 'mantenimiento', title: t('ajustes.sec.mantenimiento.titulo'), desc: t('ajustes.sec.mantenimiento.desc'), icon: 'broom' as IconName }] : []),
  { id: 'sesion', title: t('ajustes.sec.sesion.titulo'), desc: t('ajustes.sec.sesion.desc'), icon: 'power' },
])

const THEMES = computed(() => [
  { value: 'light' as Theme, label: t('ajustes.tema.claro') },
  { value: 'dark' as Theme, label: t('ajustes.tema.oscuro') },
])
const MOTIONS = computed(() => [
  { value: 'full' as const, label: t('ajustes.animaciones.completas') },
  { value: 'soft' as const, label: t('ajustes.animaciones.suaves') },
])
const IDIOMAS = computed(() => [
  { value: 'auto' as PreferenciaIdioma, label: t('ajustes.idioma.auto') },
  { value: 'es' as PreferenciaIdioma, label: t('ajustes.idioma.es') },
  { value: 'en' as PreferenciaIdioma, label: t('ajustes.idioma.en') },
])
const motionValue = computed(() => (systemReduced.value ? 'soft' : motionPref.value))
let themeSeg: HTMLElement | null = null
const setSeg = (c: unknown) => (themeSeg = (c as { $el?: HTMLElement } | null)?.$el ?? null)
function pickTheme(t: Theme) {
  setTheme(t, themeSeg)
}

const confirming = ref(false)
const revoking = ref(false)
async function revoke() {
  revoking.value = true
  revokeSessionsErr.value = ''
  if (!(await revokeAllSessions())) revoking.value = false
}
function limpiar() {
  closeAjustes()
  setTimeout(abrirLimpieza, 60)
}

const esMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '')
const grupos = gruposDeAtajos()
const teclasDe = (teclas: string[], mod?: boolean) => (esMac && mod ? teclas.map((k) => (k === 'Ctrl' ? '⌘' : k)) : teclas)
function partes(teclas: string[], mod?: boolean): { txt: string; tecla: boolean }[] {
  const out: { txt: string; tecla: boolean }[] = []
  teclasDe(teclas, mod).forEach((k, i, arr) => {
    if (k === '–') return void out.push({ txt: t('ajustes.atajos.a'), tecla: false })
    if (i && arr[i - 1] !== '–') out.push({ txt: '+', tecla: false })
    out.push({ txt: k, tecla: true })
  })
  return out
}

const original = (id: string) => EDITABLES.find((a) => a.id === id)?.original
const textoPartes = (id: string) => partesCombo(comboDe(id), esMac).flatMap((k, i) => (i ? [{ txt: '+', tecla: false }, { txt: k, tecla: true }] : [{ txt: k, tecla: true }]))

const capturando = ref<string | null>(null)
const errorAt = ref<{ id: string; texto: string } | null>(null)

function enfocarBoton(id: string) {
  void nextTick(() => document.querySelector<HTMLElement>(`[data-atajo="${id}"]`)?.focus())
}
function terminarCaptura() {
  window.removeEventListener('keydown', onCaptura, true)
  soltarCaptura(cancelarCaptura)
  capturando.value = null
  capturandoAtajo.value = false
}
function empezarCaptura(id: string) {
  errorAt.value = null
  atajosError.value = ''
  tomarCaptura(cancelarCaptura)
  if (!capturando.value) window.addEventListener('keydown', onCaptura, true)
  capturando.value = id
  capturandoAtajo.value = true
}
function cancelarCaptura() {
  const id = capturando.value
  terminarCaptura()
  errorAt.value = null
  if (id) enfocarBoton(id)
}
function onCaptura(e: KeyboardEvent) {
  const id = capturando.value
  e.preventDefault()
  e.stopImmediatePropagation()
  if (!id || e.isComposing || e.repeat) return
  if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) return cancelarCaptura()
  const combo = armarCombo(e)
  if (!combo) return
  if (combo === comboDe(id)) return cancelarCaptura()
  const err = validarCombo(id, combo, efectivos())
  if (err) {
    errorAt.value = { id, texto: err }
    return
  }
  terminarCaptura()
  errorAt.value = null
  enfocarBoton(id)
  void cambiarAtajo(id, combo).then((ok) => {
    if (!ok) errorAt.value = { id, texto: atajosError.value || t('ajustes.atajos.noGuardo') }
  })
}
async function volverAlOriginal(id: string) {
  errorAt.value = null
  if (!(await restaurarAtajo(id))) errorAt.value = { id, texto: atajosError.value || t('ajustes.atajos.noGuardo') }
}
onBeforeUnmount(terminarCaptura)

const current = computed(() => sections.value.find((x) => x.id === active.value) ?? sections.value[0])

// «claude» era la sección de uso de antes: ahora vive dentro de «ias».
const recordada = (): string => {
  const id = leerTexto(CLAVES.ajustesPestana) ?? ''
  return id === 'claude' ? 'ias' : id
}
const recordar = (id: string) => void guardarTexto(CLAVES.ajustesPestana, id)
active.value = sections.value.find((x) => x.id === recordada())?.id ?? sections.value[0].id
// Cuenta cada sección que se mira (al abrir y al cambiar), no el título ni lo que hay dentro.
const MEDIDAS = new Set(['apariencia', 'ias', 'memoria', 'permisos', 'avisos', 'atajos', 'rendimiento', 'mantenimiento', 'sesion'])
watch(active, (id) => MEDIDAS.has(id) && registrarUso('ajustes', id as DetalleVista), { immediate: true })

function goTo(id: string, focus = false) {
  active.value = id
  recordar(id)
  if (focus) nextTick(() => tablist.value?.querySelector<HTMLElement>(`#aj-tab-${id}`)?.focus())
}

function onTabsKey(e: KeyboardEvent) {
  const ids = sections.value.map((x) => x.id)
  const i = ids.indexOf(current.value.id)
  let n = -1
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') n = (i + 1) % ids.length
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') n = (i - 1 + ids.length) % ids.length
  else if (e.key === 'Home') n = 0
  else if (e.key === 'End') n = ids.length - 1
  if (n < 0) return
  e.preventDefault()
  goTo(ids[n], true)
}

function centrarActiva() {
  tablist.value?.querySelector<HTMLElement>(`#aj-tab-${current.value.id}`)?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
}
watch(() => current.value.id, () => {
  terminarCaptura()
  void nextTick(centrarActiva)
})

onMounted(async () => {
  panel.value = root.value
  await nextTick()
  centrarActiva()
})
</script>

<template>
  <ViewFrame
    ref="frame"
    class="aj"
    :class="{ desk: desktop }"
    role="dialog"
    aria-modal="true"
    :aria-label="t('ajustes.titulo')"
    tabindex="-1"
    :title="t('ajustes.titulo')"
    sticky-head
    show-back
    :back-icon="desktop ? 'close' : 'back'"
    :back-label="desktop ? t('ajustes.cerrar') : t('ajustes.volver')"
    :style="keyboard.open.value && keyboard.height.value ? { height: `${keyboard.height.value}px`, top: `${keyboard.top.value}px`, bottom: 'auto' } : undefined"
    @back="closeAjustes"
    @keydown="onKeydown"
  >
    <template #back>
      <button type="button" class="btn btn-back btn-icon" :aria-label="desktop ? t('ajustes.cerrar') : t('ajustes.volver')" :title="desktop ? t('ajustes.cerrarEsc') : undefined" @click="closeAjustes">
        <Icon :name="desktop ? 'close' : 'back'" :size="18" />
      </button>
    </template>

    <div class="body">
      <div
        ref="tablist"
        role="tablist"
        class="tabs"
        :class="{ nav: desktop }"
        :aria-orientation="desktop ? 'vertical' : 'horizontal'"
        :aria-label="t('ajustes.secciones')"
        @keydown="onTabsKey"
      >
        <button
          v-for="s in sections"
          :id="`aj-tab-${s.id}`"
          :key="s.id"
          type="button"
          role="tab"
          class="tab"
          :class="{ on: current.id === s.id }"
          :aria-selected="current.id === s.id"
          aria-controls="aj-panel"
          :tabindex="current.id === s.id ? 0 : -1"
          @click="goTo(s.id)"
        >
          <Icon :name="s.icon" :size="16" />
          <span>{{ s.title }}</span>
        </button>
      </div>

      <div class="scroll">
        <div id="aj-panel" class="col" role="tabpanel" :aria-labelledby="`aj-tab-${current.id}`">
          <Transition name="pane" mode="out-in">
          <section :key="current.id" class="sec" :aria-labelledby="`aj-${current.id}`">
            <header class="s-head">
              <div>
                <h2 :id="`aj-${current.id}`">{{ current.title }}</h2>
                <p>{{ current.desc }}</p>
              </div>
            </header>

            <div v-if="current.id === 'apariencia'" class="ui-card rows">
              <div class="row">
                <span class="r-txt">{{ t('ajustes.tema.titulo') }}<small>{{ t('ajustes.tema.nota') }}</small></span>
                <SegControl :ref="setSeg" :model-value="theme" :options="THEMES" :label="t('ajustes.tema.titulo')" class="r-seg" @update:model-value="pickTheme" />
              </div>
              <div class="row">
                <span class="r-txt">{{ t('ajustes.animaciones.titulo') }}<small>{{ systemReduced ? t('ajustes.animaciones.reducido') : t('ajustes.animaciones.nota') }}</small></span>
                <SegControl :model-value="motionValue" :options="MOTIONS" :label="t('ajustes.animaciones.titulo')" :disabled="systemReduced" class="r-seg" @update:model-value="setMotion" />
              </div>
              <div class="row">
                <span class="r-txt">{{ t('ajustes.idioma.titulo') }}<small>{{ t('ajustes.idioma.nota') }}</small></span>
                <SegControl :model-value="preferenciaIdioma" :options="IDIOMAS" :label="t('ajustes.idioma.titulo')" class="r-seg" @update:model-value="cambiarPreferencia" />
              </div>
            </div>

            <template v-else-if="current.id === 'ias'">
              <IasSection />
              <h3 class="sub-tit">{{ t('ajustes.ias.usoClaude') }}</h3>
              <ClaudePanel />
            </template>

            <MemoriaSection v-else-if="current.id === 'memoria'" />

            <template v-else-if="current.id === 'permisos'">
              <PermisosInterruptor />
              <PermisosHistorial />
            </template>

            <div v-else-if="current.id === 'avisos'" class="ui-card notif"><NotificationsSection /></div>


            <RendimientoSection v-else-if="current.id === 'rendimiento'" />

            <div v-else-if="current.id === 'atajos'" class="atajos">
              <p v-if="!desktop" class="at-nota">{{ t('ajustes.atajos.nota') }}</p>
              <div v-for="g in grupos" :key="g.grupo" class="ui-card at-grupo">
                <h3>{{ g.grupo }}</h3>
                <ul>
                  <li v-for="(a, i) in g.items" :key="i" class="atajo">
                    <span v-if="a.id && capturando === a.id" class="at-keys at-captura" role="status">{{ t('ajustes.atajos.capturando') }}</span>
                    <span v-else-if="a.teclas.length" class="at-keys">
                      <template v-for="(p, k) in (a.id ? textoPartes(a.id) : partes(a.teclas, a.mod))" :key="k">
                        <kbd v-if="p.tecla">{{ p.txt }}</kbd>
                        <span v-else class="at-plus" aria-hidden="true">{{ p.txt }}</span>
                      </template>
                      <template v-if="a.tambien && !a.id">
                        <span class="at-o">{{ t('ajustes.atajos.o') }}</span>
                        <kbd v-for="(tecla, k) in teclasDe(a.tambien, a.mod)" :key="k">{{ tecla }}</kbd>
                      </template>
                    </span>
                    <span class="at-txt">{{ a.que }}<small>{{ a.donde }}</small>
                      <small v-if="a.id && errorAt?.id === a.id" class="at-error" role="alert">{{ errorAt.texto }}</small>
                    </span>
                    <span v-if="a.id" class="at-acc">
                      <button v-if="capturando === a.id" type="button" class="btn btn-ghost btn-sm" :data-atajo="a.id" @click="cancelarCaptura">{{ t('comun.cancelar') }}</button>
                      <button v-else type="button" class="btn btn-ghost btn-sm" :data-atajo="a.id" :aria-label="t('ajustes.atajos.cambiarDe', { que: a.que })" @click="empezarCaptura(a.id)">{{ t('ajustes.atajos.cambiar') }}</button>
                      <button v-if="comboDe(a.id) !== original(a.id)" type="button" class="btn btn-ghost btn-sm" @click="volverAlOriginal(a.id)">{{ t('ajustes.atajos.original') }}</button>
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            <div v-else-if="current.id === 'mantenimiento'" class="ui-card rows">
              <button class="row act" @click="limpiar">
                <span class="r-txt">{{ t('ajustes.limpiar.titulo') }}<small>{{ t('ajustes.limpiar.nota') }}</small></span>
                <Icon name="chevron" :size="16" />
              </button>
            </div>

            <div v-else class="ui-card rows">
              <div v-if="!confirming" class="row">
                <span class="r-txt">{{ t('ajustes.salir.titulo') }}<small>{{ t('ajustes.salir.nota') }}</small></span>
                <button type="button" class="btn btn-danger-soft" @click="confirming = true">{{ t('ajustes.salir.boton') }}</button>
              </div>
              <div v-else class="confirm">
                <p>{{ t('ajustes.salir.confirmar') }}</p>
                <p v-if="revokeSessionsErr" class="revoke-err" role="alert">{{ revokeSessionsErr }}</p>
                <div class="c-actions">
                  <button type="button" class="btn btn-ghost" :disabled="revoking" @click="confirming = false">{{ t('comun.cancelar') }}</button>
                  <button type="button" class="btn btn-danger" :disabled="revoking" @click="revoke">{{ revoking ? t('ajustes.salir.saliendo') : t('ajustes.salir.boton') }}</button>
                </div>
              </div>
            </div>
          </section>
          </Transition>
        </div>
      </div>
    </div>
  </ViewFrame>
</template>

<style scoped>
.aj {
  position: fixed;
  inset: 0;
  z-index: var(--z-vista);
  background-image: radial-gradient(1000px 420px at 0% -10%, var(--accent-soft), transparent 60%);
  outline: none;
  overflow: hidden;
}
.aj :deep(.vf-body) {
  flex: 1;
  min-height: 0;
  padding: 0;
  gap: 0;
  overflow: hidden;
}
.aj :deep(.vh-title) { font-size: 20px; font-weight: 620; letter-spacing: -0.02em; text-transform: none; color: var(--text); }
.body { flex: 1; min-height: 0; display: flex; flex-direction: column; width: 100%; }
.desk .body { flex-direction: row; }
.tabs { flex: none; display: flex; gap: 6px; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none; padding: 8px var(--gutter); border-bottom: 1px solid var(--line); }
.tabs::-webkit-scrollbar { display: none; }
.tabs .tab { flex: none; height: 44px; padding: 0 16px; }
.tabs .tab.on { color: var(--accent); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.tabs.nav .tab { height: 40px; padding: 0 14px; }
.tabs.nav .tab.on { color: var(--text); background: var(--surface-2); box-shadow: var(--sombra-aro-2); }
.scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: var(--view-pad-top) var(--gutter) calc(40px + env(safe-area-inset-bottom));
  padding-left: max(var(--gutter), env(safe-area-inset-left));
  padding-right: max(var(--gutter), env(safe-area-inset-right));
}
.col { display: grid; gap: 30px; max-width: var(--read-max); margin: 0; min-width: 0; width: 100%; }
.sec { min-width: 0; display: grid; gap: 12px; }
.s-head { display: flex; align-items: center; gap: 12px; padding: 0 2px; }
.s-head h2 { margin: 0; font-family: var(--font-display); font-size: 18px; font-weight: 620; letter-spacing: -0.015em; }
.s-head p { margin: 1px 0 0; font-size: var(--t-md); color: var(--text-3); }
.rows { padding: 4px 18px; }
.row { display: flex; flex-direction: column; align-items: stretch; gap: 12px; width: 100%; padding: 16px 0; text-align: left; }
.row + .row, .row + .confirm { border-top: 1px solid var(--line); }
.r-txt { display: grid; gap: 3px; font-size: var(--t-lg); font-weight: 540; color: var(--text); }
.r-txt small { font-size: var(--t-sm); font-weight: 400; line-height: 1.4; color: var(--text-4); }
.act { flex-direction: row; align-items: center; justify-content: space-between; color: var(--text-3); transition: color 0.2s; }
.act:hover { color: var(--text); }
.notif { padding: 6px 14px 10px; }
.notif :deep(.notif) { border-bottom: 0; margin-bottom: 0; padding: 10px 2px 4px; }
.confirm { padding: 16px 0; }
.confirm p { margin: 0 0 14px; font-size: var(--t-md); line-height: 1.5; color: var(--text-2); }
.c-actions { display: flex; gap: 8px; justify-content: flex-end; }

.desk .body { max-width: none; width: 100%; margin: 0; }
.nav.tabs { flex: none; width: 220px; border-bottom: 0; overflow: visible; padding: 28px 12px 28px var(--gutter); display: flex; flex-direction: column; gap: 4px; align-self: flex-start; position: sticky; top: 0; }
.tab { display: flex; align-items: center; gap: 11px; height: 40px; padding: 0 14px; border-radius: var(--r-12); font-size: var(--t-lg); font-weight: 540; color: var(--text-3); text-align: left; transition: background 0.25s, color 0.25s, scale 0.3s var(--spring); }
@media (hover: hover) and (pointer: fine) {
  .tab:hover { color: var(--text); background: var(--surface-hover); }
}
.tab:active { scale: var(--press-scale); }
.tab.on { color: var(--text); background: var(--surface-2); box-shadow: var(--sombra-aro-2); }
.tab.on :deep(svg) { color: var(--accent); }
.pane-enter-active, .pane-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.pane-enter-from { opacity: 0; transform: translateY(6px); }
.pane-leave-to { opacity: 0; transform: translateY(-6px); }
@media (prefers-reduced-motion: reduce) {
  .pane-enter-active, .pane-leave-active { transition: none; }
}
.desk .scroll { padding: 28px var(--gutter) 80px; }
.desk .col { max-width: 680px; margin: 0 auto; gap: 40px; }
.desk .row { flex-direction: row; align-items: center; justify-content: space-between; gap: 24px; }
.desk .r-seg { width: 260px; flex: none; }
@media (max-width: 1023px) { .r-seg { width: 100%; } }
.atajos { display: grid; gap: 14px; }
.at-nota { margin: 0; font-size: var(--t-md); color: var(--text-3); }
.at-grupo { padding: 14px 18px 6px; }
.sub-tit { margin: 20px 4px 8px; font-size: var(--t-sm); font-weight: 620; letter-spacing: 0.01em; color: var(--text-4); }
.at-grupo h3 { margin: 0 0 4px; font-size: var(--t-sm); font-weight: 620; letter-spacing: 0.01em; color: var(--text-4); }
.at-grupo ul { list-style: none; margin: 0; padding: 0; }
.atajo { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.atajo + .atajo { border-top: 1px solid var(--line); }
.at-keys { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.at-plus, .at-o { font-size: var(--t-sm); color: var(--text-4); }
kbd { display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 7px; border-radius: var(--r-xs); font: 600 12px/1 var(--font-mono); color: var(--text-2); background: var(--keycap); box-shadow: var(--sombra-aro); }
.at-txt { display: grid; gap: 2px; font-size: var(--t-lg); color: var(--text); }
.at-txt small { font-size: var(--t-sm); color: var(--text-4); }
.at-captura { font-size: var(--t-md); color: var(--accent); }
.at-error { color: var(--danger) !important; }
.at-acc { display: flex; flex-wrap: wrap; gap: 8px; }
.desk .atajo { flex-direction: row; align-items: center; gap: 20px; }
.desk .at-txt { flex: 1; }
.desk .at-acc { flex: none; justify-content: flex-end; }
.desk .at-keys { flex: none; width: 240px; }
</style>
