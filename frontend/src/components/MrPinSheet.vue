<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import { confirmarPin, mrPin, mrsPin } from '../state/mrs'
import TerminalPinSheet from './TerminalPinSheet.vue'

const mr = mrPin
const nombre = computed(() => (mr.value ? t('cambios.mrs.pin.nombre', { iid: mr.value.iid, repo: mr.value.repo_corto }) : t('cambios.mrs.pin.elMr')))
const merge = computed(() => mrsPin.accion === 'mergear')
const note = computed(() =>
  merge.value
    ? t('cambios.mrs.pin.notaMerge', { nombre: nombre.value, target: mr.value?.target || t('cambios.mrs.pin.destino') })
    : t('cambios.mrs.pin.notaCerrar', { nombre: nombre.value }),
)
</script>

<template>
  <TerminalPinSheet
    :open="mrsPin.open"
    :busy="mrsPin.busy"
    :error="mrsPin.error"
    :listo="mrsPin.listo"
    :listo-txt="mrsPin.listoTxt"
    :locked-until="mrsPin.lockedUntil"
    :title="merge ? t('cambios.mrs.pin.tituloMerge') : t('cambios.mrs.pin.tituloCerrar')"
    :note="note"
    :cta="merge ? t('cambios.mrs.mergear') : t('cambios.mrs.pin.cerrarMr')"
    :danger="!merge"
    @submit="confirmarPin"
    @close="mrsPin.open = false"
  />
</template>
