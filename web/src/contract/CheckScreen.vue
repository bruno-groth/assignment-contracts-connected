<script setup lang="ts">
import { computed } from 'vue';
import DocumentPreview from '../shared/DocumentPreview.vue';
import {
  RETAINAGE, checkedValues, compareRetainage, retainageOptions, wordingMessage,
  type ContractForm, type ContractResult, type Overview, type Template,
} from './contract';

const props = defineProps<{ template: Template; result: ContractResult; form: ContractForm; overview: Overview }>();
const emit = defineEmits<{ back: [code?: string]; startAnother: [] }>();

const documentUrl = computed(() => `/api/contracts/${encodeURIComponent(props.result.id)}/document`);
const rows = computed(() => checkedValues(props.template, props.result, props.form, props.overview.projects));
const rates = computed(() => retainageOptions(props.overview.retainageSeen));
const hasRetainage = computed(() => props.template.fields.some(({ code }) => code === RETAINAGE));

const valueOf = (code: string) => rows.value.find((row) => row.code === code)?.value ?? null;
const retainage = computed(() => valueOf(RETAINAGE));
const comparison = computed(() =>
  retainage.value === null ? null : compareRetainage(retainage.value, valueOf('project_name'), props.overview.retainageSeen));

const TITLES = { same: 'Same as before', different: 'Warning: different rate', unsure: 'Please check' };
const STYLES = { same: 'message-success', different: 'message-warning', unsure: '' };
</script>

<template>
  <div class="columns">
    <div class="stack">
      <div>
        <h1 tabindex="-1">Check and download</h1>
        <p class="muted">This is what the contract says. Nothing has been sent to anyone.</p>
      </div>

      <section class="card stack" aria-labelledby="retainage-title">
        <h2 id="retainage-title">Retainage</h2>
        <p v-if="!hasRetainage" class="message message-warning">
          <strong>Please check.</strong> Your template has no blank for retainage, so we cannot check it. Look for it in the document.
        </p>
        <template v-else-if="comparison">
          <p class="rate">{{ retainage }}</p>
          <p class="message" :class="STYLES[comparison.result]">
            <strong>{{ TITLES[comparison.result] }}.</strong> {{ comparison.message }}
          </p>
          <div v-if="rates.length > 0" class="field-hint">
            <p>Your earlier contracts:</p>
            <ul>
              <li v-for="rate in rates" :key="rate.value">{{ rate.value }}, {{ rate.usedIn }}</li>
            </ul>
          </div>
          <div><button type="button" class="link-button" @click="emit('back', RETAINAGE)">Change the retainage</button></div>
        </template>
        <div v-else class="message message-warning">
          <strong>Not filled in yet.</strong> <button type="button" class="link-button" @click="emit('back', RETAINAGE)">Pick the retainage</button>
        </div>
      </section>

      <section class="card stack" aria-labelledby="download-title">
        <h2 id="download-title">{{ result.ready ? 'Ready to download' : 'Not ready to download yet' }}</h2>
        <div v-if="!result.ready" id="missing" class="message message-warning">
          <p><strong>Still missing.</strong> Choose one to fill it in:</p>
          <ul>
            <li v-for="item in result.missing" :key="item.code">
              <button type="button" class="link-button" @click="emit('back', item.code)">{{ item.label }}</button>
            </li>
          </ul>
        </div>
        <p v-else class="muted">Every blank is filled in. Read the document once before you send it.</p>
        <div class="actions">
          <a v-if="result.ready" class="button button-primary" :href="`${documentUrl}?download=1`" download>Download the Word file</a>
          <button v-else type="button" class="button button-primary" disabled aria-describedby="missing">Download the Word file</button>
          <button type="button" class="button" @click="emit('back')">Back to the form</button>
          <button v-if="result.ready" type="button" class="button" @click="emit('startAnother')">Start another contract</button>
        </div>
      </section>

      <section class="card stack" aria-labelledby="wording-title">
        <h2 id="wording-title">Wording</h2>
        <p class="message message-success"><strong>Wording unchanged.</strong> {{ wordingMessage(result) }}</p>
      </section>

      <section class="card stack" aria-labelledby="details-title">
        <h2 id="details-title">Every detail, as written in the contract</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Detail</th>
              <th scope="col">In the contract</th>
              <th scope="col">Where it comes from</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.code">
              <th scope="row">{{ row.label }}</th>
              <td>
                <template v-if="row.value !== null">{{ row.value }}</template>
                <button v-else type="button" class="link-button" @click="emit('back', row.code)">
                  Fill in<span class="visually-hidden"> {{ row.label }}</span>
                </button>
              </td>
              <td class="muted">{{ row.source }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <div class="columns-document">
      <DocumentPreview :source="documentUrl" />
    </div>
  </div>
</template>

<style scoped>
.rate {
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.2;
}

ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-5);
}

table {
  width: 100%;
  font-size: 0.9375rem;
  border-collapse: collapse;
}

th,
td {
  padding: var(--space-2) var(--space-3) var(--space-2) 0;
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--color-border);
}

/* Enough for the longest word of a label, so that only values are broken. */
th[scope='row'] {
  width: 30%;
  font-weight: 600;
}

td:last-child {
  width: 26%;
}
</style>
