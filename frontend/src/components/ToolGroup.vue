<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { toolLine, type IndexedItem } from '../lib/transcript'
import { gsap, isSoft, useGsap } from '../motion'
import Icon from './Icon.vue'
import LibChips from './LibChips.vue'
import { t } from '../i18n'

const props = defineProps<{ tools: IndexedItem[]; live?: boolean; quiet?: boolean }>()

const COLLAPSE_FROM = 3
const open = ref(false)
/** El pliegue solo existe en el DOM abierto o mientras termina de cerrarse; `abierto` es la clase que dispara la transición. */
const enDom = ref(false)
const abierto = ref(false)
const root = ref<HTMLElement | null>(null)
const fold = ref<HTMLElement | null>(null)

const lines = computed(() => props.tools.map((x) => ({ key: x.idx, ...toolLine(x.name, x.summary) })))
const foldable = computed(() => lines.value.length >= COLLAPSE_FROM)
/** Las anteriores viven en el pliegue (cerrado con altura 0); la última queda siempre a la vista. */
const earlier = computed(() => (foldable.value ? lines.value.slice(0, -1) : []))
const shown = computed(() => (foldable.value ? lines.value.slice(-1) : lines.value))
const foldId = `tg-${useId()}`
const hidden = computed(() => lines.value.length - 1)
const libIds = computed(() => [...new Set(props.tools.flatMap((x) => x.lib_ids ?? []))])

const { run } = useGsap()

let respaldo: ReturnType<typeof setTimeout> | undefined

function sacarDelDom() {
  clearTimeout(respaldo)
  if (!open.value) enDom.value = false
}

async function toggle() {
  open.value = !open.value
  if (!open.value) {
    abierto.value = false
    // Si la transición no corre (movimiento reducido, pestaña oculta) transitionend no llega: sale igual.
    respaldo = setTimeout(sacarDelDom, 450)
    return
  }
  clearTimeout(respaldo)
  enDom.value = true
  await nextTick()
  void fold.value?.offsetHeight // entra cerrado y recién después se abre, para que la altura anime
  abierto.value = true
  if (isSoft() || !fold.value) return
  // La altura la abre el CSS; las líneas solo se funden detrás, sin viajar.
  run(() => gsap.from(fold.value!.querySelectorAll('li'), { opacity: 0, duration: 0.32, ease: 'power2.out', stagger: 0.02 }))
}

onBeforeUnmount(() => clearTimeout(respaldo))

onMounted(() => {
  if (!root.value || props.quiet) return
  if (isSoft()) run(() => gsap.from(root.value, { opacity: 0, duration: 0.25 }))
  else run(() => gsap.from(root.value, { opacity: 0, x: -8, duration: 0.5, ease: 'power3.out', delay: 0.05 }))
})
</script>

<template>
  <div ref="root" class="tools" :class="{ live }">
    <div v-if="foldable && enDom" :id="foldId" ref="fold" class="fold" :class="{ open: abierto }" :inert="!abierto || undefined" @transitionend.self="sacarDelDom">
      <div class="clip">
        <ul class="lines">
          <li v-for="l in earlier" :key="l.key">
            <Icon :name="l.icon" :size="12" />
            <span class="verb">{{ l.verb }}</span>
            <span class="target mono" :title="l.target">{{ l.target }}</span>
          </li>
        </ul>
      </div>
    </div>
    <ul class="lines">
      <li v-for="(l, i) in shown" :key="l.key" :class="{ last: i === shown.length - 1 }">
        <Icon :name="l.icon" :size="12" />
        <span class="verb">{{ l.verb }}</span>
        <span class="target mono" :title="l.target">{{ l.target }}</span>
      </li>
    </ul>
    <button v-if="foldable" type="button" class="more mono" :aria-expanded="open" :aria-controls="enDom ? foldId : undefined" @click.stop="toggle">
      <Icon name="chevron" :size="11" :class="{ flip: open }" />
      {{ open ? t('chat.tools.ocultar') : t('chat.tools.mas', { n: hidden }) }}
    </button>
    <LibChips v-if="libIds.length" :ids="libIds" />
  </div>
</template>

<style scoped>
.tools {
  margin: 2px 0 6px 26px;
  padding-left: 12px;
  border-left: 1px dashed var(--line-2);
  display: grid;
  gap: 3px;
  justify-items: start;
  min-width: 0;
}
/* Mostrar N más abre con altura, como AgentRow y SubagentesStrip: de 0fr a 1fr. */
.fold {
  display: grid;
  grid-template-rows: 0fr;
  max-width: 100%;
  transition: grid-template-rows 0.32s var(--mov-entra);
}
.fold.open {
  grid-template-rows: 1fr;
}
.clip {
  min-height: 0;
  overflow: hidden;
}
.fold .lines {
  padding-bottom: 2px;
}
.lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 2px;
  max-width: 100%;
}
li {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: var(--t-sm);
  line-height: 1.7;
  color: var(--text-3);
}
li svg {
  flex: none;
  color: var(--text-4);
}
.verb {
  flex: none;
}
.target {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
  color: var(--text-4);
}
.live li.last svg {
  color: var(--accent);
}
.live li.last .verb {
  color: var(--text-2);
}
.more {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px 0 5px;
  border-radius: var(--r-pill);
  font-size: var(--t-xs);
  color: var(--text-3);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
  transition: color 0.2s, background 0.2s, scale 0.35s var(--spring);
}
.more:active {
  scale: var(--press-scale);
}
.more svg {
  transition: rotate 0.35s var(--spring);
}
.more svg.flip {
  rotate: 90deg;
}
@media (hover: hover) and (pointer: fine) {
  .more:hover {
    color: var(--text);
    background: var(--surface-hover);
  }
}
@media (prefers-reduced-motion: reduce) {
  .fold,
  .more svg {
    transition: none;
  }
}
:root[data-motion='soft'] .fold {
  transition: none;
}
</style>
