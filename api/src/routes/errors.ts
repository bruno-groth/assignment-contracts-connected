import { finished } from 'node:stream/promises';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ContractError, type ContractErrorCode } from '../contract/errors.ts';

export interface ApiError {
  code: string;
  /** Plain text, ready to show to the user. */
  message: string;
  file?: string;
  fields?: string[];
  sentence?: string;
  fieldMessages?: Record<string, string>;
}

const STATUS: Record<ContractErrorCode, number> = {
  NOT_A_WORD_FILE: 400,
  NOT_FOUND: 404,
  NOT_READY: 409,
  TEMPLATE_CHANGED: 409,
  HAS_TRACKED_CHANGES: 422,
  HAS_CONTENT_CONTROLS: 422,
  DIFFERENT_LAYOUT: 422,
  AMOUNT_MISMATCH: 422,
  RETAINAGE_MISMATCH: 422,
  VALUE_UNCLEAR: 422,
  FIELDS_MISSING: 422,
  NAME_NOT_CONFIRMED: 422,
  PLACE_NOT_CHOSEN: 422,
  CLAUSE_NOT_CHOSEN: 422,
  INVALID_VALUE: 422,
  FILL_FAILED: 500,
  WORDING_CHANGED: 500,
};

/** Leaves out the differences and the cause, which are for developers. */
export function toApiError({ code, message, details: { file, fields, sentence, fieldMessages } }: ContractError): ApiError {
  return { code, message, file, fields, sentence, fieldMessages };
}

export async function sendError(error: FastifyError | ContractError, request: FastifyRequest, reply: FastifyReply) {
  const { status, body } = describe(error);
  if (status >= 500) request.log.error(withoutContent(error), 'Request failed');
  if (status === 413) {
    // A browser only reads the answer once its upload is done. Answering earlier looks like a lost connection.
    request.raw.resume();
    await finished(request.raw).catch(() => {});
  }
  return reply.code(status).send({ error: body });
}

export function sendNotFound(_request: FastifyRequest, reply: FastifyReply) {
  return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'This page could not be found.' } satisfies ApiError });
}

function describe(error: FastifyError | ContractError): { status: number; body: ApiError } {
  if (error instanceof ContractError) return { status: STATUS[error.code], body: toApiError(error) };
  if (error.statusCode === 413) {
    return { status: 413, body: { code: 'TOO_LARGE', message: 'These files are too large. Add contracts of up to 15 MB in total.' } };
  }
  if (error.statusCode && error.statusCode < 500) {
    return { status: 400, body: { code: 'INVALID_REQUEST', message: 'Something in this request is missing or not valid. Please reload the page and try again.' } };
  }
  return { status: 500, body: { code: 'UNEXPECTED', message: 'Something went wrong. Please try again.' } };
}

/** An error message can quote the contract, so only the type of error and the lines of code are logged. */
function withoutContent(error: Error) {
  const linesOf = ({ stack = '' }: Error) => stack.split('\n').filter((line) => /^ {4}at .*:\d+:\d+\)?$/.test(line));
  const cause = error.cause instanceof Error ? { cause: error.cause.name, causeAt: linesOf(error.cause) } : {};
  return { type: error.name, code: 'code' in error ? error.code : undefined, at: linesOf(error), ...cause };
}
