<script setup lang="ts">
import { t } from '../i18n'
import { cerrarModoAuto, confirmarModoAuto, modoAutoPin } from '../state/modoAuto'
import TerminalPinSheet from './TerminalPinSheet.vue'
</script>

<template>
  <TerminalPinSheet
    :open="modoAutoPin.open"
    :busy="modoAutoPin.busy"
    :error="modoAutoPin.error"
    :locked-until="modoAutoPin.lockedUntil"
    :title="t('hojas.modoAuto.titulo')"
    :note="t('hojas.modoAuto.nota')"
    :cta="t('hojas.modoAuto.titulo')"
    @submit="confirmarModoAuto"
    @close="cerrarModoAuto"
  />
</template>
