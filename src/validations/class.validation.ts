import { z } from 'zod';

const colorThemeSchema = z
  .object({
    bg: z.string().trim().min(1),
    border: z.string().trim().min(1),
    text: z.string().trim().min(1),
    name: z.string().optional(),
  })
  .optional();

export const createClassSchema = z.object({
  body: z.object({
    name: z
      .string({ required_error: 'Tên lớp học là bắt buộc' })
      .min(1, 'Tên lớp học không được để trống')
      .trim(),
    grade: z.coerce
      .number({ required_error: 'Khối lớp là bắt buộc' })
      .int()
      .min(1, 'Khối lớp từ 1 đến 12')
      .max(12, 'Khối lớp từ 1 đến 12'),
    academicYear: z.string().trim().optional(),
    homeroomTeacher: z.string().trim().optional(),
    roomNumber: z.string().trim().optional(),
    schedule: z.string().trim().optional(),
    maxCapacity: z.coerce.number().int().min(1).max(200).optional(),
    description: z.string().trim().optional(),
    colorTheme: colorThemeSchema,
  }),
});

export const updateClassSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lớp học là bắt buộc' }),
  }),
  body: z.object({
    name: z.string().min(1, 'Tên lớp học không được để trống').trim().optional(),
    grade: z.coerce.number().int().min(1).max(12).optional(),
    academicYear: z.string().trim().optional(),
    homeroomTeacher: z.string().trim().optional(),
    roomNumber: z.string().trim().optional(),
    schedule: z.string().trim().optional(),
    maxCapacity: z.coerce.number().int().min(1).max(200).optional(),
    description: z.string().trim().optional(),
    colorTheme: colorThemeSchema,
  }),
});

export const addStudentsToClassSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lớp học là bắt buộc' }),
  }),
  body: z.object({
    studentIds: z
      .array(z.string().min(1))
      .min(1, 'Vui lòng chọn ít nhất một học sinh để thêm vào lớp'),
  }),
});

export const saveAttendanceSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lớp học là bắt buộc' }),
  }),
  body: z.object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày điểm danh phải có định dạng YYYY-MM-DD'),
    presentStudentIds: z.array(z.string()),
  }),
});

export const toggleStudentAttendanceSchema = z.object({
  params: z.object({
    id: z.string({ required_error: 'ID lớp học là bắt buộc' }),
  }),
  body: z.object({
    studentId: z.string({ required_error: 'ID học sinh là bắt buộc' }).min(1),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày điểm danh phải có định dạng YYYY-MM-DD'),
    present: z.boolean({ required_error: 'Trạng thái điểm danh là bắt buộc' }),
  }),
});
