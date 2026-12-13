<script setup lang="ts">
import { computed } from 'vue';
import {
  NUMBER, RETAINAGE, isProjectField, pickProject, pickedProject, projectFieldsToType, retainageOptions, typedSections,
  type ContractForm, type Overview, type Template,
} from './contract';
import TextField from './TextField.vue';

const props = defineProps<{
  template: Template;
  /** Changed in place, because the flow keeps it for later. */
  form: ContractForm;
  overview: Overview;
  fieldMessages: Record<string, string>;
  failure: string | null;
  preparing: boolean;
}>();
const emit = defineEmits<{ continue: []; fieldChanged: [code: string] }>();
const templateId = defineModel<string | null>('templateId', { required: true });

const fields = computed(() => props.template.fields);
const projectFields = computed(() => fields.value.filter(({ code }) => isProjectField(code)));
const projectToType = computed(() => projectFieldsToType(fields.value, props.form, props.overview.projects));
const retainage = computed(() => fields.value.find(({ code }) => code === RETAINAGE));
const number = computed(() => fields.value.find(({ code }) => code === NUMBER));
const rates = computed(() => retainageOptions(props.overview.retainageSeen));
const suggestedNumber = computed(() => pickedProject(props.form, props.overview.projects)?.suggestedNumber ?? null);
const messageCount = computed(() => Object.keys(props.fieldMessages).length);

function type(code: string, value: string | undefined) {
  props.form.typed[code] = value ?? '';
  emit('fieldChanged', code);
}

function chooseProject(choice: number | 'other') {
  pickProject(props.form, choice, props.overview.projects);
  for (const { code } of [...projectFields.value, { code: NUMBER }]) emit('fieldChanged', code);
}

function chooseRetainage(choice: string) {
  props.form.retainage = choice;
  emit('fieldChanged', RETAINAGE);
}
</script>

<template>
  <form class="form stack" novalidate @submit.prevent="emit('continue')">
    <!-- What she sees on the next screen is what was sent, so nothing can change meanwhile. -->
    <div class="stack" :inert="preparing">
      <div>
        <h1 tabindex="-1">New contract</h1>
        <p class="muted">Fill in the blanks. You check everything on the next screen, and you can come back to change it.</p>
      </div>

      <div v-if="overview.templates.length > 1" class="card field">
        <label class="field-label" for="template">Template</label>
        <select id="template" v-model="templateId" class="input">
          <option v-for="item in overview.templates" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </div>

      <fieldset v-if="projectFields.length > 0" id="field-project" class="card stack">
        <legend><h2>Project</h2></legend>
        <template v-if="overview.projects.length > 0">
          <label v-for="(project, position) in overview.projects" :key="position" class="choice">
            <input type="radio" name="project" :checked="form.project === position" @change="chooseProject(position)" />
            <span>
              <strong>{{ project.name ?? project.number ?? 'Project without a name' }}</strong>
              <span class="choice-details">{{ [project.number, project.address, project.owner].filter(Boolean).join(' · ') }}</span>
            </span>
          </label>
          <label class="choice">
            <input type="radio" name="project" :checked="form.project === 'other'" @change="chooseProject('other')" />
            <span><strong>Another project</strong></span>
          </label>
        </template>
        <div v-if="projectToType.length > 0" class="pairs">
          <TextField
            v-for="field in projectToType"
            :key="field.code"
            :field="field"
            :model-value="form.typed[field.code]"
            :message="fieldMessages[field.code]"
            @update:model-value="type(field.code, $event)"
          />
        </div>
        <!-- A detail that came with the picked project has no box to show its message. -->
        <template v-for="field in projectFields" :key="field.code">
          <p v-if="fieldMessages[field.code] && !projectToType.includes(field)" :id="`message-${field.code}`" class="field-message">
            {{ field.label }}: {{ fieldMessages[field.code] }}
          </p>
        </template>
      </fieldset>

      <section v-for="section in typedSections(fields)" :key="section.title" class="card stack">
        <h2>{{ section.title }}</h2>
        <div class="pairs">
          <TextField
            v-for="field in section.fields"
            :key="field.code"
            :class="{ wide: field.type === 'long_text' }"
            :field="field"
            :model-value="form.typed[field.code]"
            :message="fieldMessages[field.code]"
            @update:model-value="type(field.code, $event)"
          />
        </div>
      </section>

      <fieldset v-if="retainage" :id="`field-${RETAINAGE}`" class="card stack" :aria-describedby="`hint-retainage message-${RETAINAGE}`">
        <legend><h2>{{ retainage.label }}</h2></legend>
        <p id="hint-retainage" class="field-hint">The part you hold back from each payment. Pick the rate you agreed for this contract.</p>
        <label v-for="rate in rates" :key="rate.value" class="choice">
          <input type="radio" name="retainage" :checked="form.retainage === rate.value" @change="chooseRetainage(rate.value)" />
          <span><strong>{{ rate.value }}</strong>, {{ rate.usedIn }}</span>
        </label>
        <label class="choice">
          <input type="radio" name="retainage" :checked="form.retainage === 'other'" @change="chooseRetainage('other')" />
          <span><strong>Other</strong></span>
        </label>
        <div v-if="form.retainage === 'other'" class="field">
          <label class="field-label" for="retainage-other">Retainage rate</label>
          <p id="hint-retainage-other" class="field-hint">A whole number, such as 8%</p>
          <input
            id="retainage-other"
            class="input"
            type="text"
            autocomplete="off"
            :value="form.typed[RETAINAGE] ?? ''"
            :aria-invalid="fieldMessages[RETAINAGE] ? 'true' : undefined"
            :aria-describedby="`hint-retainage-other message-${RETAINAGE}`"
            @input="type(RETAINAGE, ($event.target as HTMLInputElement).value)"
          />
        </div>
        <p v-if="fieldMessages[RETAINAGE]" :id="`message-${RETAINAGE}`" class="field-message">{{ fieldMessages[RETAINAGE] }}</p>
      </fieldset>

      <section v-if="number" class="card stack">
        <h2>{{ number.label }}</h2>
        <div v-if="suggestedNumber" class="stack">
          <div>
            <button type="button" class="button" @click="type(NUMBER, suggestedNumber)">Use {{ suggestedNumber }}</button>
          </div>
          <p class="field-hint">
            This is the next number after the contracts we have seen for this project. If you have sent others, check it first.
          </p>
        </div>
        <TextField
          :field="number"
          :model-value="form.typed[NUMBER]"
          :message="fieldMessages[NUMBER]"
          @update:model-value="type(NUMBER, $event)"
        />
      </section>
    </div>

    <div v-if="failure" class="message message-error" role="alert">{{ failure }}</div>
    <div v-else-if="messageCount > 0" class="message message-error" role="alert">
      Please check {{ messageCount === 1 ? 'the detail' : `the ${messageCount} details` }} with a message above.
    </div>

    <div class="actions">
      <button type="submit" class="button button-primary" :disabled="preparing">
        {{ preparing ? 'Preparing your contract...' : 'Check the contract' }}
      </button>
      <span class="muted" role="status">
        {{ preparing ? 'This takes a few seconds.' : 'You can leave blanks and fill them in later.' }}
      </span>
    </div>
  </form>
</template>

<style scoped>
.form {
  max-width: 52rem;
  margin: 0 auto;
}

fieldset {
  min-width: 0;
  margin: 0;
}

/* Keeps the title inside the card instead of on its border. */
legend {
  float: left;
  width: 100%;
  padding: 0;
}

.pairs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
  gap: var(--space-4);
  align-items: start;
}

.wide {
  grid-column: 1 / -1;
}

.choice-details {
  display: block;
  color: var(--color-muted);
  font-size: 0.875rem;
}
</style>
