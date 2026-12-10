import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@kbc/core';

export { AppError };

export class ApiError extends AppError {
  constructor(
    status: number,
    code: string,
    message: string,
    public details?: unknown,
  ) {
    super(status, code, message);
  }
}

export function notFound(message: string): ApiError {
  return new ApiError(404, 'NOT_FOUND', message);
}

export function badRequest(code: string, message: string, details?: unknown): ApiError {
  return new ApiError(400, code, message, details);
}

export function conflict(code: string, message: string): ApiError {
  return new ApiError(409, code, message);
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (
    err &&
    typeof err === 'object' &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({
      code: 'IMPORT_FILE_TOO_LARGE',
      message: 'Excel 文件不能超过 10MB',
    });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.status).json({
      code: err.code,
      message: err.message,
      ...(err instanceof ApiError && err.details !== undefined
        ? { details: err.details }
        : {}),
    });
    return;
  }
  console.error('[server] unexpected error:', err);
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: '服务器内部错误，请查看服务端日志',
  });
}
