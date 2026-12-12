import data from './catalog.json' with { type: 'json' };

export interface Field {
  code: string;
  label: string;
  type: string;
  description: string;
}

export const catalog: Field[] = data.merge_fields;
