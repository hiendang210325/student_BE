import { z } from 'zod';
import { APP_ROLES } from '../config/constants.js';

/**
 * Quy tắc kiểm tra độ mạnh của mật khẩu chuẩn Business:
 * - Tối thiểu 8 ký tự, tối đa 64 ký tự
 * - Ít nhất 1 chữ cái viết hoa (A-Z)
 * - Ít nhất 1 chữ cái viết thường (a-z)
 * - Ít nhất 1 chữ số (0-9)
 * - Ít nhất 1 ký tự đặc biệt (!@#$%^&*...)
 */
export const strongPasswordSchema = z
  .string({ required_error: 'Vui lòng nhập mật khẩu' })
  .min(8, 'Mật khẩu phải có ít nhất 8 ký tự')
  .max(64, 'Mật khẩu không được vượt quá 64 ký tự')
  .regex(/[A-Z]/, 'Mật khẩu phải chứa ít nhất 1 chữ cái in hoa (A-Z)')
  .regex(/[a-z]/, 'Mật khẩu phải chứa ít nhất 1 chữ cái thường (a-z)')
  .regex(/[0-9]/, 'Mật khẩu phải chứa ít nhất 1 chữ số (0-9)')
  .regex(
    /[^A-Za-z0-9]/,
    'Mật khẩu phải chứa ít nhất 1 ký tự đặc biệt (ví dụ: !@#$%^&*)'
  );

/**
 * Schema xác thực dữ liệu Đăng nhập (Hỗ trợ đăng nhập bằng Email, Tên đăng nhập hoặc Mã học sinh)
 */
export const loginSchema = z.object({
  body: z
    .object({
      identifier: z.string().trim().optional(),
      username: z.string().trim().optional(),
      email: z.string().trim().optional(),
      studentCode: z.string().trim().optional(),
      password: z
        .string({ required_error: 'Vui lòng nhập mật khẩu' })
        .min(1, 'Vui lòng nhập mật khẩu'),
      rememberMe: z.boolean().optional().default(false),
    })
    .refine(
      (data) =>
        Boolean(
          (data.identifier && data.identifier.length >= 2) ||
            (data.username && data.username.length >= 2) ||
            (data.email && data.email.length >= 3) ||
            (data.studentCode && data.studentCode.length >= 2)
        ),
      {
        message:
          'Vui lòng nhập Email, Tên đăng nhập hoặc Mã học sinh (tối thiểu 2 ký tự)',
        path: ['username'],
      }
    ),
});

/**
 * Schema xác thực dữ liệu Đăng ký tài khoản mới (Chỉ hỗ trợ 2 role: 'admin' và 'user')
 */
export const registerSchema = z.object({
  body: z.object({
    username: z
      .string({ required_error: 'Tên đăng nhập là bắt buộc' })
      .min(3, 'Tên đăng nhập tối thiểu 3 ký tự')
      .max(50, 'Tên đăng nhập tối đa 50 ký tự')
      .trim(),
    email: z
      .string({ required_error: 'Email là bắt buộc' })
      .email('Định dạng email không hợp lệ')
      .trim()
      .toLowerCase(),
    studentCode: z
      .string()
      .trim()
      .toUpperCase()
      .optional(),
    password: strongPasswordSchema,
    fullName: z
      .string({ required_error: 'Họ và tên là bắt buộc' })
      .min(2, 'Họ và tên tối thiểu 2 ký tự')
      .trim(),
    role: z.enum([APP_ROLES.ADMIN, APP_ROLES.USER]).optional().default(APP_ROLES.USER),
    phoneNumber: z.string().trim().optional(),
  }),
});

/**
 * Schema yêu cầu đặt lại mật khẩu (Quên mật khẩu)
 */
export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: 'Vui lòng nhập địa chỉ email' })
      .email('Định dạng email không hợp lệ')
      .trim()
      .toLowerCase(),
  }),
});

/**
 * Schema xác thực mã OTP 6 chữ số khi đặt lại mật khẩu
 */
export const verifyResetOtpSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: 'Vui lòng nhập địa chỉ email' })
      .email('Định dạng email không hợp lệ')
      .trim()
      .toLowerCase(),
    otp: z
      .string({ required_error: 'Vui lòng nhập mã OTP 6 chữ số' })
      .trim()
      .regex(/^\d{6}$/, 'Mã OTP phải bao gồm đúng 6 chữ số'),
  }),
});

/**
 * Schema đặt lại mật khẩu mới (Hỗ trợ xác thực qua Reset Token hoặc qua Email + OTP)
 */
export const resetPasswordSchema = z.object({
  body: z
    .object({
      token: z.string().trim().optional(),
      email: z.string().email('Định dạng email không hợp lệ').trim().toLowerCase().optional(),
      otp: z
        .string()
        .trim()
        .regex(/^\d{6}$/, 'Mã OTP phải bao gồm đúng 6 chữ số')
        .optional(),
      newPassword: strongPasswordSchema,
      confirmPassword: z.string().optional(),
    })
    .refine(
      (data) => Boolean(data.token || (data.email && data.otp)),
      {
        message: 'Cần cung cấp Reset Token hoặc cặp Email và mã OTP xác thực',
        path: ['token'],
      }
    )
    .refine(
      (data) => !data.confirmPassword || data.newPassword === data.confirmPassword,
      {
        message: 'Mật khẩu xác nhận không khớp với mật khẩu mới',
        path: ['confirmPassword'],
      }
    ),
});

/**
 * Schema xác thực địa chỉ Email (Hỗ trợ cả qua đường dẫn ?token=... hoặc nhập OTP)
 */
export const verifyEmailSchema = z.object({
  query: z
    .object({
      token: z.string().trim().optional(),
      email: z.string().trim().optional(),
    })
    .optional(),
  body: z
    .object({
      token: z.string().trim().optional(),
      email: z.string().email('Định dạng email không hợp lệ').trim().toLowerCase().optional(),
      otp: z
        .string()
        .trim()
        .regex(/^\d{6}$/, 'Mã OTP phải gồm 6 chữ số')
        .optional(),
    })
    .optional(),
});

/**
 * Schema gửi lại Email xác nhận tài khoản
 */
export const resendVerificationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: 'Vui lòng nhập địa chỉ email' })
      .email('Định dạng email không hợp lệ')
      .trim()
      .toLowerCase(),
  }),
});

/**
 * Schema đổi mật khẩu khi người dùng đang đăng nhập
 */
export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z
        .string({ required_error: 'Vui lòng nhập mật khẩu hiện tại' })
        .min(1, 'Vui lòng nhập mật khẩu hiện tại'),
      newPassword: strongPasswordSchema,
      confirmPassword: z.string().optional(),
    })
    .refine(
      (data) => !data.confirmPassword || data.newPassword === data.confirmPassword,
      {
        message: 'Mật khẩu xác nhận không khớp với mật khẩu mới',
        path: ['confirmPassword'],
      }
    )
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại',
      path: ['newPassword'],
    }),
});
