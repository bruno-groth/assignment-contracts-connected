export type ContractErrorCode =
  | 'NOT_A_WORD_FILE'
  | 'HAS_TRACKED_CHANGES'
  | 'HAS_CONTENT_CONTROLS'
  | 'DIFFERENT_LAYOUT'
  | 'AMOUNT_MISMATCH'
  | 'RETAINAGE_MISMATCH'
  /** A value cannot be read safely, so the setup stops instead of guessing. */
  | 'VALUE_UNCLEAR'
  | 'FIELDS_MISSING'
  | 'NAME_NOT_CONFIRMED'
  | 'PLACE_NOT_CHOSEN'
  | 'CLAUSE_NOT_CHOSEN'
  | 'FILL_FAILED'
  | 'WORDING_CHANGED'
  | 'TEMPLATE_CHANGED'
  | 'INVALID_VALUE'
  | 'NOT_READY'
  | 'NOT_FOUND';

/** One paragraph, place or title that is not what it should be. */
export interface Difference {
  /** "title" for the document title property. */
  part: string;
  index: number;
  /** Null when there should be nothing here. */
  expected: string | null;
  /** Null when it is missing. */
  found: string | null;
}

export interface ErrorDetails {
  /** Name of the uploaded file that caused it. */
  file?: string;
  /** Codes of the fields it is about. */
  fields?: string[];
  /** The text in the contract that caused it. */
  sentence?: string;
  /** One message for each field with a value that was not accepted. */
  fieldMessages?: Record<string, string>;
  differences?: Difference[];
  cause?: unknown;
}

/** A problem to show to the user. The message is plain text for the screen. */
export class ContractError extends Error {
  readonly code: ContractErrorCode;
  readonly details: ErrorDetails;

  constructor(code: ContractErrorCode, message: string, { cause, ...details }: ErrorDetails = {}) {
    super(message, { cause });
    this.name = 'ContractError';
    this.code = code;
    this.details = details;
  }
}
