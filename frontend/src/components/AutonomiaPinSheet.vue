<script setup lang="ts">
import { t } from '../i18n'
import { autonomiaSheet, cerrarAutonomia, confirmarAutonomia } from '../state/autonomia'
import TerminalPinSheet from './TerminalPinSheet.vue'
</script>

<template>
  <TerminalPinSheet
    :open="autonomiaSheet.paso === 'pin'"
    :busy="autonomiaSheet.busy"
    :error="autonomiaSheet.error"
    :locked-until="autonomiaSheet.lockedUntil"
    :title="t('hojas.autonomia.titulo')"
    :note="t('hojas.autonomia.nota')"
    :cta="t('hojas.autonomia.titulo')"
    @submit="confirmarAutonomia"
    @close="cerrarAutonomia"
  />
</template>
