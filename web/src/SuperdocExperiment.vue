<script setup lang="ts">
// Task 1 experiment: shows the file saved by api/src/superdoc-experiment.ts.
// Delete this component together with that script.
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';
import { onBeforeUnmount, onMounted, ref } from 'vue';

// Served by the Vite dev server straight from the mounted data folder.
const FILE_URL = '/@fs/app/data/superdoc-experiment.docx';
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const status = ref<'loading' | 'ready' | 'error'>('loading');
let viewer: SuperDoc | undefined;

function showError(error: unknown) {
  console.error('The document could not be shown.', error);
  status.value = 'error';
}

onMounted(async () => {
  try {
    const response = await fetch(FILE_URL);
    if (!response.ok) throw new Error(`The file request returned ${response.status}.`);
    // For a missing file, Vite answers 200 with the index page.
    if (response.headers.get('content-type')?.includes('text/html')) throw new Error('The file does not exist yet.');
    const file = new File([await response.arrayBuffer()], 'superdoc-experiment.docx', { type: DOCX_TYPE });

    viewer = new SuperDoc({
      selector: '#viewer',
      document: file,
      documentMode: 'viewing',
      telemetry: { enabled: false },
      onReady: () => {
        status.value = 'ready';
      },
      onContentError: ({ error }) => showError(error),
      onException: ({ error }) => showError(error),
    });
  } catch (error) {
    showError(error);
  }
});

onBeforeUnmount(() => viewer?.destroy());
</script>

<template>
  <main>
    <p v-if="status === 'loading'" role="status">Opening the contract...</p>
    <p v-else-if="status === 'error'" role="alert">
      The contract could not be shown. Create it first with:
      <code>docker compose run --rm api npm run experiment -w api</code>
    </p>
    <div id="viewer"></div>
  </main>
</template>
