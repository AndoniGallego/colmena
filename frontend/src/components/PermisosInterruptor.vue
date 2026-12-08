<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { ApiError, type PermisosAjustes } from '../api/types'
import { getPermisosAjustes, permisosAjustesEvent, setPermisosAjustes } from '../state/app'
import { t } from '../i18n'
import TerminalPinSheet from './TerminalPinSheet.vue'

const ajustes = ref<PermisosAjustes | null>(null)
const busy = ref(false)
const pinAbierto = ref(false)
const error = ref<string | null>(null)
const lockedUntil = ref<number | null>(null)

onMounted(async () => {
  try {
    ajustes.value ??= await getPermisosAjustes()
  } catch {
    error.value = t('secciones.permisos.errorLeer')
  }
})

watch(permisosAjustesEvent, (e) => {
  if (e) ajustes.value = e.ajustes
})

function mensaje(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) {
    lockedUntil.value = Date.now() + (e.retryAfter ?? 600) * 1000
    return t('secciones.permisos.demasiados')
  }
  if (e instanceof ApiError && e.status === 403) return t('secciones.permisos.pinMal')
  return e instanceof ApiError ? e.detail : t('secciones.permisos.errorGuardar')
}

async function aplicar(desdeApp: boolean, pin?: string) {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    ajustes.value = await (pin === undefined ? setPermisosAjustes(desdeApp) : setPermisosAjustes(desdeApp, pin))
    pinAbierto.value = false
  } catch (e) {
    error.value = mensaje(e)
  } finally {
    busy.value = false
  }
}

function alternar() {
  if (!ajustes.value || busy.value) return
  if (ajustes.value.desde_app) void aplicar(false)
  else {
    error.value = null
    lockedUntil.value = null
    pinAbierto.value = true
  }
}
</script>

<template>
  <div class="ui-card perm">
    <div class="fila">
      <span class="r-txt">
        {{ t('secciones.permisos.aprobar') }}
        <small v-if="ajustes">{{ t('secciones.permisos.espera', { s: ajustes.espera }) }}<template v-if="ajustes.origen === 'config'"> · {{ t('secciones.permisos.deConfig') }}</template></small>
      </span>
      <button type="button" class="sw-btn" :aria-label="t('secciones.permisos.aprobar')" :disabled="!ajustes || busy" @click="alternar">
        <span class="switch" role="switch" :aria-checked="!!ajustes?.desde_app" :class="{ on: ajustes?.desde_app }"><i /></span>
      </button>
    </div>
    <p v-if="error && !pinAbierto" class="err" role="alert">{{ error }}</p>
  </div>
  <TerminalPinSheet
    :open="pinAbierto"
    :busy="busy"
    :error="error"
    :locked-until="lockedUntil"
    :title="t('secciones.permisos.aprobar')"
    :note="t('secciones.permisos.nota')"
    :cta="t('secciones.permisos.prender')"
    @submit="(pin: string) => aplicar(true, pin)"
    @close="pinAbierto = false"
  />
</template>

<style scoped>
.perm { margin-bottom: 12px; padding: 4px 16px; }
.fila { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 0; }
.r-txt { display: grid; gap: 3px; font-size: var(--t-lg); font-weight: 540; color: var(--text); min-width: 0; }
.r-txt small { font-size: var(--t-sm); font-weight: 400; line-height: 1.4; color: var(--text-4); }
.sw-btn { display: grid; place-items: center; min-width: 48px; min-height: 48px; padding: 0; border: 0; background: none; cursor: pointer; }
.err { margin: 0 0 12px; font-size: var(--t-md); color: var(--danger); }
</style>
