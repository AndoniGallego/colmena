<script setup lang="ts">
import { ref } from 'vue'
import { URL_REPO } from '../lib/modoDemo'
import { t } from '../i18n'
import Icon from './Icon.vue'

// Flota sobre la app en escritorio. En el celu (hasta 768 px) ocupa su propio lugar arriba, en el flujo, y la app
// resta su alto (--demo-alto): fijo tapaba el header del chat y la barra. Igual se puede cerrar por la visita.
const CLAVE = 'colmena-demo-aviso-cerrado'
const leer = () => { try { return sessionStorage.getItem(CLAVE) === '1' } catch { return false } }
const cerrado = ref(leer())
function cerrar(): void {
  cerrado.value = true
  try { sessionStorage.setItem(CLAVE, '1') } catch { /* sin storage: queda cerrado hasta recargar */ }
}
</script>

<template>
  <aside v-if="!cerrado" class="demo" :aria-label="t('tablero.demo.aviso')">
    <span class="demo-dot" aria-hidden="true" />
    <span class="demo-txt">{{ t('tablero.demo.texto') }}</span>
    <a class="demo-link" :href="URL_REPO" target="_blank" rel="noopener noreferrer">
      {{ t('tablero.demo.repo') }} <Icon name="external" :size="12" />
    </a>
    <button type="button" class="demo-cerrar" :aria-label="t('tablero.demo.cerrar')" @click="cerrar">
      <Icon name="close" :size="12" />
    </button>
  </aside>
</template>

<style scoped>
.demo {
  position: fixed;
  z-index: var(--z-barra);
  /* Abajo a la izquierda: a la derecha tapaba el botón de enviar del chat. */
  left: max(12px, env(safe-area-inset-left));
  bottom: max(12px, env(safe-area-inset-bottom));
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 24px);
  padding: 0 4px 0 12px;
  height: var(--h-sm);
  border-radius: var(--r-pill);
  font-size: var(--t-sm);
  color: var(--text-2);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: var(--sombra-borde-2);
}
.demo-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--accent-marca);
}
.demo-txt {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.demo-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  font-weight: 540;
  color: var(--text);
  text-decoration: none;
  touch-action: manipulation;
  transition: background 0.2s, scale 0.15s var(--ease-out);
}
.demo-link::before {
  content: '';
  position: absolute;
  inset: -10px -4px;
}
.demo-cerrar {
  position: relative;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  margin-left: -4px;
  border-radius: var(--r-pill);
  color: var(--text-3);
  touch-action: manipulation;
  transition: background 0.2s, color 0.2s, scale 0.15s var(--ease-out);
}
.demo-cerrar::before {
  content: '';
  position: absolute;
  inset: -10px -6px;
}
.demo-link:active,
.demo-cerrar:active {
  scale: var(--press-scale);
}
.demo-cerrar:focus-visible,
.demo-link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .demo-link:hover,
  .demo-cerrar:hover {
    background: var(--surface-hover);
    color: var(--text);
  }
}
@media (max-width: 1023px) {
  .demo {
    bottom: calc(84px + max(0px, env(safe-area-inset-bottom)));
  }
}
@media (max-width: 768px) {
  .demo {
    position: static;
    display: flex;
    width: 100%;
    max-width: none;
    justify-content: center;
    height: var(--demo-alto);
    padding: 0 4px 0 10px;
    gap: 6px;
    font-size: var(--t-xs);
    border-radius: 0;
    box-shadow: inset 0 -1px 0 var(--line);
  }
  .demo-link {
    height: var(--demo-alto);
    padding: 0 8px;
    border-radius: 0;
  }
  .demo-link::before,
  .demo-cerrar::before {
    inset: 0;
  }
  .demo-cerrar {
    width: var(--demo-alto);
    height: var(--demo-alto);
    margin-left: 0;
    border-radius: 0;
  }
}
@media (display-mode: standalone) and (max-width: 768px) {
  .demo {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .demo-link,
  .demo-cerrar {
    transition: none;
  }
}
</style>

<style>
:root {
  --demo-alto: 28px;
}
</style>
