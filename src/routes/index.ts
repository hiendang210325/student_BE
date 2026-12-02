import { Router } from 'express';
import { authRoutes } from './auth.routes.js';
import { studentRoutes } from './student.routes.js';
import { classRoutes } from './class.routes.js';
import { accountRoutes } from './account.routes.js';
import { scheduleRoutes } from './schedule.routes.js';
import { homeworkRoutes } from './homework.routes.js';
import { leaveRequestRoutes } from './leaveRequest.routes.js';
import { tuitionRoutes } from './tuition.routes.js';
import { notificationRoutes } from './notification.routes.js';
import { dashboardRoutes } from './dashboard.routes.js';
import { uploadRoutes } from './upload.routes.js';
import { cronRoutes } from './cron.routes.js';
import { ApiResponseBuilder } from '../utils/apiResponse.js';

const router = Router();

// Điểm cuối kiểm tra tình trạng hoạt động của máy chủ (Health Check)
router.get('/health', (_req, res) => {
  ApiResponseBuilder.success(
    res,
    {
      status: 'healthy',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      service: 'Lớp Văn chị Vân API Server',
    },
    'Hệ thống đang hoạt động ổn định'
  );
});

// Gắn kết các tuyến đường nhánh mô-đun (Xác thực, Tài khoản, Học sinh, Lớp học, Lịch học, Bài tập)
router.use('/auth', authRoutes);
router.use('/accounts', accountRoutes);
router.use('/students', studentRoutes);
router.use('/classes', classRoutes);
router.use('/schedules', scheduleRoutes);
router.use('/homeworks', homeworkRoutes);
router.use('/leave-requests', leaveRequestRoutes);
router.use('/tuition', tuitionRoutes);
router.use('/notifications', notificationRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/uploads', uploadRoutes);
router.use('/cron', cronRoutes);

export const apiRouter = router;

