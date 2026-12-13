<script setup lang="ts">
import { useId } from 'vue';
import { markPlace, pagePart } from './answers';
import MarkedText from './MarkedText.vue';
import type { SharedPlace } from './types';

defineProps<{
  place: SharedPlace;
  /** "first" or "second" when the contract has the same sentence more than once. */
  which: string | null;
}>();
defineEmits<{ choose: [code: string] }>();

const id = useId();
</script>

<template>
  <fieldset class="place" :class="{ open: place.choice === null }">
    <legend>What is "{{ place.text }}" here?</legend>
    <p class="sentence"><MarkedText :text="markPlace(place, 120)" /></p>
    <p v-if="which" class="note">This text is in your contract more than once. <strong>This is the {{ which }} one.</strong></p>
    <p v-if="pagePart(place)" class="note">It is in the page {{ pagePart(place) }}.</p>
    <div class="options">
      <label v-for="(option, position) in place.options" :key="option.code" class="choice">
        <input
          type="radio"
          :name="id"
          :value="option.code"
          :checked="place.choice === option.code"
          :data-answer="position === 0 ? '' : undefined"
          @change="$emit('choose', option.code)"
        />
        <span>{{ option.label }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.place {
  display: grid;
  gap: var(--space-2);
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

.note {
  font-size: 0.9375rem;
}

.options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
