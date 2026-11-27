import { z } from 'zod';

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const createManualNotificationSchema = z.object({
  body: z.object({
    composeType: z.enum(['GENERAL', 'SCHEDULE', 'TUITION']).default('GENERAL'),
    targetMode: z.enum(['CLASSES', 'STUDENTS']).default('CLASSES'),
    classNames: z.array(z.string().trim()).optional().default([]),
    studentIds: z.array(z.string().trim()).optional().default([]),
    title: z
      .string({ required_error: 'Vui lòng nhập tiêu đề thông báo' })
      .trim()
      .min(2, 'Tiêu đề cần tối thiểu 2 ký tự')
      .max(200, 'Tiêu đề tối đa 200 ký tự'),
    body: z
      .string({ required_error: 'Vui lòng nhập nội dung thông báo' })
      .trim()
      .min(2, 'Nội dung cần tối thiểu 2 ký tự')
      .max(500, 'Nội dung thông báo tối đa 500 ký tự'),
    sendEmail: z.boolean().optional().default(false),
  }),
});

export const updateReminderSettingsSchema = z.object({
  body: z.object({
    scheduleReminderOn: z.boolean().optional(),
    scheduleSendTime: z
      .string()
      .regex(timeRegex, 'Giờ gửi không hợp lệ (định dạng HH:mm)')
      .optional(),
    tuitionReminderOn: z.boolean().optional(),
    tuitionSendTime: z
      .string()
      .regex(timeRegex, 'Giờ gửi không hợp lệ (định dạng HH:mm)')
      .optional(),
    tuitionMonthlyDay: z.coerce.number().int().min(1).max(28).optional(),
    tuitionRepeatDays: z.coerce.number().int().min(1).max(30).optional(),
  }),
});

export const triggerReminderSchema = z.object({
  body: z.object({
    type: z.enum(['SCHEDULE', 'TUITION']),
  }),
});

export const toggleStudentReadSchema = z.object({
  params: z.object({
    id: z.string().min(1),
  }),
  body: z.object({
    read: z.boolean(),
  }),
});
