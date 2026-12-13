<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, useTemplateRef, watch } from 'vue';
import DocumentPreview from '../shared/DocumentPreview.vue';
import { ApiFailure, request, type ApiError } from '../shared/http';
import {
  answerFor, answerToGoBackTo, clauseId, FIELD_HINTS, fieldId, fieldsWithoutPlace, firstAnswers, inOrder, isLeftOut, NAME_ID, openItems, placeId,
  PROBLEM_ID, refusalOf, rowOrder, unusedDrafts, whichOne, withAccepted, withClause, withField, withoutOldChoices, withPlace,
  type Accepted, type Drafts,
} from './answers';
import ClauseCard from './ClauseCard.vue';
import DropArea from './DropArea.vue';
import FieldRow from './FieldRow.vue';
import { readFiles, type ContractFile } from './files';
import ProblemCard from './ProblemCard.vue';
import SharedPlaceCard from './SharedPlaceCard.vue';
import type { Answers, FieldAnswer, Review, SavedTemplate, Setup } from './types';
import WaitingCard from './WaitingCard.vue';

const FIXED_DATES_ID = 'setup-fixed-dates';

const emit = defineEmits<{
  /** The template exists from now on, and she can still look through it. */
  created: [];
  /** She continues to her first contract. */
  saved: [templateId: string];
}>();

type Phase = 'choose' | 'reading' | 'review' | 'saving' | 'saved';
const phase = ref<Phase>('choose');

/** The contracts of the current setup. The first one is read, the others are compared with it. */
const files = shallowRef<ContractFile[]>([]);
/** The contracts being sent, which become `files` when that works. */
const sending = shallowRef<{ files: ContractFile[]; readsFirstFile: boolean }>({ files: [], readsFirstFile: true });
const fileNotes = ref<string[]>([]);

const setup = shallowRef<Setup | null>(null);
const answers = shallowRef<Answers>({ fields: [], placeChoices: [], clauseChoices: [] });
const drafts = ref<Drafts>({});
const accepted = shallowRef<Accepted>({});
const order = ref<string[]>([]);
const isReadByHand = ref(false);
const showsOptional = ref(false);
const templateName = ref('Subcontract');
const saved = shallowRef<SavedTemplate | null>(null);

/** A request that failed, with the files it was about. */
const failure = shallowRef<{ error: ApiError; files: ContractFile[]; retry: () => void } | null>(null);
const showsWhatIsOpen = ref(false);

const title = computed(() => {
  if (phase.value === 'saved') return 'Your template is ready';
  return phase.value === 'review' || phase.value === 'saving' ? 'Check what we found' : 'Set up your template';
});
const fileNames = computed(() => files.value.map(({ name }) => name));
const rows = computed(() => inOrder(setup.value?.fields ?? [], order.value).filter((field) => showsOptional.value || !isLeftOut(field)));
const leftOut = computed(() => (showsOptional.value ? [] : (setup.value?.fields ?? []).filter(isLeftOut)));
const withoutPlace = computed(() => (setup.value ? fieldsWithoutPlace(setup.value).map(({ code }) => code) : []));
const open = computed(() => (setup.value ? openItems(setup.value, order.value, templateName.value, unusedDrafts(drafts.value, answers.value)) : []));
const problem = computed(() => {
  if (failure.value) return { ...failure.value, canRetry: failure.value.error.file === undefined };
  const error = setup.value?.problem;
  return error ? { error, files: files.value, canRetry: false } : null;
});
const problemRows = computed(() =>
  (setup.value?.fields ?? []).filter(({ code }) => problem.value?.error.fields?.includes(code)));
const preview = computed(() => {
  if (saved.value) return `/api/templates/${saved.value.id}/document`;
  return (phase.value === 'reading' ? sending.value.files : files.value)[0]?.file;
});

// A row must not disappear with her text in it, when a check finds that the field is optional after all.
watch(setup, (current) => {
  if (current?.fields.some((field) => isLeftOut(field) && drafts.value[field.code] !== undefined)) showsOptional.value = true;
});

// ---------------------------------------------------------------------------
// Adding and removing contracts
// ---------------------------------------------------------------------------

async function addFiles(added: File[]) {
  const current = filesToAddTo(added.map(({ name }) => name));
  const { contracts, notes } = await readFiles(added, current.map(({ name }) => name));
  fileNotes.value = notes;
  if (contracts.length > 0) await start([...current, ...contracts]);
}

/** After a refused file, she can add only the corrected one, or drop all of them again. */
function filesToAddTo(newNames: string[]): ContractFile[] {
  const refused = failure.value?.error.file;
  if (!failure.value || refused === undefined) return files.value;
  return failure.value.files.filter(({ name }) => name !== refused && !newNames.includes(name));
}

async function removeFile(name: string) {
  fileNotes.value = [];
  const left = (problem.value?.files ?? []).filter((file) => file.name !== name);
  if (left.length > 0) await start(left);
  else startOver();
}

function startOver() {
  latestCheck++;
  isBehind = false;
  files.value = [];
  setup.value = null;
  drafts.value = {};
  failure.value = null;
  fileNotes.value = [];
  void show('choose');
}

/** Sends the contracts. Her answers are about the first one, so they are kept while that one stays. */
async function start(next: ContractFile[]) {
  const keepsAnswers = setup.value !== null && next[0] === files.value[0];
  const before = phase.value;
  latestCheck++;
  failure.value = null;
  sending.value = { files: next, readsFirstFile: !keepsAnswers };
  void show('reading');
  try {
    let result = await createSetup(next, keepsAnswers ? answers.value.fields : undefined);
    // The wording choices name a contract by its position, which can be another one now.
    let given = keepsAnswers ? { ...answers.value, clauseChoices: [] } : firstAnswers(result);
    if (given.placeChoices.length > 0) {
      result = { ...result, ...await checkSetup(result.id, given) };
      given = withoutOldChoices(given, result);
    }
    files.value = next;
    setup.value = result;
    answers.value = given;
    accepted.value = withAccepted(keepsAnswers ? accepted.value : {}, given, result.fields);
    isBehind = false;
    if (!keepsAnswers) {
      drafts.value = {};
      order.value = rowOrder(result.fields);
      isReadByHand.value = result.suggestedBy === null;
      showsOptional.value = false;
    }
    showsWhatIsOpen.value = false;
    await show('review');
  } catch (error) {
    failure.value = { error: errorOf(error), files: next, retry: () => void start(next) };
    await show(before);
    // The list is back, but the check of her last answer was stopped above.
    if (isBehind) checking = check(answers.value);
  }
}

const createSetup = (contracts: ContractFile[], fields?: FieldAnswer[]) =>
  request<Setup>('POST', '/api/setups', {
    files: contracts.map(({ name, content }) => ({ name, content })),
    ...(fields ? { fields } : {}),
  });
const checkSetup = (id: string, given: Answers) => request<Review>('POST', `/api/setups/${id}/check`, given);

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

/** Only the answer to the newest check is used. */
let latestCheck = 0;
let checking: Promise<void> = Promise.resolve();
/** The screen does not show her newest answer yet, because its check is running, was stopped or failed. */
let isBehind = false;

function change(next: Answers) {
  answers.value = next;
  isBehind = true;
  failure.value = null;
  showsWhatIsOpen.value = false;
  checking = check(next);
}

async function check(given: Answers) {
  const current = ++latestCheck;
  try {
    const review = await withSetup((id) => checkSetup(id, given));
    if (current !== latestCheck || !setup.value) return;
    setup.value = { ...setup.value, ...review };
    answers.value = withoutOldChoices(given, review);
    accepted.value = withAccepted(accepted.value, given, review.fields);
    isBehind = false;
  } catch (error) {
    if (current !== latestCheck) return;
    // A refused contract is the bigger problem, so that message stays.
    failure.value ??= { error: errorOf(error), files: files.value, retry: () => change(answers.value) };
    await goTo(PROBLEM_ID);
  }
}

/** The app forgets unfinished setups when it restarts. The contracts are still here, so they are sent again. */
async function withSetup<T>(send: (id: string) => Promise<T>): Promise<T> {
  try {
    return await send(setup.value?.id ?? '');
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.status !== 404 || !setup.value) throw error;
    const { id } = await createSetup(files.value, answers.value.fields);
    setup.value = { ...setup.value, id };
    return send(id);
  }
}

async function showOptional() {
  const [first] = leftOut.value;
  showsOptional.value = true;
  if (first) await goTo(fieldId(first.code));
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

async function save() {
  if (phase.value !== 'review') return;
  // Already here, so that she cannot save twice or change an answer while the last check is still running.
  phase.value = 'saving';
  await checking;
  if (isBehind) {
    change(answers.value);
    await checking;
  }
  if (isBehind) return backToReview(PROBLEM_ID);

  failure.value = null;
  const [first] = open.value;
  if (first) {
    showsWhatIsOpen.value = true;
    return backToReview(first.target);
  }
  try {
    saved.value = await withSetup((setupId) =>
      request<SavedTemplate>('POST', '/api/templates', { setupId, name: templateName.value.trim(), ...answers.value }));
    emit('created');
    await show('saved');
  } catch (error) {
    failure.value = { error: errorOf(error), files: files.value, retry: () => void save() };
    await backToReview(PROBLEM_ID);
  }
}

async function backToReview(target: string) {
  phase.value = 'review';
  await goTo(target);
}

// ---------------------------------------------------------------------------
// Moving around
// ---------------------------------------------------------------------------

const heading = useTemplateRef('heading');

async function show(next: Phase) {
  phase.value = next;
  await nextTick();
  // She can be in her contract meanwhile, which must not move.
  if (!heading.value?.isConnected) return;
  window.scrollTo({ top: 0 });
  heading.value.focus({ preventScroll: true });
}

/** Brings her to a part of the screen, ready to answer. */
async function goTo(id: string) {
  await nextTick();
  const element = document.getElementById(id);
  element?.scrollIntoView({ block: 'center' });
  (element?.querySelector<HTMLElement>('[data-answer]') ?? element)?.focus({ preventScroll: true });
}

function errorOf(error: unknown): ApiError {
  if (error instanceof ApiFailure) return error.error;
  console.error(error);
  return { code: 'UNEXPECTED', message: 'Something went wrong. Please try again.' };
}

/** A file dropped beside the drop area would replace this page, and her answers with it. */
const ignoreDrop = (event: DragEvent) => event.preventDefault();
onActivated(() => {
  window.addEventListener('dragover', ignoreDrop);
  window.addEventListener('drop', ignoreDrop);
});
function stopIgnoringDrops() {
  window.removeEventListener('dragover', ignoreDrop);
  window.removeEventListener('drop', ignoreDrop);
}
onDeactivated(stopIgnoringDrops);
onBeforeUnmount(stopIgnoringDrops);
</script>

<template>
  <div class="stack">
    <h1 ref="heading" tabindex="-1">{{ title }}</h1>

    <div v-if="phase === 'choose'" class="stack choose">
      <p>
        Add a few subcontracts you have already sent. We turn them into a template, so that your next contract is a short form.
        You do this once.
      </p>
      <div v-if="problem" :id="PROBLEM_ID" tabindex="-1">
        <ProblemCard
          :error="problem.error"
          :files="problem.files.map(({ name }) => name)"
          :can-retry="problem.canRetry"
          @remove="removeFile"
          @retry="failure?.retry()"
        />
      </div>
      <div v-if="fileNotes.length > 0" class="message message-warning" role="status">
        <p v-for="note in fileNotes" :key="note">{{ note }}</p>
      </div>
      <DropArea @files="addFiles" />
      <p>
        <strong>An AI service reads your first contract</strong> and suggests which parts change, such as names and amounts.
        You confirm them. It never writes or changes your wording.
      </p>
      <p class="muted">
        Two or three contracts are best, because we compare them to double-check what changes. With only one, there is nothing to compare it with.
      </p>
    </div>

    <div v-else class="columns">
      <WaitingCard
        v-if="phase === 'reading'"
        :first-file="sending.files[0]?.name ?? ''"
        :other-files="sending.files.length - 1"
        :reads-first-file="sending.readsFirstFile"
      />

      <div v-else-if="phase === 'saved' && saved" class="card stack">
        <div class="message message-success" role="status">
          <p><strong>Saved as "{{ saved.name }}".</strong></p>
          <p>
            We checked {{ saved.wording.paragraphs }} paragraphs against your contracts. Only the details you confirmed were replaced.
            <template v-if="answers.clauseChoices.length > 0">Where your contracts differ, the template has the wording you chose.</template>
          </p>
        </div>
        <p>
          This is your template. The words in [brackets] are filled in for each new contract. Please look through it once: no name, date
          or amount from an old contract should be left.
        </p>
        <div class="actions">
          <button type="button" class="button button-primary" @click="emit('saved', saved.id)">Start my first contract</button>
        </div>
      </div>

      <div v-else-if="setup" class="stack">
        <div class="stack" :inert="phase === 'saving'">
          <p>
            These are the details that change in each contract. Check that each one is right. All other wording stays exactly as it is.
          </p>
          <p class="muted files">
            From <strong>{{ fileNames[0] }}</strong><template v-if="fileNames.length > 1">, compared with {{ fileNames.slice(1).join(' and ') }}</template>.
            <button type="button" class="link-button" @click="startOver">Use other contracts</button>
          </p>

          <div v-if="problem" :id="PROBLEM_ID" tabindex="-1">
            <ProblemCard
              :error="problem.error"
              :files="problem.files.map(({ name }) => name)"
              :rows="problemRows"
              :can-retry="problem.canRetry"
              @remove="removeFile"
              @retry="failure?.retry()"
              @row="(code) => goTo(fieldId(code))"
            />
          </div>
          <div v-if="fileNotes.length > 0" class="message message-warning" role="status">
            <p v-for="note in fileNotes" :key="note">{{ note }}</p>
          </div>
          <div v-if="isReadByHand" class="message message-warning">
            <p>
              <strong>We couldn't read your contract automatically.</strong> You can still do it yourself: copy each detail from the
              contract beside this list. We check each one right away.
            </p>
          </div>
          <div v-if="files.length === 1" class="message stack">
            <p>
              <strong>With one contract, we can't double-check anything.</strong> Add another one and we compare them. Your answers are kept.
            </p>
            <DropArea is-small @files="addFiles" />
          </div>

          <ul class="list" aria-label="Details that change in each contract">
            <FieldRow
              v-for="field in rows"
              :id="fieldId(field.code)"
              :key="field.code"
              v-model:draft="drafts[field.code]"
              tabindex="-1"
              :field="field"
              :answer="answerFor(answers, field.code)"
              :hint="FIELD_HINTS[field.code]"
              :refusal="refusalOf(field, setup.fields, fileNames[0] ?? '')"
              :previous="answerToGoBackTo(field, accepted)"
              :has-other-files="files.length > 1"
              :has-no-place="withoutPlace.includes(field.code)"
              @answer="(answer) => change(withField(answers, answer))"
            />
            <li v-if="leftOut.length > 0" class="optional">
              <p><strong>Not found in your contracts:</strong> {{ leftOut.map(({ label }) => label).join(', ') }}. That is fine if you don't use them.</p>
              <button type="button" class="link-button" @click="showOptional">My contracts have one of these</button>
            </li>
          </ul>

          <section v-if="setup.sharedPlaces.length > 0" class="stack" aria-labelledby="setup-places">
            <div>
              <h2 id="setup-places">The same text for two details</h2>
              <p>Tell us which detail each place is. New contracts can then have different values there.</p>
            </div>
            <div class="list">
              <SharedPlaceCard
                v-for="place in setup.sharedPlaces"
                :id="placeId(place)"
                :key="placeId(place)"
                :place="place"
                :which="whichOne(setup.sharedPlaces, place)"
                @choose="(code) => change(withPlace(answers, place, code))"
              />
            </div>
          </section>

          <section v-if="setup.clauses.length > 0" class="stack" aria-labelledby="setup-clauses">
            <div>
              <h2 id="setup-clauses">Your contracts say this in different ways</h2>
              <p>Choose the wording for all your new contracts. The words in [brackets] are filled in each time.</p>
            </div>
            <div class="list">
              <ClauseCard
                v-for="clause in setup.clauses"
                :id="clauseId(clause)"
                :key="clauseId(clause)"
                :clause="clause"
                @choose="(contract) => change(withClause(answers, clause, contract))"
                @back="goTo(fieldId(rows.find(({ status }) => status === 'not_in_contracts')?.code ?? rows[0]?.code ?? ''))"
              />
            </div>
          </section>
        </div>

        <div v-if="setup.fixedDates.length > 0" :id="FIXED_DATES_ID" class="message message-warning" tabindex="-1">
          <p><strong>These dates will stay the same in every new contract.</strong> If one of them should change each time, check its detail in the list above, or correct the date in Word and add the contract again.</p>
          <ul class="fixed-dates">
            <li v-for="sentence in new Set(setup.fixedDates)" :key="sentence">{{ sentence }}</li>
          </ul>
        </div>

        <form class="card save" novalidate @submit.prevent="save">
          <p v-if="open.length > 0 && !showsWhatIsOpen" role="status">
            <strong>{{ open.length === 1 ? '1 thing still needs you.' : `${open.length} things still need you.` }}</strong>
          </p>
          <p v-if="open.length > 0 && showsWhatIsOpen" role="alert">
            <strong>Before you can save:</strong> {{ open[0]?.text }}
            <template v-if="open.length > 1">Then {{ open.length - 1 }} more.</template>
          </p>
          <!-- The warning itself can be below the part of the list that she sees. -->
          <p v-if="setup.fixedDates.length > 0" role="status">
            <strong>Some dates will stay the same in every new contract.</strong>
            <button type="button" class="link-button" @click="goTo(FIXED_DATES_ID)">Show these dates</button>
          </p>
          <div class="save-fields">
            <div class="field">
              <label :for="NAME_ID" class="field-label">Template name</label>
              <input :id="NAME_ID" v-model="templateName" class="input" type="text" maxlength="200" :disabled="phase === 'saving'" />
            </div>
            <button type="submit" class="button button-primary" :aria-disabled="phase === 'saving'">
              {{ phase === 'saving' ? 'Saving your template...' : 'These are right, save my template' }}
            </button>
          </div>
          <p v-if="phase === 'saving'" role="status">We are checking that no other wording changed. This takes a few seconds.</p>
        </form>
      </div>

      <div class="columns-document">
        <DocumentPreview v-if="preview" :source="preview" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.choose {
  max-width: 48rem;
}

.files {
  overflow-wrap: anywhere;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}

.list > * + * {
  border-top: 1px solid var(--color-border);
}

.optional {
  padding: var(--space-3) var(--space-4);
}

.fixed-dates {
  display: grid;
  gap: var(--space-2);
  margin: var(--space-2) 0 0;
  padding-left: var(--space-5);
  overflow-wrap: anywhere;
}

/* Always in sight, so that she never has to look for the way forward. */
.save {
  position: sticky;
  bottom: 0;
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  box-shadow: 0 -4px 12px rgb(0 0 0 / 8%);
}

.save-fields {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: end;
}

.save-fields .field {
  flex: 1 1 10rem;
}

/* Keeps what has the focus out from under the save bar. */
.list :deep(:is(button, input, textarea, summary)) {
  scroll-margin-bottom: 9rem;
}
</style>
