<script setup lang="ts">
import { computed, useId } from 'vue';
import { markDifference } from './answers';
import MarkedText from './MarkedText.vue';
import type { Clause } from './types';

const props = defineProps<{ clause: Clause }>();
defineEmits<{ choose: [contract: number]; back: [] }>();

const id = useId();
const texts = computed(() => {
  const marked = markDifference(props.clause.texts.map(({ text }) => text));
  return props.clause.texts.map((item, position) => ({ ...item, marked: marked[position] ?? { before: item.text, marked: '', after: '' } }));
});
</script>

<template>
  <fieldset class="clause" :class="{ open: clause.choice === null }">
    <legend>Which wording should your template use?</legend>
    <div v-if="clause.looksLikeValue" class="message message-warning warning">
      <p><strong>Check this first.</strong> This looks like a value that changes per contract. Go back and fill in its field.</p>
      <button type="button" class="link-button" @click="$emit('back')">Go back to the list</button>
    </div>
    <div class="texts">
      <label v-for="(item, position) in texts" :key="item.contract" class="choice">
        <input
          type="radio"
          :name="id"
          :value="item.contract"
          :checked="clause.choice === item.contract"
          :data-answer="position === 0 ? '' : undefined"
          @change="$emit('choose', item.contract)"
        />
        <span class="text">
          <MarkedText :text="item.marked" />
          <span class="muted files">Used in {{ item.files.join(', ') }}</span>
        </span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.clause {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
  margin: 0;
  padding: var(--space-3) var(--space-4);
  border: 0;
  border-left: 4px solid transparent;
}

.open {
  background: var(--color-warning-soft);
  border-left-color: var(--color-warning);
}

/* A legend ignores the grid and the padding of its fieldset. */
legend {
  float: left;
  width: 100%;
  padding: 0;
  font-weight: 600;
}

.open .warning {
  background: var(--color-surface);
}

.texts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--space-3);
}

.text {
  display: grid;
  gap: var(--space-2);
  align-content: start;
  min-width: 0;
  font-size: 0.9375rem;
}

.files {
  overflow-wrap: anywhere;
  font-size: 0.875rem;
}
</style>
