import type { ApiError } from '../shared/http';

// The data of the setup routes, as described in .claude/context/api.md.

export interface FieldAnswer {
  code: string;
  /** Null means "Not in my contracts". */
  sourceText: string | null;
  /** She saw the suggested longer text and keeps hers. */
  keepAsIs?: boolean;
}

export interface Place {
  part: string;
  index: number;
  start: number;
  end: number;
  text: string;
  sentence: string;
}

export interface ReviewedField {
  code: string;
  label: string;
  optional: boolean;
  sourceText: string | null;
  status: 'found' | 'not_found' | 'not_in_contracts' | 'not_double_checked';
  places: Place[];
  /** A longer text, or the same text with other capital letters. It can also come with `not_found`. */
  suggestion: string | null;
}

export interface SharedPlace extends Place {
  options: { code: string; label: string }[];
  choice: string | null;
}

export interface Clause {
  part: string;
  index: number;
  texts: { contract: number; text: string; original: string; files: string[] }[];
  choice: number | null;
  looksLikeValue: boolean;
}

export interface Review {
  fields: ReviewedField[];
  sharedPlaces: SharedPlace[];
  clauses: Clause[];
  /** Sentences with a date that stays the same in every new contract. */
  fixedDates: string[];
  problem: ApiError | null;
}

export interface Setup extends Review {
  id: string;
  suggestedBy: 'gemini' | 'openrouter' | null;
}

export interface PlaceChoice {
  part: string;
  index: number;
  start: number;
  code: string;
}

export interface ClauseChoice {
  part: string;
  index: number;
  contract: number;
}

/** Everything she has answered so far. It is always sent as a whole. */
export interface Answers {
  fields: FieldAnswer[];
  placeChoices: PlaceChoice[];
  clauseChoices: ClauseChoice[];
}

export interface SavedTemplate {
  id: string;
  name: string;
  wording: { paragraphs: number };
}
