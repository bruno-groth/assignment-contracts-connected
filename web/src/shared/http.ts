export interface ApiError {
  code: string;
  /** Plain text, ready to show. */
  message: string;
  file?: string;
  fields?: string[];
  sentence?: string;
  fieldMessages?: Record<string, string>;
}

/** A request that did not succeed. The message can be shown as it is. */
export class ApiFailure extends Error {
  /** 0 when there was no answer at all. */
  readonly status: number;
  readonly error: ApiError;

  constructor(status: number, error: ApiError) {
    super(error.message);
    this.name = 'ApiFailure';
    this.status = status;
    this.error = error;
  }
}

const NO_ANSWER: ApiError = {
  code: 'NO_ANSWER',
  message: 'We could not reach the app. Check that it is still running, then try again.',
};
const UNEXPECTED: ApiError = { code: 'UNEXPECTED', message: 'Something went wrong on our side. Please try again.' };

export async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let response: Response;
  let content: unknown;
  try {
    response = await fetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    content = parseJson(await response.text());
  } catch {
    throw new ApiFailure(0, NO_ANSWER);
  }
  if (!response.ok) throw new ApiFailure(response.status, errorIn(content) ?? UNEXPECTED);
  // A page instead of data, for example while the app is restarting.
  if (content === undefined) throw new ApiFailure(response.status, UNEXPECTED);
  return content as T;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorIn(content: unknown): ApiError | null {
  if (typeof content !== 'object' || content === null || !('error' in content)) return null;
  const { error } = content;
  const isApiError = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string';
  return isApiError ? (error as ApiError) : null;
}
