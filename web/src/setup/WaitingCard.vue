<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';

const props = defineProps<{ firstFile: string; otherFiles: number; readsFirstFile: boolean }>();

/** When the usual service is slow, the app asks another one. */
const SLOW_AFTER_SECONDS = 20;

const seconds = ref(0);
const startedAt = Date.now();
const timer = setInterval(() => { seconds.value = Math.floor((Date.now() - startedAt) / 1000); }, 1000);
onBeforeUnmount(() => clearInterval(timer));

const others = computed(() => (props.otherFiles === 1 ? 'your other contract' : `your other ${props.otherFiles} contracts`));
</script>

<template>
  <div class="card waiting">
    <div class="spinner" aria-hidden="true"></div>
    <div class="stack" role="status">
      <template v-if="readsFirstFile">
        <h2>Reading your first contract</h2>
        <p>
          The AI service is looking in <strong>{{ firstFile }}</strong> for the parts that change, such as names, dates and amounts.
          <template v-if="otherFiles > 0">Then we compare it with {{ others }}.</template>
        </p>
        <p v-if="seconds < SLOW_AFTER_SECONDS">This can take up to a minute.</p>
        <p v-else>Still working. It is slower than usual, but it should not take more than a minute.</p>
      </template>
      <template v-else>
        <h2>Checking your contracts</h2>
        <p>This takes a few seconds. Your answers are kept.</p>
      </template>
    </div>
    <p v-if="readsFirstFile" class="muted seconds">Time so far: {{ seconds }} s</p>
  </div>
</template>

<style scoped>
.waiting {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--space-4) var(--space-5);
  align-items: start;
}

.seconds {
  grid-column: 2;
}

.spinner {
  width: 2.5rem;
  height: 2.5rem;
  border: 4px solid var(--color-border);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  animation: turn 1s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spinner {
    animation-duration: 6s;
  }
}
</style>
