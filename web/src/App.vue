<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import ContractFlow from './contract/ContractFlow.vue';
import type { Overview } from './contract/contract';
import SetupScreen from './setup/SetupScreen.vue';
import { ApiFailure, request } from './shared/http';

const overview = ref<Overview | null>(null);
const failure = ref<string | null>(null);
const settingUp = ref(false);
/** The template to start with: the one just saved, or else the newest. */
const templateId = ref<string | null>(null);
/** A new number starts an empty contract. */
const contractCount = ref(0);
/** A new number starts an empty setup. */
const setupCount = ref(0);
/** The template of this setup is saved, so there is nothing to come back for. */
let isSetupDone = false;

const hasTemplate = computed(() => (overview.value?.templates.length ?? 0) > 0);
const showsSetup = computed(() => overview.value !== null && (settingUp.value || !hasTemplate.value));

async function load() {
  failure.value = null;
  try {
    overview.value = await request<Overview>('GET', '/api/templates');
  } catch (error) {
    failure.value = error instanceof ApiFailure ? error.message : 'Something went wrong. Please try again.';
  }
}

async function startContract(id: string) {
  templateId.value = id;
  // Loaded again for the new template, project or next number. Nothing old is shown meanwhile.
  overview.value = null;
  settingUp.value = false;
  contractCount.value += 1;
  await load();
}

function endSetup() {
  isSetupDone = false;
  setupCount.value += 1;
}

async function startFirstContract(id: string) {
  endSetup();
  await startContract(id);
}

async function backToContract() {
  settingUp.value = false;
  if (!isSetupDone) return;
  endSetup();
  // Only the list is new. Her contract stays as she left it.
  await load();
}

async function templateCreated() {
  isSetupDone = true;
  // She went back to her contract before it was saved.
  if (!showsSetup.value) await load();
}

onMounted(load);
</script>

<template>
  <header class="top">
    <div class="top-content">
      <strong>First contract in 10 minutes</strong>
      <button v-if="hasTemplate && !settingUp" type="button" class="link-button" @click="settingUp = true">
        Set up another template
      </button>
      <button v-else-if="hasTemplate" type="button" class="link-button" @click="backToContract">Back to your contract</button>
    </div>
  </header>

  <main class="page">
    <div v-if="failure" class="message message-error stack" role="alert">
      <p>{{ failure }}</p>
      <div><button type="button" class="button" @click="load">Try again</button></div>
    </div>
    <p v-else-if="!overview" role="status">Opening...</p>
    <!-- Both are kept while she is in the other one, so that she does not lose what she did. -->
    <KeepAlive :max="1">
      <SetupScreen v-if="showsSetup && !failure" :key="setupCount" @created="templateCreated" @saved="startFirstContract" />
    </KeepAlive>
    <KeepAlive :max="1">
      <ContractFlow
        v-if="overview && !showsSetup && !failure"
        :key="contractCount"
        :overview="overview"
        :template-id="templateId"
        @start-another="startContract"
      />
    </KeepAlive>
  </main>
</template>

<style scoped>
.top {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.top-content {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
  max-width: 84rem;
  margin: 0 auto;
  padding: var(--space-3) var(--space-5);
}
</style>
