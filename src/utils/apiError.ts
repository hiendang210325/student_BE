import { HTTP_STATUS } from '../config/constants.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly errors?: unknown;
  public readonly errorCode?: string;

  constructor(
    message: string,
    statusCode: number = HTTP_STATUS.BAD_REQUEST,
    errors?: unknown,
    isOperational = true,
    errorCode?: string
  ) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.errors = errors;
    this.errorCode = errorCode;

    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Dữ liệu yêu cầu không hợp lệ', errors?: unknown, errorCode?: string): AppError {
    return new AppError(message, HTTP_STATUS.BAD_REQUEST, errors, true, errorCode);
  }

  static unauthorized(message = 'Chưa xác thực hoặc phiên đăng nhập đã hết hạn', errorCode?: string): AppError {
    return new AppError(message, HTTP_STATUS.UNAUTHORIZED, undefined, true, errorCode);
  }

  static forbidden(message = 'Bạn không có quyền thực hiện thao tác này', errorCode?: string): AppError {
    return new AppError(message, HTTP_STATUS.FORBIDDEN, undefined, true, errorCode);
  }

  static notFound(message = 'Tài nguyên yêu cầu không tồn tại', errorCode?: string): AppError {
    return new AppError(message, HTTP_STATUS.NOT_FOUND, undefined, true, errorCode);
  }

  static conflict(message = 'Dữ liệu đã tồn tại trong hệ thống', errorCode?: string): AppError {
    return new AppError(message, HTTP_STATUS.CONFLICT, undefined, true, errorCode);
  }

  static locked(message = 'Tài khoản đang bị tạm khóa', errors?: unknown, errorCode = 'ACCOUNT_LOCKED'): AppError {
    return new AppError(message, HTTP_STATUS.LOCKED, errors, true, errorCode);
  }

  static tooManyRequests(
    message = 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
    errors?: unknown,
    errorCode = 'TOO_MANY_REQUESTS'
  ): AppError {
    return new AppError(message, HTTP_STATUS.TOO_MANY_REQUESTS, errors, true, errorCode);
  }

  static internal(message = 'Lỗi máy chủ nội bộ'): AppError {
    return new AppError(message, HTTP_STATUS.INTERNAL_SERVER_ERROR, undefined, false, 'INTERNAL_ERROR');
  }
}
