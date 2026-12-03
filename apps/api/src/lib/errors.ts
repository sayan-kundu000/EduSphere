export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (message: string, details?: unknown) => new AppError(400, 'VALIDATION_ERROR', message, details),
  unauthorized: (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', message),
  notFound: (message = 'Resource not found') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details),
  prerequisiteLocked: (message: string, details?: unknown) => new AppError(403, 'PREREQUISITE_LOCKED', message, details),
  attemptLimitExceeded: (message: string) => new AppError(409, 'ATTEMPT_LIMIT_EXCEEDED', message),
  certificateIneligible: (message: string, reasons: string[]) =>
    new AppError(403, 'CERTIFICATE_INELIGIBLE', message, { reasons }),
  serviceUnavailable: (message: string) => new AppError(503, 'DEPENDENCY_UNAVAILABLE', message),
};
