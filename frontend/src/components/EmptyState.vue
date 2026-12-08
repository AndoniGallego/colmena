<script setup lang="ts">
import Icon from './Icon.vue'

type IconName = InstanceType<typeof Icon>['$props']['name']

defineProps<{
  icon?: IconName
  /** Una celda vacía grande en lugar del ícono; una por pantalla. */
  celda?: boolean
  title?: string
}>()
</script>

<template>
  <div class="empty">
    <slot name="icon">
      <i v-if="celda" class="celda-vacia" aria-hidden="true" />
      <Icon v-else-if="icon" :name="icon" :size="26" />
    </slot>
    <p v-if="title" class="empty-title">{{ title }}</p>
    <p v-if="$slots.default" class="empty-text"><slot /></p>
    <div v-if="$slots.action" class="empty-action">
      <slot name="action" />
    </div>
  </div>
</template>

<style scoped>
.empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 40px 16px;
  text-align: center;
  color: var(--text-4);
}

.celda-vacia {
  display: block;
  width: 56px;
  height: 56px;
  background: var(--text-4);
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
  opacity: 0.3;
}

.empty-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 600;
  color: var(--text-2);
}

.empty-text {
  margin: 0;
  max-width: 300px;
  font-size: var(--t-lg);
  line-height: 1.45;
  color: var(--text-3);
}

.empty-action {
  margin-top: 4px;
}
</style>
