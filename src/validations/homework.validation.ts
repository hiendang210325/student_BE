import { z } from 'zod';

export const gradeSubmissionSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID bài tập là bắt buộc' }).min(1),
    studentId: z.string({ required_error: 'ID học sinh là bắt buộc' }).min(1),
  }),
  body: z.object({
    score: z.union([
      z.number(),
      z.string().min(1, 'Vui lòng nhập điểm số từ 0 đến 10'),
    ]),
    comment: z
      .string()
      .max(500, 'Nhận xét tối đa 500 ký tự')
      .optional()
      .default(''),
  }),
});
