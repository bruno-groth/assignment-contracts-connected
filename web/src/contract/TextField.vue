<script setup lang="ts">
import { hintFor, type TemplateField } from './contract';

defineProps<{ field: TemplateField; message?: string }>();
const value = defineModel<string>();
</script>

<template>
  <div class="field">
    <label class="field-label" :for="`field-${field.code}`">{{ field.label }}</label>
    <component
      :is="field.type === 'long_text' ? 'textarea' : 'input'"
      :id="`field-${field.code}`"
      class="input"
      :type="field.type === 'long_text' ? undefined : 'text'"
      :rows="field.type === 'long_text' ? 3 : undefined"
      autocomplete="off"
      :value="value ?? ''"
      :aria-invalid="message ? 'true' : undefined"
      :aria-describedby="`hint-${field.code} message-${field.code}`"
      @input="value = ($event.target as HTMLInputElement | HTMLTextAreaElement).value"
    />
    <!-- Below the box, so that boxes side by side stay in line. -->
    <p v-if="hintFor(field)" :id="`hint-${field.code}`" class="field-hint">{{ hintFor(field) }}</p>
    <p v-if="message" :id="`message-${field.code}`" class="field-message">{{ message }}</p>
  </div>
</template>
