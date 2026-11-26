import { z } from 'zod';

const weekdayEnum = z.enum(['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']);
const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createScheduleSchema = z.object({
  body: z.object({
    classId: z
      .string({ required_error: 'Vui lòng chọn lớp học' })
      .min(1, 'Vui lòng chọn lớp học'),
    weekdays: z
      .array(weekdayEnum)
      .min(1, 'Vui lòng chọn ít nhất một thứ trong tuần'),
    startTime: z
      .string({ required_error: 'Vui lòng nhập giờ bắt đầu' })
      .regex(timeRegex, 'Giờ bắt đầu không hợp lệ (định dạng HH:mm, ví dụ 18:00)'),
    endTime: z
      .string({ required_error: 'Vui lòng nhập giờ kết thúc' })
      .regex(timeRegex, 'Giờ kết thúc không hợp lệ (định dạng HH:mm, ví dụ 19:30)'),
    startDate: z
      .string({ required_error: 'Vui lòng chọn ngày bắt đầu áp dụng' })
      .regex(dateRegex, 'Ngày bắt đầu phải theo định dạng YYYY-MM-DD'),
    bgColor: z.string().trim().optional(),
    textColor: z.string().trim().optional(),
    note: z.string().trim().optional(),
  }),
});

export const updateScheduleSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lịch dạy là bắt buộc' }),
  }),
  body: z.object({
    classId: z.string().min(1).optional(),
    weekdays: z.array(weekdayEnum).min(1, 'Vui lòng chọn ít nhất một thứ trong tuần').optional(),
    startTime: z
      .string()
      .regex(timeRegex, 'Giờ bắt đầu không hợp lệ (định dạng HH:mm)')
      .optional(),
    endTime: z
      .string()
      .regex(timeRegex, 'Giờ kết thúc không hợp lệ (định dạng HH:mm)')
      .optional(),
    startDate: z
      .string()
      .regex(dateRegex, 'Ngày bắt đầu phải theo định dạng YYYY-MM-DD')
      .optional(),
    bgColor: z.string().trim().optional(),
    textColor: z.string().trim().optional(),
    note: z.string().trim().optional(),
  }),
});

export const toggleCancelDateSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lịch dạy là bắt buộc' }),
  }),
  body: z.object({
    date: z
      .string({ required_error: 'Ngày buổi học là bắt buộc' })
      .regex(dateRegex, 'Ngày phải theo định dạng YYYY-MM-DD'),
    cancelled: z.boolean({ required_error: 'Trạng thái báo nghỉ là bắt buộc' }),
  }),
});
