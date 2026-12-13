<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef } from 'vue';
import { ApiFailure, request } from '../shared/http';
import CheckScreen from './CheckScreen.vue';
import ContractFormScreen from './ContractFormScreen.vue';
import { emptyForm, valuesToSend, type ContractResult, type Overview } from './contract';

const props = defineProps<{ overview: Overview; templateId: string | null }>();
const emit = defineEmits<{ startAnother: [templateId: string] }>();

// The list can be loaded again while she works here. New projects are added at the end, so her choice stays the same one.
const templates = computed(() => props.overview.templates);
// Held here, so that nothing is lost when she goes back from the check.
const form = reactive(emptyForm(props.overview.projects));
const templateId = ref(templates.value.some(({ id }) => id === props.templateId) ? props.templateId : (templates.value[0]?.id ?? null));

const result = ref<ContractResult | null>(null);
const preparing = ref(false);
const failure = ref<string | null>(null);
const fieldMessages = ref<Record<string, string>>({});
const flow = useTemplateRef('flow');

const currentTemplate = () => templates.value.find(({ id }) => id === templateId.value) ?? null;

async function prepare() {
  const template = currentTemplate();
  if (!template || preparing.value) return;
  preparing.value = true;
  failure.value = null;
  fieldMessages.value = {};
  try {
    result.value = await request<ContractResult>('POST', '/api/contracts', {
      templateId: template.id,
      values: valuesToSend(template.fields, form, props.overview.projects),
    });
  } catch (error) {
    const details = error instanceof ApiFailure ? error.error : null;
    fieldMessages.value = details?.fieldMessages ?? {};
    if (Object.keys(fieldMessages.value).length === 0) failure.value = details?.message ?? 'Something went wrong. Please try again.';
  }
  // Before moving the focus, because nothing in the form can have it while preparing.
  preparing.value = false;
  if (result.value) await focus('h1');
  else if (failure.value) await focusSubmit();
  else await focusFirstMessage();
}

const START_AND_END = ['project_estimated_start_date', 'project_estimated_end_date'];

/** The old message no longer applies. These two dates are checked together, so changing one can correct both. */
function clearMessage(code: string) {
  for (const changed of START_AND_END.includes(code) ? START_AND_END : [code]) delete fieldMessages.value[changed];
}

async function goBack(code?: string) {
  result.value = null;
  if (code) await focusField(code);
  else await focus('h1');
}

/** The message is right above it, and she can try again from there. */
async function focusSubmit() {
  await nextTick();
  flow.value?.querySelector<HTMLElement>('[type=submit]')?.focus();
}

/** The first one on the screen, which is not the first one in the template. */
async function focusFirstMessage() {
  await nextTick();
  const code = flow.value?.querySelector('.field-message')?.id.replace('message-', '');
  if (code) await focusField(code);
}

/** A project detail has no box of its own until a project is picked, so the project list gets the focus. */
async function focusField(code: string) {
  await nextTick();
  const field = document.getElementById(`field-${code}`) ?? document.getElementById('field-project');
  const control = field?.matches('input, textarea') ? field : field?.querySelector<HTMLElement>('input:checked, input');
  control?.focus();
  field?.scrollIntoView({ block: 'center' });
}

async function focus(selector: string) {
  await nextTick();
  // She can be setting up a template meanwhile, which must not move.
  if (!flow.value?.isConnected) return;
  window.scrollTo(0, 0);
  flow.value.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
}
</script>

<template>
  <div ref="flow">
    <CheckScreen
      v-if="result && currentTemplate()"
      :template="currentTemplate()!"
      :result="result"
      :form="form"
      :overview="overview"
      @back="goBack"
      @start-another="emit('startAnother', templateId!)"
    />
    <ContractFormScreen
      v-else-if="currentTemplate()"
      v-model:template-id="templateId"
      :template="currentTemplate()!"
      :form="form"
      :overview="overview"
      :field-messages="fieldMessages"
      :failure="failure"
      :preparing="preparing"
      @field-changed="clearMessage"
      @continue="prepare"
    />
  </div>
</template>
