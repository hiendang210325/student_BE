import { Router } from 'express';
import { ClassController } from '../controllers/class.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  createClassSchema,
  updateClassSchema,
  addStudentsToClassSchema,
  saveAttendanceSchema,
} from '../validations/class.validation.js';

const router = Router();

// Bảo vệ các API lớp học bằng Authentication Middleware
router.use(authenticate);

// Cả Giáo viên ('admin') và Học sinh ('user') đều có thể xem danh sách & chi tiết lớp học
router.get('/', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ClassController.getClasses);
router.get('/:id', authorize(APP_ROLES.ADMIN, APP_ROLES.USER), ClassController.getClassById);

// Chỉ Giáo viên ('admin') mới được tạo mới, cập nhật, xóa lớp học và quản lý học sinh / điểm danh
router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  validateRequest(createClassSchema),
  ClassController.createClass
);
router.put(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateClassSchema),
  ClassController.updateClass
);
router.delete('/:id', authorize(APP_ROLES.ADMIN), ClassController.deleteClass);

// Quản lý học sinh trong lớp
router.post(
  '/:id/students',
  authorize(APP_ROLES.ADMIN),
  validateRequest(addStudentsToClassSchema),
  ClassController.addStudentsToClass
);
router.delete(
  '/:id/students/:studentId',
  authorize(APP_ROLES.ADMIN),
  ClassController.removeStudentFromClass
);

// Điểm danh theo ngày của lớp học
router.get('/:id/attendance', authorize(APP_ROLES.ADMIN), ClassController.getAttendance);
router.put(
  '/:id/attendance',
  authorize(APP_ROLES.ADMIN),
  validateRequest(saveAttendanceSchema),
  ClassController.saveAttendance
);

export const classRoutes = router;
