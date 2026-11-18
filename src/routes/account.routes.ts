import { Router } from 'express';
import { AccountController } from '../controllers/account.controller.js';
import { authenticate, authorize } from '../middlewares/auth.middleware.js';
import { APP_ROLES } from '../config/constants.js';

const router = Router();

// Toàn bộ các API quản lý tài khoản đều yêu cầu quyền Admin/Giáo viên quản lý
router.use(authenticate);
router.use(authorize(APP_ROLES.ADMIN));

// 1. Lấy danh sách tài khoản học sinh + Thống kê tổng quan (hỗ trợ lọc ?isDeleted=true hoặc ?tab=trash)
router.get('/', AccountController.getAccounts);

// 2. Lấy danh sách tài khoản trong thùng rác
router.get('/trash', AccountController.getTrashAccounts);

// 3. Tạo tài khoản mới cho học sinh
router.post('/', AccountController.createAccount); 

// 4. Gửi lại thông tin tài khoản qua email
router.post('/:id/send-credentials', AccountController.sendCredentials);

// 5. Đặt lại mật khẩu mới cho học sinh
router.post('/:id/reset-password', AccountController.resetPassword);

// 6. Khóa hoặc Mở khóa tài khoản học sinh
router.patch('/:id/status', AccountController.toggleStatus);

// 7. XÓA MỀM (Soft delete): Chuyển tài khoản vào thùng rác
router.delete('/:id', AccountController.softDeleteAccount);

// 8. KHÔI PHỤC: Khôi phục tài khoản từ thùng rác về trạng thái hoạt động
router.patch('/:id/restore', AccountController.restoreAccount);

// 9. XÓA VĨNH VIỄN: Xóa hẳn tài khoản khỏi hệ thống cơ sở dữ liệu
router.delete('/:id/permanent', AccountController.permanentDeleteAccount);

export const accountRoutes = router;
