import { Router } from 'express';
import { HomeworkController } from '../controllers/homework.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import {
  uploadHomeworkAttachments,
  uploadSubmissionPhotos,
} from '../middlewares/upload.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import { gradeSubmissionSchema } from '../validations/homework.validation.js';

const router = Router();

// Phục vụ xem inline PDF / tải tệp từ Cloudinary giữ nguyên tên tiếng Việt (hỗ trợ cả trình duyệt chặn cookie bên thứ 3 trong iframe)
router.get('/cloud-file', HomeworkController.streamCloudFile);

router.use(authenticate);

// 1. Học sinh (hoặc Admin xem thử) lấy danh sách bài tập của mình
router.get(
  '/my',
  authorize(APP_ROLES.ADMIN, APP_ROLES.USER),
  HomeworkController.getMyHomeworks
);

// 2. Học sinh nộp bài / sửa lại ảnh bài làm khi đang chờ chấm
router.post(
  '/:id/submit',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  uploadSubmissionPhotos,
  HomeworkController.submitHomework
);

// 3. Giáo viên (Admin) quản lý danh sách bài tập & giao/sửa/xóa bài tập
router.get('/', authorize(APP_ROLES.ADMIN), HomeworkController.getAdminHomeworks);

router.post(
  '/',
  authorize(APP_ROLES.ADMIN),
  uploadHomeworkAttachments,
  HomeworkController.createHomeworks
);

router.put(
  '/:id',
  authorize(APP_ROLES.ADMIN),
  uploadHomeworkAttachments,
  HomeworkController.updateHomework
);

router.delete('/:id', authorize(APP_ROLES.ADMIN), HomeworkController.deleteHomework);

// 4. Giáo viên (Admin) xem chi tiết bài nộp của cả lớp và chấm điểm
router.get(
  '/:id/grading',
  authorize(APP_ROLES.ADMIN),
  HomeworkController.getHomeworkGradingDetail
);

router.patch(
  '/:id/submissions/:studentId/grade',
  authorize(APP_ROLES.ADMIN),
  validateRequest(gradeSubmissionSchema),
  HomeworkController.gradeSubmission
);

export const homeworkRoutes = router;
