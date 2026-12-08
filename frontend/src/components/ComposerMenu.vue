<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useFocusTrap } from '../lib/focusTrap'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { gsap, isSoft, useGsap } from '../motion'
import { t } from '../i18n'
import Icon from './Icon.vue'

export type OpcionMenu = 'comandos' | 'archivo' | 'terminal'

const props = withDefaults(
  defineProps<{
    disabled?: boolean
    comandosOk: boolean
    terminalOk: boolean
    archivoOk?: boolean
    /** Por qué una opción está apagada, si no es la caja vacía. */
    pistas?: Partial<Record<OpcionMenu, string>>
  }>(),
  { archivoOk: true, pistas: () => ({}) },
)
const emit = defineEmits<{ elegir: [tipo: OpcionMenu] }>()

const { run } = useGsap()
const raiz = ref<HTMLElement | null>(null)
const boton = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const abierto = ref(false)
const hoja = ref(false)

const opciones = computed(() => [
  { tipo: 'comandos' as const, icono: 'slash' as const, titulo: t('chat.composer.menuComandos'), ayuda: t('chat.composer.menuComandosAyuda'), ok: props.comandosOk },
  { tipo: 'archivo' as const, icono: 'doc' as const, titulo: t('chat.composer.menuArchivo'), ayuda: t('chat.composer.menuArchivoAyuda'), ok: props.archivoOk },
  { tipo: 'terminal' as const, icono: 'terminal' as const, titulo: t('chat.composer.menuTerminal'), ayuda: t('chat.composer.menuTerminalAyuda'), ok: props.terminalOk },
])

const esHoja = () => window.matchMedia('(max-width: 639px)').matches
hoja.value = esHoja()
const ayudaDe = (o: { tipo: OpcionMenu; ayuda: string; ok: boolean }) =>
  o.ok ? o.ayuda : (props.pistas[o.tipo] ?? t('chat.composer.menuSoloVacia'))

function abrir() {
  if (props.disabled) return
  hoja.value = esHoja()
  abierto.value = true
}

function cerrar(devolverFoco = true) {
  abierto.value = false
  if (devolverFoco) nextTick(() => boton.value?.focus())
}

function alternar() {
  if (abierto.value) cerrar(false)
  else abrir()
}

function elegir(o: { tipo: OpcionMenu; ok: boolean }) {
  if (!o.ok) return
  cerrar(false)
  emit('elegir', o.tipo)
}

const items = () => Array.from(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])

function onMenuKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    cerrar()
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const lista = items()
  if (!lista.length) return
  const i = lista.indexOf(document.activeElement as HTMLElement)
  const paso = e.key === 'ArrowDown' ? 1 : -1
  lista[(i + paso + lista.length) % lista.length]?.focus()
}

function onFocusOut(e: FocusEvent) {
  if (!abierto.value || hoja.value) return
  const a = e.relatedTarget
  if (a instanceof Node && !raiz.value?.contains(a)) cerrar(false)
}

watch(
  () => props.disabled,
  (d) => {
    if (d) cerrar(false)
  },
)

function fuera(e: Event) {
  if (e.target instanceof Node && raiz.value?.contains(e.target)) return
  cerrar(false)
}

watch(abierto, (on) => {
  if (on && !hoja.value) {
    document.addEventListener('pointerdown', fuera)
    nextTick(() => items()[0]?.focus())
  } else {
    document.removeEventListener('pointerdown', fuera)
  }
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', fuera))

const { onKeydown } = useFocusTrap(panel, () => abierto.value && hoja.value, {
  onEscape: () => cerrar(),
  initial: () => panel.value?.querySelector<HTMLElement>('button.opcion:not([aria-disabled="true"])') ?? panel.value,
})
useSheetSwipe(panel, () => cerrar(), { activo: () => hoja.value })

function onEnter(el: Element, done: () => void) {
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(el.querySelector('.sheet-scrim'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0)
    tl.fromTo(el.querySelector('.cm-panel'), { yPercent: 100 }, { yPercent: 0, duration: 0.55, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  if (isSoft()) return void run(() => gsap.to(el, { opacity: 0, duration: 0.15, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.to(el.querySelector('.sheet-scrim'), { opacity: 0, duration: 0.22 }, 0)
    tl.to(el.querySelector('.cm-panel'), { yPercent: 100, duration: 0.3, ease: 'power3.in' }, 0)
  })
}
</script>

<template>
  <div ref="raiz" class="cm" @focusout="onFocusOut">
    <button
      ref="boton"
      type="button"
      class="menu-btn keycap"
      :class="{ abierto }"
      :disabled="disabled"
      :aria-haspopup="hoja ? 'dialog' : 'menu'"
      :aria-expanded="abierto ? 'true' : 'false'"
      :aria-label="t('chat.composer.menuAbrir')"
      @click.stop="alternar"
    >
      <Icon name="slash" :size="17" />
    </button>

    <Transition name="pop">
      <div v-if="abierto && !hoja" ref="menu" class="pop" role="menu" :aria-label="t('chat.composer.menuTitulo')" @keydown="onMenuKey">
        <button
          v-for="o in opciones"
          :key="o.tipo"
          type="button"
          role="menuitem"
          class="item"
          :aria-disabled="o.ok ? undefined : 'true'"
          @click.stop="elegir(o)"
        >
          <Icon :name="o.icono" :size="16" />
          <span class="textos">
            <span class="titulo">{{ o.titulo }}</span>
            <span class="ayuda">{{ ayudaDe(o) }}</span>
          </span>
        </button>
      </div>
    </Transition>

    <Teleport to="body">
      <Transition :css="false" @enter="onEnter" @leave="onLeave">
        <div v-if="abierto && hoja" class="sheet-root cm-sheet" @keydown="onKeydown">
          <div class="sheet-scrim" @click="cerrar()" />
          <section ref="panel" class="sheet-panel cm-panel" role="dialog" aria-modal="true" aria-labelledby="cm-titulo" tabindex="-1">
            <i class="sheet-grip" aria-hidden="true" />
            <h2 id="cm-titulo" class="sheet-title">{{ t('chat.composer.menuTitulo') }}</h2>
            <div ref="menu" class="opciones">
              <button
                v-for="o in opciones"
                :key="o.tipo"
                type="button"
                class="opcion"
                :aria-disabled="o.ok ? undefined : 'true'"
                @click="elegir(o)"
              >
                <Icon :name="o.icono" :size="18" />
                <span class="textos">
                  <span class="titulo">{{ o.titulo }}</span>
                  <span class="ayuda">{{ ayudaDe(o) }}</span>
                </span>
              </button>
            </div>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.cm {
  position: relative;
  display: flex;
}
.menu-btn {
  flex: none;
  width: 44px;
  min-height: 44px;
  align-self: stretch;
  display: grid;
  place-items: center;
  color: var(--text-3);
  touch-action: manipulation;
  user-select: none;
}
.menu-btn :deep(svg) {
  transition: rotate 0.35s var(--spring);
}
.menu-btn.abierto {
  color: var(--accent);
}
.menu-btn.abierto :deep(svg) {
  rotate: -8deg;
}
@media (hover: hover) and (pointer: fine) {
  .menu-btn:hover:not(:disabled) {
    color: var(--text);
  }
}
@media (min-width: 1024px) {
  .menu-btn { width: 40px; min-height: 40px; }
}
.menu-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.pop {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  z-index: 4;
  display: grid;
  gap: 2px;
  width: min(300px, 80vw);
  padding: 4px;
  border-radius: var(--r-card);
  background: var(--surface);
  box-shadow: var(--shadow-pop);
  transform-origin: bottom left;
}
.pop-enter-active { transition: opacity 0.14s ease-out, transform 0.18s var(--ease-out); }
.pop-leave-active { transition: opacity 0.1s ease-in; }
.pop-enter-from { opacity: 0; transform: translateY(4px) scale(0.97); }
.pop-leave-to { opacity: 0; }

.item,
.opcion {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--r-sm);
  background: none;
  color: var(--text-2);
  font: inherit;
  text-align: left;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  transition: background 0.12s, scale 0.15s ease-out;
}
.item:active:not([aria-disabled='true']),
.opcion:active:not([aria-disabled='true']) {
  scale: 0.98;
}
.item:focus-visible,
.opcion:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (hover: hover) and (pointer: fine) {
  .item:hover:not([aria-disabled='true']),
  .opcion:hover:not([aria-disabled='true']) {
    background: var(--surface-2);
    color: var(--text);
  }
}
.item[aria-disabled='true'],
.opcion[aria-disabled='true'] {
  opacity: 0.5;
  cursor: default;
}
.item :deep(svg),
.opcion :deep(svg) {
  flex: none;
  color: var(--text-3);
}
.textos {
  display: grid;
  min-width: 0;
}
.titulo {
  font-size: var(--t-md);
  color: var(--text);
}
.ayuda {
  font-size: var(--t-sm);
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cm-sheet {
  z-index: var(--z-hoja);
}
.opciones {
  display: grid;
  gap: 4px;
  margin-top: 10px;
}
.opcion {
  min-height: 56px;
  padding: 8px 12px;
  background: var(--surface-2);
}
.opcion .titulo {
  font-size: var(--t-lg);
}
@media (prefers-reduced-motion: reduce) {
  .pop-enter-active, .pop-leave-active { transition: opacity 0.1s; }
  .pop-enter-from { transform: none; }
}
</style>
