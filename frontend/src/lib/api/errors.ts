// Consistent error shape for anything the API layer can fail with, so
// components branch on `error.kind` / `error.status` instead of each one
// re-deriving what a thrown value might mean.

export type ApiErrorKind = "network" | "http" | "parse";

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly detail: unknown;

  constructor(
    message: string,
    options: { kind: ApiErrorKind; status?: number | null; detail?: unknown; cause?: unknown }
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ApiError";
    this.kind = options.kind;
    this.status = options.status ?? null;
    this.detail = options.detail ?? null;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNotFoundError(error: unknown): boolean {
  return isApiError(error) && error.status === 404;
}
