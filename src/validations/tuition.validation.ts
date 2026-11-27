import { z } from 'zod';

export const upsertStudentTuitionSchema = z.object({
  params: z.object({
    classId: z.string().min(1),
    studentId: z.string().min(1),
  }),
  body: z.object({
    month: z.coerce.number().int().min(1).max(12),
    year: z.coerce.number().int().min(2020).max(2100),
    amount: z.coerce.number().min(0, 'Số tiền học phí không được âm'),
    teacherComment: z.string().trim().max(500).optional().default(''),
    status: z.enum(['UNPAID', 'PAID']).optional(),
    paymentMethod: z.enum(['TRANSFER', 'CASH']).nullable().optional(),
    attendedCountSnapshot: z.coerce.number().int().min(0).nullable().optional(),
    unitPriceSnapshot: z.coerce.number().min(0).nullable().optional(),
  }),
});

export const bulkApplyTuitionSchema = z.object({
  params: z.object({
    classId: z.string().min(1),
  }),
  body: z.object({
    month: z.coerce.number().int().min(1).max(12),
    year: z.coerce.number().int().min(2020).max(2100),
    mode: z.enum(['FIXED', 'PER_SESSION']),
    fixedAmount: z.coerce.number().min(0).optional(),
    unitPrice: z.coerce.number().min(0).optional(),
    overwriteExisting: z.boolean().optional().default(false),
    defaultComment: z.string().trim().max(500).optional().default(''),
  }),
});

export const updateTuitionStatusSchema = z.object({
  params: z.object({
    recordId: z.string().min(1),
  }),
  body: z.object({
    status: z.enum(['UNPAID', 'PAID']),
    paymentMethod: z.enum(['TRANSFER', 'CASH']).optional().default('TRANSFER'),
  }),
});
