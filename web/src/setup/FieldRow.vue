<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import {
  canKeepOwnText, clearestPlace, cleanPasted, isOtherCase, isUnanswered, isUnusedDraft, isWholeParagraph, markPlace, mustExplainDifference, pagePart,
} from './answers';
import MarkedText from './MarkedText.vue';
import type { FieldAnswer, ReviewedField } from './types';

const props = defineProps<{
  field: ReviewedField;
  /** Her newest answer, which can be newer than `field`. */
  answer: string | null;
  hint?: string;
  /** Why her last text could not be used. */
  refusal: string | null;
  /** Her last answer that worked, after one that did not. */
  previous: FieldAnswer | null;
  /** With one contract nothing can be double-checked, which is said once above the list. */
  hasOtherFiles: boolean;
  /** All its places were given to other fields. */
  hasNoPlace: boolean;
}>();
const emit = defineEmits<{ answer: [answer: FieldAnswer] }>();
/** The text she is changing. Held by the screen, so that it is not lost and not forgotten when she saves. */
const draft = defineModel<string | undefined>('draft', { required: true });

const id = useId();
const isDraftEmpty = ref(false);
const row = useTemplateRef('row');
const input = useTemplateRef('input');
const confirmButton = useTemplateRef('confirmButton');
const changeButton = useTemplateRef('changeButton');

/** With a suggestion she can answer with one click, so there is nothing to paste. */
const needsText = computed(() => props.field.status === 'not_found' && props.field.suggestion === null);
const isEditorOpen = computed(() => needsText.value || draft.value !== undefined);
/** She opened the editor of a text that was fine. People try to enter the details of the new contract here. */
const isCorrecting = computed(() => isEditorOpen.value && !needsText.value);
const text = computed({ get: () => draft.value ?? props.answer ?? '', set: (typed) => { draft.value = typed; } });
const isOpen = computed(() =>
  isUnanswered(props.field) || props.field.suggestion !== null || props.hasNoPlace || isUnusedDraft(draft.value, props.answer));
const place = computed(() => clearestPlace(props.field));

const problem = computed(() => {
  if (isDraftEmpty.value) return 'Paste the text first, or choose "Not in my contracts".';
  return props.refusal;
});

// The control she used can disappear, so the keyboard needs a place to continue: the next question in
// this row, or else its Change button. When she already moved on to another row, the focus stays there.
let isAnswered = false;
watch(() => props.field, async () => {
  if (!isAnswered) return;
  isAnswered = false;
  await focusRow();
});
async function focusRow() {
  await nextTick();
  const { activeElement } = document;
  if (activeElement !== document.body && !row.value?.contains(activeElement)) return;
  (input.value ?? confirmButton.value ?? changeButton.value)?.focus();
  showRow();
}
/** The row grows when its editor opens or a message appears, and the save bar would cover that part. */
const showRow = () => row.value?.scrollIntoView({ block: 'nearest' });

async function change() {
  draft.value = props.answer ?? '';
  await nextTick();
  input.value?.select();
  showRow();
}

function useDraft() {
  const sourceText = cleanPasted(text.value);
  isDraftEmpty.value = sourceText === '';
  if (isDraftEmpty.value) {
    input.value?.focus();
    return;
  }
  // The same text again would ask again about a suggestion she already answered.
  if (!needsText.value && !isUnusedDraft(sourceText, props.answer)) cancel();
  else answer({ sourceText });
}

function close() {
  isDraftEmpty.value = false;
  draft.value = undefined;
}

function cancel() {
  close();
  void focusRow();
}

function answer(given: Omit<FieldAnswer, 'code'>) {
  close();
  isAnswered = true;
  emit('answer', { code: props.field.code, ...given });
}
</script>

<template>
  <li ref="row" class="row" :class="{ open: isOpen }">
    <div class="name">
      <h3 :id="`${id}-label`">{{ field.label }}</h3>
      <p v-if="hint && isEditorOpen" class="field-hint">{{ hint }}</p>
    </div>

    <div class="content">
      <template v-if="!needsText">
        <p v-if="field.status === 'not_in_contracts'" class="muted">Not in my contracts</p>
        <p v-else class="value">{{ field.sourceText }}</p>

        <p v-if="field.status === 'not_double_checked' && hasOtherFiles" class="note">
          <strong>We couldn't double-check this one.</strong> Your other contracts show no different value, so please check that it is right.
        </p>
        <p v-if="place && !isWholeParagraph(place)" class="sentence"><MarkedText :text="markPlace(place)" /></p>

        <details v-if="field.places.length > 0" class="places">
          <summary>In {{ field.places.length }} {{ field.places.length === 1 ? 'place' : 'places' }}</summary>
          <ul>
            <li v-for="item in field.places" :key="`${item.part}-${item.index}-${item.start}`">
              <span v-if="pagePart(item)">Page {{ pagePart(item) }}: </span><MarkedText :text="markPlace(item)" />
            </li>
          </ul>
        </details>
      </template>

      <p v-else-if="field.sourceText === null" class="note">
        <strong>We couldn't find this one.</strong>
        <template v-if="field.optional"> You can skip it.</template>
        <template v-else-if="mustExplainDifference(field)"> Your contracts use different wording somewhere, and this could be why.</template>
      </p>

      <div v-if="field.suggestion !== null && !isEditorOpen" class="stack question">
        <p v-if="isOtherCase(field)">
          Your contract has this with other capital letters: <strong>"{{ field.suggestion }}"</strong>. Should we use that?
        </p>
        <p v-else>Is the full text <strong>"{{ field.suggestion }}"</strong>?</p>
        <div class="actions">
          <button ref="confirmButton" type="button" class="button" data-answer @click="answer({ sourceText: field.suggestion })">
            {{ isOtherCase(field) ? 'Yes, use that' : 'Yes, use the full text' }}
          </button>
          <button v-if="canKeepOwnText(field)" type="button" class="button" @click="answer({ sourceText: field.sourceText, keepAsIs: true })">
            No, keep "{{ field.sourceText }}"
          </button>
        </div>
      </div>

      <p v-if="hasNoPlace" class="note">
        <strong>No place is left for this one.</strong> You gave all its places to other details. Choose again below, or change this one.
      </p>

      <div v-if="previous">
        <button type="button" class="button back" :aria-describedby="`${id}-label`" @click="answer(previous)">Go back to "{{ previous.sourceText }}"</button>
      </div>

      <form v-if="isEditorOpen" class="stack editor" @submit.prevent="useDraft">
        <p v-if="isCorrecting" :id="`${id}-purpose`" class="field-hint">
          This only corrects which text we found in your contract. You enter the details of the new contract later.
        </p>
        <div class="field">
          <label :for="`${id}-text`">
            Paste it from your contract<span class="visually-hidden">: {{ field.label }}</span>
          </label>
          <textarea
            :id="`${id}-text`"
            ref="input"
            v-model="text"
            class="input"
            rows="1"
            data-answer
            :aria-invalid="problem !== null"
            :aria-describedby="`${id}-purpose ${id}-problem`"
            @keydown.enter.prevent="useDraft"
            @keydown.esc="!needsText && cancel()"
          ></textarea>
          <p v-if="problem" :id="`${id}-problem`" class="field-message" role="alert">{{ problem }}</p>
        </div>
        <div class="actions">
          <button type="submit" class="button" :aria-describedby="`${id}-label`">Use this text</button>
          <button type="button" class="button" :aria-describedby="`${id}-label`" @click="answer({ sourceText: null })">Not in my contracts</button>
          <button v-if="!needsText" type="button" class="link-button" @click="cancel">Cancel</button>
        </div>
      </form>
    </div>

    <button v-if="!isEditorOpen" ref="changeButton" type="button" class="link-button change" :aria-describedby="`${id}-label`" @click="change">
      Change
    </button>
  </li>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 8.5rem minmax(0, 1fr) auto;
  gap: var(--space-1) var(--space-3);
  align-items: baseline;
  padding: var(--space-3) var(--space-4);
  border-left: 4px solid transparent;
  /* The height of the save bar. */
  scroll-margin-bottom: 10rem;
}

.open {
  background: var(--color-warning-soft);
  border-left-color: var(--color-warning);
}

h3 {
  font-size: 0.9375rem;
}

.content {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}

.value {
  overflow-wrap: anywhere;
}

.sentence,
.places {
  color: var(--color-muted);
  font-size: 0.875rem;
}

.places summary {
  width: fit-content;
  cursor: pointer;
}

.places ul {
  display: grid;
  gap: var(--space-1);
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}

.note {
  font-size: 0.9375rem;
}

.question,
.editor {
  gap: var(--space-2);
  padding-top: var(--space-1);
}

/* It can have a long text in it. */
.question .button,
.back {
  text-align: left;
}

textarea {
  field-sizing: content;
}

.change {
  font-size: 0.9375rem;
}
</style>
