import { Router } from 'express';
import { TuitionController } from '../controllers/tuition.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { validateRequest } from '../middlewares/validate.middleware.js';
import { APP_ROLES } from '../config/constants.js';
import {
  upsertStudentTuitionSchema,
  bulkApplyTuitionSchema,
  updateTuitionStatusSchema,
} from '../validations/tuition.validation.js';

const router = Router();

router.use(authenticate);

// 1. Học sinh / Phụ huynh xem phiếu học phí của mình
router.get(
  '/my',
  authorize(APP_ROLES.USER, APP_ROLES.ADMIN),
  TuitionController.getMyTuitionSlips
);

// 2. Admin quản lý học phí theo lớp và từng học sinh
router.get(
  '/classes',
  authorize(APP_ROLES.ADMIN),
  TuitionController.getClassesOverview
);

router.get(
  '/classes/:classId',
  authorize(APP_ROLES.ADMIN),
  TuitionController.getClassDetail
);

router.put(
  '/classes/:classId/students/:studentId',
  authorize(APP_ROLES.ADMIN),
  validateRequest(upsertStudentTuitionSchema),
  TuitionController.upsertStudentTuition
);

router.post(
  '/classes/:classId/bulk-apply',
  authorize(APP_ROLES.ADMIN),
  validateRequest(bulkApplyTuitionSchema),
  TuitionController.bulkApplyTuition
);

router.patch(
  '/records/:recordId/status',
  authorize(APP_ROLES.ADMIN),
  validateRequest(updateTuitionStatusSchema),
  TuitionController.updatePaymentStatus
);

router.post(
  '/records/:recordId/send-email',
  authorize(APP_ROLES.ADMIN),
  TuitionController.sendTuitionEmail
);

export const tuitionRoutes = router;
