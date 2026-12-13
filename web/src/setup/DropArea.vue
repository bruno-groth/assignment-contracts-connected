<script setup lang="ts">
import { ref } from 'vue';

/** `isSmall` adds a contract to the ones she already has. */
defineProps<{ isSmall?: boolean }>();
const emit = defineEmits<{ files: [files: File[]] }>();

const isOver = ref(false);

function onDrop(event: DragEvent) {
  isOver.value = false;
  send(event.dataTransfer?.files);
}

function onChoose(event: Event) {
  const input = event.target as HTMLInputElement;
  send(input.files);
  // Otherwise choosing the same file again does nothing.
  input.value = '';
}

function send(files: FileList | null | undefined) {
  if (files && files.length > 0) emit('files', [...files]);
}
</script>

<template>
  <label
    class="drop-area"
    :class="{ over: isOver, small: isSmall }"
    @dragover.prevent="isOver = true"
    @dragleave="isOver = false"
    @drop.prevent="onDrop"
  >
    <input class="visually-hidden" type="file" multiple accept=".docx" @change="onChoose" />
    <template v-if="isSmall">
      <span class="button">Add another contract</span>
      <span class="muted">or drop it here</span>
    </template>
    <template v-else>
      <span class="title">Drop your past subcontracts here</span>
      <span class="button button-primary">Choose files</span>
      <span class="muted">Word files (.docx), one or more</span>
    </template>
  </label>
</template>

<style scoped>
.drop-area {
  display: grid;
  gap: var(--space-3);
  justify-items: center;
  padding: calc(2 * var(--space-6)) var(--space-5);
  text-align: center;
  background: var(--color-surface);
  border: 2px dashed var(--color-control);
  border-radius: var(--radius);
  cursor: pointer;
}

.drop-area:hover,
.over {
  background: var(--color-primary-soft);
  border-color: var(--color-primary);
}

.over {
  border-style: solid;
}

/* The focus is on the hidden file input. */
.drop-area:has(:focus-visible) {
  outline: 3px solid var(--color-primary);
  outline-offset: 2px;
}

.small {
  grid-auto-flow: column;
  justify-content: start;
  align-items: center;
  padding: var(--space-3);
}

.title {
  font-size: 1.25rem;
  font-weight: 600;
}
</style>
