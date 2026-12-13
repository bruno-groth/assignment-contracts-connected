<script setup lang="ts">
import { computed } from 'vue';
import type { ApiError } from '../shared/http';
import { splitSentences } from './answers';

const props = defineProps<{
  error: ApiError;
  /** The names in this upload. */
  files: string[];
  /** Rows she can correct instead, when the problem is about them. */
  rows?: { code: string; label: string }[];
  canRetry?: boolean;
}>();
defineEmits<{ remove: [name: string]; retry: []; row: [code: string] }>();

const file = computed(() => (props.error.file !== undefined && props.files.includes(props.error.file) ? props.error.file : null));
const sentences = computed(() => splitSentences(props.error.sentence ?? ''));
</script>

<template>
  <div class="message message-error stack" role="alert">
    <p><strong>We need your help here.</strong> {{ error.message }}</p>
    <div v-if="sentences.length > 0" class="sentences">
      <p>{{ sentences.length > 1 ? 'The contract says:' : 'This is the text in the contract:' }}</p>
      <blockquote v-for="(sentence, position) in sentences" :key="position">{{ sentence }}</blockquote>
    </div>
    <p v-if="file">File: <strong>{{ file }}</strong></p>
    <p v-if="file && files.length > 1 && file === files[0]">
      This is the contract we read first. If you remove it, we read the next one instead, and you check the list again.
    </p>
    <div class="actions">
      <button v-if="file" type="button" class="button" data-answer @click="$emit('remove', file)">
        {{ files.length > 1 ? 'Remove this file and continue' : 'Remove this file and choose another' }}
      </button>
      <button v-if="canRetry" type="button" class="button" data-answer @click="$emit('retry')">Try again</button>
      <button v-for="{ code, label } in rows" :key="code" type="button" class="link-button" @click="$emit('row', code)">
        Check {{ label }} in the list
      </button>
    </div>
  </div>
</template>

<style scoped>
.sentences {
  display: grid;
  gap: var(--space-2);
}

blockquote {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  overflow-wrap: anywhere;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
</style>
