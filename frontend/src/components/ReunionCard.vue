<script setup lang="ts">
import { ref, watch } from 'vue'
import { ApiError } from '../api/types'
import { duracionLabel, type ReunionGuardada } from '../lib/reunion'
import { capitalize } from '../lib/formato'
import { getLibraryCharla } from '../state/app'
import { t } from '../i18n'

const props = defineProps<{
  data: ReunionGuardada
  itemId: string
  /** La charla sigue en disco; se borra a los 90 días. */
  tieneCharla: boolean
}>()

const charla = ref<string | null>(null)
const cargando = ref(false)
const error = ref(false)
const borrada = ref(false)
let seq = 0

watch(() => props.itemId, () => {
  seq++
  borrada.value = false
  charla.value = null
  cargando.value = false
  error.value = false
})

async function verCharla() {
  if (cargando.value) return
  const mine = ++seq
  cargando.value = true
  error.value = false
  try {
    const texto = await getLibraryCharla(props.itemId)
    if (mine === seq) charla.value = texto
  } catch (e) {
    if (mine === seq) {
      if (e instanceof ApiError && e.status === 404) borrada.value = true
      else error.value = true
    }
  } finally {
    if (mine === seq) cargando.value = false
  }
}
</script>

<template>
  <article class="reunion" :aria-label="t('tarjetas.reunion.aria', { titulo: data.titulo })">
    <header class="cab">
      <span class="ico" aria-hidden="true">🎙️</span>
      <h3 class="tit">{{ data.titulo }}</h3>
    </header>
    <p v-if="data.tema" class="tema">{{ data.tema }}</p>
    <dl class="datos">
      <div><dt>{{ t('tarjetas.reunion.duracion') }}</dt><dd class="mono">{{ duracionLabel(data.duracion_s) }}</dd></div>
      <div><dt>{{ t('tarjetas.reunion.inicio') }}</dt><dd class="mono">{{ data.inicio }}</dd></div>
      <div><dt>{{ t('tarjetas.reunion.fin') }}</dt><dd class="mono">{{ data.fin }}</dd></div>
      <div class="ancho"><dt>{{ t('tarjetas.reunion.comoTermino') }}</dt><dd>{{ t(`tarjetas.reunion.motivo.${data.motivo}`) }}</dd></div>
    </dl>
    <ul v-if="data.repos.length" class="repos" :aria-label="t('tarjetas.reunion.repos')">
      <li v-for="r in data.repos" :key="r" class="mono">{{ r }}</li>
    </ul>

    <section v-if="data.resumen.length" class="bloque">
      <h4>{{ t('tarjetas.reunion.resumen') }}</h4>
      <ul class="puntos">
        <li v-for="(x, i) in data.resumen" :key="i">{{ x }}</li>
      </ul>
    </section>
    <p v-if="data.nota" class="nota-ia">{{ data.nota }}</p>
    <section v-if="data.pendientes.length" class="bloque">
      <h4>{{ t('tarjetas.reunion.pendientes') }}</h4>
      <ul class="puntos">
        <li v-for="(x, i) in data.pendientes" :key="i">{{ x }}</li>
      </ul>
    </section>
    <section v-if="data.tocadas.length" class="bloque">
      <h4>{{ t('tarjetas.reunion.tocado') }}</h4>
      <ul class="tocadas">
        <li v-for="(x, i) in data.tocadas" :key="i" class="tocada">
          <p class="texto"><b v-if="x.tipo" class="tipo mono">{{ capitalize(x.tipo) }}</b>{{ x.texto }}</p>
          <p v-if="x.respuesta" class="respuesta"><span>{{ t('tarjetas.reunion.respuesta') }}</span>{{ x.respuesta }}</p>
          <p v-if="x.archivos.length" class="archivos mono">{{ x.archivos.join(' · ') }}</p>
        </li>
      </ul>
    </section>

    <section class="bloque charla">
      <h4>{{ t('tarjetas.reunion.charla') }}</h4>
      <p v-if="!tieneCharla || borrada" class="vacio">{{ t('tarjetas.reunion.borrada') }}</p>
      <template v-else>
        <button v-if="charla === null" type="button" class="btn" :disabled="cargando" @click="verCharla">
          {{ cargando ? t('tarjetas.reunion.cargando') : t('tarjetas.reunion.ver') }}
        </button>
        <p v-if="error" class="vacio" role="alert">{{ t('tarjetas.reunion.error') }}</p>
        <pre v-if="charla !== null" class="pre mono" tabindex="0" :aria-label="t('tarjetas.reunion.completa')">{{ charla }}</pre>
      </template>
    </section>
  </article>
</template>

<style scoped>
.reunion {
  display: grid;
  gap: 14px;
  max-width: 820px;
  margin: 0 auto;
  padding: 14px;
  min-width: 0;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
}
.cab {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.tema {
  margin: 0;
  font-size: var(--t-md);
  line-height: 1.45;
  color: var(--text-2);
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
.nota-ia { margin: 0; font-size: var(--t-sm); color: var(--text-4); text-wrap: pretty; overflow-wrap: anywhere; }
.tit {
  margin: 0;
  font-family: var(--font-display);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.015em;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.datos {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 14px;
  margin: 0;
}
.datos div {
  min-width: 0;
}
.datos .ancho {
  grid-column: 1 / -1;
}
dt {
  font-size: var(--t-xs);
  color: var(--text-3);
}
dd {
  margin: 1px 0 0;
  font-size: var(--t-md);
  color: var(--text);
  overflow-wrap: anywhere;
}
.repos {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.repos li {
  padding: 2px 9px;
  border-radius: var(--r-pill);
  font-size: var(--t-xs);
  color: var(--text-2);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
  overflow-wrap: anywhere;
}
.bloque h4 {
  margin: 0 0 6px;
  font-size: var(--t-sm);
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--text-3);
}
.puntos,
.tocadas {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.puntos li {
  position: relative;
  padding-left: 16px;
  font-size: var(--t-lg);
  line-height: 1.5;
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
.puntos li::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 0.62em;
  width: 5px;
  height: 5px;
  border-radius: var(--r-circulo);
  background: var(--accent-marca);
}
.tocada {
  padding: 8px 10px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
  min-width: 0;
}
.tocada p {
  margin: 0;
  font-size: var(--t-md);
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.tipo {
  margin-right: 8px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  font-size: 10px;
  font-weight: 500;
  color: var(--accent);
  background: var(--accent-soft);
}
.respuesta {
  margin-top: 4px !important;
  color: var(--text-2);
}
.respuesta span {
  margin-right: 6px;
  font-size: var(--t-xs);
  color: var(--text-3);
}
.archivos {
  margin-top: 4px !important;
  font-size: var(--t-xs) !important;
  color: var(--text-3);
}
.vacio {
  margin: 0;
  font-size: var(--t-md);
  color: var(--text-2);
}
.btn {
  min-height: 44px;
  padding: 0 18px;
  border-radius: var(--r-pill);
  font-size: var(--t-lg);
  color: var(--text);
  box-shadow: var(--sombra-aro-2);
  touch-action: manipulation;
  transition: background 0.2s, box-shadow 0.2s, scale 0.3s var(--spring);
}
.btn:active {
  scale: var(--press-scale);
}
.btn:disabled {
  opacity: 0.6;
}
.btn:focus-visible,
.pre:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .btn:hover {
    background: var(--surface-hover);
    box-shadow: var(--sombra-aro-accent);
  }
}
.pre {
  margin: 0;
  max-height: min(60dvh, 520px);
  padding: 12px;
  overflow: auto;
  overscroll-behavior: contain;
  font-size: var(--t-sm);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
}
@media (max-width: 519px) {
  .datos {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .reunion {
    padding: 12px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .btn {
    transition: none;
  }
}
</style>
