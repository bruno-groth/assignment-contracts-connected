<script setup lang="ts">
import type { SuperDoc } from 'superdoc';
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';

/** A Word file, or the address of one. */
const props = defineProps<{ source: Blob | string }>();

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const status = ref<'loading' | 'ready' | 'error'>('loading');
const pages = useTemplateRef('pages');
let viewer: SuperDoc | undefined;
/** Changes with every new source, so that a slow earlier one cannot replace it. */
let current = 0;

function close() {
  current += 1;
  viewer?.destroy();
  viewer = undefined;
  pages.value?.replaceChildren();
}

async function open() {
  close();
  const opened = current;
  status.value = 'loading';

  const showError = (error: unknown) => {
    if (opened !== current) return;
    console.error('The document could not be shown.', error);
    status.value = 'error';
  };

  try {
    // Loaded here because it is large and most screens do not need it.
    const [{ SuperDoc }, file] = await Promise.all([import('superdoc'), readFile(props.source), import('superdoc/style.css')]);
    if (opened !== current || !pages.value) return;
    const selector = pages.value.appendChild(document.createElement('div'));
    viewer = new SuperDoc({
      selector,
      document: file,
      documentMode: 'viewing',
      ui: false,
      zoom: { mode: 'fit-width' },
      telemetry: { enabled: false },
      onReady: () => {
        if (opened === current && status.value === 'loading') status.value = 'ready';
      },
      onContentError: ({ error }) => showError(error),
      onException: ({ error }) => showError(error),
    });
  } catch (error) {
    showError(error);
  }
}

async function readFile(source: Blob | string): Promise<File> {
  if (typeof source !== 'string') return new File([source], 'contract.docx', { type: DOCX_TYPE });
  const response = await fetch(source);
  if (!response.ok) throw new Error(`The document request returned ${response.status}.`);
  return new File([await response.arrayBuffer()], 'contract.docx', { type: DOCX_TYPE });
}

onMounted(open);
watch(() => props.source, open);
onBeforeUnmount(close);
</script>

<template>
  <div class="preview" role="region" aria-label="Document preview" tabindex="0">
    <p v-if="status === 'loading'" class="preview-note" role="status">Opening the document...</p>
    <div v-else-if="status === 'error'" class="preview-note" role="alert">
      <p>The document could not be shown here.</p>
      <button type="button" class="button" @click="open">Try again</button>
    </div>
    <div ref="pages" :class="{ hidden: status === 'error' }"></div>
  </div>
</template>

<style scoped>
.preview {
  height: 100%;
  min-height: 24rem;
  overflow: auto;
  background: var(--color-backdrop);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}

.preview-note {
  padding: var(--space-4);
}

/* The viewer draws a text cursor even when nothing can be typed. */
.preview :deep(.ts-caret) {
  display: none !important;
}

.hidden {
  display: none;
}
</style>
