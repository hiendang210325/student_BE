import { z } from 'zod';

export const createLeaveRequestSchema = z.object({
  body: z.object({
    className: z
      .string({ required_error: 'Vui lòng chọn lớp học' })
      .trim()
      .min(1, 'Vui lòng chọn lớp học'),
    leaveDate: z
      .string({ required_error: 'Vui lòng chọn ngày xin nghỉ' })
      .trim()
      .min(1, 'Vui lòng chọn ngày xin nghỉ'),
    reason: z
      .string({ required_error: 'Vui lòng nhập lý do xin nghỉ' })
      .trim()
      .min(1, 'Vui lòng nhập lý do xin nghỉ')
      .max(300, 'Lý do xin nghỉ tối đa 300 ký tự'),
  }),
});

export const reviewLeaveRequestSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID đơn xin nghỉ là bắt buộc' }).min(1),
  }),
  body: z.object({
    status: z.enum(['APPROVED', 'REJECTED'], {
      required_error: 'Trạng thái duyệt đơn không hợp lệ',
    }),
    teacherNote: z
      .string()
      .trim()
      .max(300, 'Lời nhắn của giáo viên tối đa 300 ký tự')
      .optional()
      .default(''),
  }),
});
