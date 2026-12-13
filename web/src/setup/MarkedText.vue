<script setup lang="ts">
import type { MarkedText } from './answers';

defineProps<{ text: MarkedText }>();
</script>

<template>
  <span class="marked-text">{{ text.before }}<mark v-if="text.marked">{{ text.marked }}</mark>{{ text.after }}</span>
</template>

<style scoped>
.marked-text {
  overflow-wrap: anywhere;
}

/* Bold and underlined too, so that the value stands out without its colour. */
mark {
  padding: 0 0.125rem;
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  background: var(--color-warning-soft);
}
</style>
