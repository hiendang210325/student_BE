/**
 * Hệ thống phân quyền 2 vai trò duy nhất cho dự án:
 * - ADMIN ('admin'): Giáo viên / Quản trị viên lớp học
 * - USER ('user'): Học sinh
 */
export const APP_ROLES = {
  ADMIN: 'admin',
  USER: 'user',
} as const;

export type AppRole = (typeof APP_ROLES)[keyof typeof APP_ROLES];

/**
 * Trạng thái tài khoản người dùng (Account Status)
 * - ACTIVE: Đang hoạt động bình thường
 * - LOCKED: Tạm khóa (do nhập sai mật khẩu quá số lần quy định hoặc giáo viên tạm khóa)
 * - BANNED: Khóa vĩnh viễn / Cấm truy cập
 */
export const ACCOUNT_STATUS = {
  ACTIVE: 'ACTIVE',
  LOCKED: 'LOCKED',
  BANNED: 'BANNED',
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUS)[keyof typeof ACCOUNT_STATUS];

/**
 * Loại mã xác thực (Verification / Reset Token Types)
 */
export const VERIFICATION_TOKEN_TYPES = {
  PASSWORD_RESET: 'PASSWORD_RESET',
  EMAIL_VERIFICATION: 'EMAIL_VERIFICATION',
} as const;

export type VerificationTokenType =
  (typeof VERIFICATION_TOKEN_TYPES)[keyof typeof VERIFICATION_TOKEN_TYPES];

export const STUDENT_STATUS = {
  STUDYING: 'Đang học',
  RESERVED: 'Bảo lưu',
  LEAVE: 'Nghỉ học',
} as const;

export type StudentStatus = (typeof STUDENT_STATUS)[keyof typeof STUDENT_STATUS];

export const GENDER = {
  FEMALE: 'Nữ',
  MALE: 'Nam',
} as const;

export type Gender = (typeof GENDER)[keyof typeof GENDER];

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LOCKED: 423,
  TOO_MANY_REQUESTS: 429,
  UNPROCESSABLE_ENTITY: 422,
  INTERNAL_SERVER_ERROR: 500,
} as const;
