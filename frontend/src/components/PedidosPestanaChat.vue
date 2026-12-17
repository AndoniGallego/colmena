<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '../i18n'
import { Flip, gsap, isSoft, useGsap } from '../motion'
import { abrirPedidoPestana, descartarResuelto, pedidosDeSesion, pedidosPestana, rechazarPedidoPestana, resueltosDeSesion } from '../state/pedidosPestana'
import { irAPane } from '../state/irAPane'
import { boardState } from '../state/app'
import { RECHAZADA_VISIBLE_S, resueltoSigueVivo } from '../lib/pedidosPestana'
import PedidoPestanaCard from './PedidoPestanaCard.vue'

const props = defineProps<{ sessionId: string }>()
const pedidos = computed(() => pedidosDeSesion(props.sessionId))
const VENTANA_S = 24 * 3600
// Las últimas 3 de las últimas 24 h, con el más viejo arriba como las tarjetas pendientes. Una «Lanzada ✓» se va
// sola cuando su sesión deja de estar en el tablero.
// Tic que despierta la lista cuando vence la «Rechazada» más próxima.
const tic = ref(0)
const resueltos = computed(() => {
  void tic.value
  const ahora = Date.now() / 1000
  const board = boardState.value.board
  return resueltosDeSesion(props.sessionId)
    .filter((r) => r.ts > ahora - VENTANA_S && resueltoSigueVivo(r, board, ahora))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 3)
    .reverse()
})
let timerRechazada: ReturnType<typeof setTimeout> | undefined
watch(resueltos, (lista) => {
  clearTimeout(timerRechazada)
  const vencen = lista.filter((r) => r.estado === 'rechazada').map((r) => r.ts + RECHAZADA_VISIBLE_S)
  if (!vencen.length) return
  const ms = Math.max(0, Math.min(...vencen) * 1000 - Date.now()) + 50
  timerRechazada = setTimeout(() => tic.value++, ms)
}, { immediate: true })
// ---------- el pedido tocado se resuelve en su lugar ----------
// La tarjeta que se tocó queda quieta (inerte) hasta que llega su fila «Lanzada» o «Rechazada»; ahí la fila crece desde
// la caja de la tarjeta (Flip), el check se dibuja y el foco pasa a la fila. Si la fila no llega, la tarjeta se va sola.
const ESPERA_FILA_MS = 2500
const { run } = useGsap()
/** Cuándo se tocó cada pedido: solo espera su fila si se tocó hace poco (un error deja la tarjeta y se olvida). */
const tocados = new Map<string, number>()
const TOCADO_VIGENTE_MS = 30_000
const recienTocado = (id: string) => Date.now() - (tocados.get(id) ?? -Infinity) < TOCADO_VIGENTE_MS
const esperando = new Map<string, { el: HTMLElement; done: () => void; timer: ReturnType<typeof setTimeout> }>()

function onAbrir(id: string, opciones?: { confirmo_colmena: true }) {
  // Un cierre no deja fila «Lanzada»: su tarjeta se va como siempre.
  if (pedidos.value.find((p) => p.id === id)?.accion !== 'cerrar') tocados.set(id, Date.now())
  void abrirPedidoPestana(id, opciones)
}
function onRechazar(id: string) {
  tocados.set(id, Date.now())
  void rechazarPedidoPestana(id)
}

const idDe = (el: Element) => (el as HTMLElement).dataset.ped ?? ''
const esFila = (el: Element) => el.classList.contains('resuelto')

function salirComun(el: Element, done: () => void) {
  if (isSoft()) run(() => gsap.to(el, { opacity: 0, duration: 0.18, ease: 'power1.out', onComplete: done }))
  else run(() => gsap.to(el, { opacity: 0, y: 4, duration: 0.18, ease: 'power1.out', onComplete: done }))
}

/** Saca la tarjeta del flujo sin moverla de donde se ve: la fila sube a ocupar su lugar. */
function sacarDelFlujo(el: HTMLElement) {
  const { offsetTop, offsetLeft, offsetWidth } = el
  Object.assign(el.style, { position: 'absolute', top: `${offsetTop}px`, left: `${offsetLeft}px`, width: `${offsetWidth}px`, margin: '0' })
}

function enfocar(fila: HTMLElement, tarjeta?: HTMLElement) {
  const a = document.activeElement
  // Solo si el foco se perdió con la tarjeta: no se le roba a quien ya está escribiendo en otro lado.
  if (!a || a === document.body || (tarjeta && tarjeta.contains(a))) fila.focus({ preventScroll: true })
}

function transformar(id: string, fila: HTMLElement) {
  const w = esperando.get(id)
  if (!w) return
  clearTimeout(w.timer)
  esperando.delete(id)
  const tarjeta = w.el
  const check = fila.querySelector('.res-check path')
  // `quieta`: la fila ya entró con la transformación, su animación de entrada no se repite al terminar.
  fila.classList.add('morph', 'quieta')
  // El grupo sostiene su alto: sacar la tarjeta del flujo no achica el hilo de golpe, así el scroll pegado abajo no
  // corrige a mitad del Flip (las medidas y la animación quedan en el mismo marco). Después se achica animado.
  const grupo = fila.parentElement as HTMLElement
  const alto = grupo.offsetHeight
  const hueco = tarjeta.offsetHeight + (parseFloat(getComputedStyle(grupo).rowGap) || 0)
  const natural = Math.max(0, alto - hueco)
  const soltar = () => {
    grupo.style.minHeight = ''
  }
  if (isSoft()) {
    grupo.style.minHeight = `${alto}px`
    sacarDelFlujo(tarjeta)
    run(() => {
      gsap.to(tarjeta, { opacity: 0, duration: 0.18, onComplete: w.done })
      gsap.fromTo(fila, { opacity: 0 }, { opacity: 1, duration: 0.18, onComplete: () => fila.classList.remove('morph') })
      gsap.to(grupo, { minHeight: natural, duration: 0, delay: 0.18, onComplete: soltar })
    })
  } else {
    // Las demás tarjetas y filas también se acomodan deslizando, no a los saltos.
    const otros = [...grupo.children].filter((el) => el !== tarjeta && el !== fila) as HTMLElement[]
    const estado = Flip.getState([tarjeta, ...otros])
    grupo.style.minHeight = `${alto}px`
    sacarDelFlujo(tarjeta)
    run(() => {
      Flip.from(estado, { targets: [fila, ...otros], duration: 0.42, ease: 'power3.inOut', scale: false, simple: true, onComplete: () => fila.classList.remove('morph') })
      gsap.to(grupo, { minHeight: natural, duration: 0.42, ease: 'power3.inOut', onComplete: soltar })
      gsap.to(tarjeta, { opacity: 0, duration: 0.14, ease: 'power1.out', onComplete: w.done })
      gsap.fromTo(fila.children, { opacity: 0 }, { opacity: 1, duration: 0.24, delay: 0.08, ease: 'power1.out' })
      if (check) gsap.fromTo(check, { drawSVG: '0%' }, { drawSVG: '100%', duration: 0.35, delay: 0.16, ease: 'power2.out' })
    })
  }
  enfocar(fila, tarjeta)
}

function onEnter(el: Element, done: () => void) {
  const id = idDe(el)
  if (esFila(el)) {
    done()
    if (esperando.has(id)) transformar(id, el as HTMLElement)
    else if (recienTocado(id)) enfocar(el as HTMLElement)
    tocados.delete(id)
    return
  }
  const desde = isSoft() ? { opacity: 0 } : { opacity: 0, y: 4 }
  run(() => gsap.fromTo(el, desde, { opacity: 1, y: 0, duration: 0.18, ease: 'power1.out', clearProps: 'opacity,transform', onComplete: done }))
}

function onLeave(el: Element, done: () => void) {
  // Mientras sale, el grupo no se oculta aunque quede vacío (ver .vacio en el CSS).
  el.classList.add('ped-leave-active')
  const id = idDe(el)
  if (esFila(el) || !recienTocado(id)) return salirComun(el, done)
  el.setAttribute('inert', '')
  const timer = setTimeout(() => {
    esperando.delete(id)
    tocados.delete(id)
    salirComun(el, done)
  }, ESPERA_FILA_MS)
  esperando.set(id, { el: el as HTMLElement, done, timer })
}

onBeforeUnmount(() => {
  clearTimeout(timerRechazada)
  for (const w of esperando.values()) clearTimeout(w.timer)
  esperando.clear()
})

function irA(pane: string) {
  try {
    irAPane(pane)
  } catch {
    /* la sesión puede haberse cerrado */
  }
}
</script>

<template>
  <TransitionGroup
    tag="div"
    class="pedidos-chat"
    :css="false"
    :class="{ vacio: !pedidos.length && !resueltos.length }"
    role="region"
    :aria-label="t('tarjetas.pedidosChat.aria')"
    @enter="onEnter"
    @leave="onLeave"
  >
    <PedidoPestanaCard
      v-for="p in pedidos"
      :key="p.id"
      class="ped-item"
      :data-ped="p.id"
      :data-flip-id="'ped-' + p.id"
      :pedido="p"
      :busy="!!pedidosPestana.porId[p.id]?.enviando"
      :error="pedidosPestana.porId[p.id]?.error"
      :vista="pedidosPestana.porId[p.id]?.vista"
      @abrir="onAbrir"
      @rechazar="onRechazar"
    />
    <div v-for="r in resueltos" :key="'r-' + r.id" class="resuelto" :data-estado="r.estado" :data-ped="r.id" :data-flip-id="'ped-' + r.id" tabindex="-1">
      <svg v-if="r.estado === 'lanzada' && !r.sin_pegar" class="res-check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="res-estado">{{ r.estado === 'rechazada' ? t('tarjetas.pedidosChat.rechazada') : r.sin_pegar ? t('compartido.pedidosEstado.sinPegar') : t('tarjetas.pedidosChat.lanzada') }}</span>
      <span class="res-nombre">{{ r.titulo }}</span>
      <button v-if="r.pane_id" class="res-ir hit" type="button" @click="irA(r.pane_id)">{{ t('tarjetas.pedidosChat.irASesion') }}</button>
      <button class="res-quitar hit" type="button" :aria-label="t('tarjetas.pedidosChat.quitar')" @click="descartarResuelto(r.id)">×</button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.pedidos-chat {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 6px;
  min-width: 0;
  /* La fila «Lanzada» crece desde la tarjeta (Flip) con la tarjeta flotando encima; si la animación queda a medias, nada
     se sale a los costados ni le da scroll horizontal al chat. `clip` no crea scroll; el margen deja ver el foco. */
  overflow-x: clip;
  overflow-clip-margin: 4px;
}
.pedidos-chat.vacio:not(:has(.ped-leave-active)) {
  display: none;
}
.resuelto {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  min-width: 0;
  padding: 0 8px;
  font-size: var(--t-sm, var(--t-xs));
  color: var(--text-4);
  animation: res-entra 180ms ease-out;
}
.resuelto[data-estado='lanzada'] .res-estado,
.res-check {
  color: var(--ok, var(--text-2));
}
.res-check {
  flex: none;
  margin-right: -3px;
}
/* Mientras crece desde la tarjeta no desborda; y como ya entró transformándose, no repite su entrada. */
.resuelto.morph {
  overflow: hidden;
}
.resuelto.quieta {
  animation: none;
}
.resuelto:focus-visible {
  outline: 2px solid var(--accent, var(--text-2));
  outline-offset: 2px;
  border-radius: var(--r-sm);
}
.resuelto:focus:not(:focus-visible) {
  outline: none;
}
.res-estado {
  flex: none;
  font-weight: 600;
}
.res-nombre {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.res-ir {
  flex: none;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
.res-quitar {
  flex: none;
  min-width: 28px;
  min-height: 28px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-4);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
.res-quitar:active {
  color: var(--text-2);
}
.res-quitar:focus-visible {
  outline: 2px solid var(--accent, var(--text-2));
  outline-offset: 2px;
}
.res-ir:active {
  background: var(--surface-2);
}
.res-ir:focus-visible {
  outline: 2px solid var(--accent, var(--text-2));
  outline-offset: 2px;
}
@media (pointer: coarse) {
  .resuelto,
  .res-ir,
  .res-quitar {
    min-height: 44px;
  }
  .res-quitar {
    min-width: 44px;
  }
}
@media (hover: hover) and (pointer: fine) {
  .res-quitar:hover {
    color: var(--text-2);
    background: var(--surface-2);
  }
  .res-ir:hover {
    background: var(--surface-2);
  }
}
@keyframes res-entra {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .resuelto {
    animation: none;
  }
}
.ped-item {
  max-width: 100%;
  min-width: 0;
}
</style>
