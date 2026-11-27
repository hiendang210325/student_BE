import nodemailer, { Transporter } from 'nodemailer';
import { ENV } from '../config/env.js';

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export class MailService {
  private static transporter: Transporter | null = null;

  private static getTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    if (ENV.SMTP_USER && ENV.SMTP_PASS) {
      this.transporter = nodemailer.createTransport({
        host: ENV.SMTP_HOST,
        port: ENV.SMTP_PORT,
        secure: ENV.SMTP_PORT === 465,
        auth: {
          user: ENV.SMTP_USER,
          pass: ENV.SMTP_PASS,
        },
      });
      return this.transporter;
    }

    return null;
  }

  /**
   * Gửi email qua máy chủ SMTP hoặc in ra Console trong môi trường phát triển khi chưa cấu hình SMTP
   */
  static async sendMail(options: SendMailOptions): Promise<boolean> {
    const transporter = this.getTransporter();

    if (!transporter) {
      console.log('\n============================================================');
      console.log('📧 [DEV MAILBOX - LỚP VĂN CHỊ VÂN]');
      console.log(`👉 Tới (To):      ${options.to}`);
      console.log(`📌 Tiêu đề:       ${options.subject}`);
      if (options.text) {
        console.log(`📝 Nội dung:      ${options.text}`);
      }
      console.log('============================================================\n');
      return true;
    }

    try {
      await transporter.sendMail({
        from: ENV.SMTP_FROM,
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: options.html,
      });
      return true;
    } catch (error) {
      console.error('[MailService] Lỗi khi gửi email qua SMTP:', error);
      return false;
    }
  }

  /**
   * Gửi Email chứa mã OTP 6 số đặt lại mật khẩu (Quên mật khẩu)
   */
  static async sendPasswordResetEmail(params: {
    to: string;
    fullName: string;
    otp: string;
    resetToken?: string;
    expiresMinutes: number;
  }): Promise<boolean> {
    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #FFF6F9; border: 1px solid #F3D9E3; border-radius: 24px; color: #3B2A35;">
        <h2 style="color: #A61E4D; margin-top: 0;">Lớp Văn chị Vân — Đặt lại mật khẩu</h2>
        <p>Xin chào <strong>${params.fullName}</strong>,</p>
        <p>Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản gắn với địa chỉ email <strong>${params.to}</strong>.</p>
        <div style="background-color: #FFFFFF; border: 2px dashed #F8A5C2; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0;">
          <p style="margin: 0 0 8px 0; font-size: 14px; color: #6B5560;">Mã xác thực OTP (6 chữ số):</p>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #A61E4D;">${params.otp}</div>
        </div>
        <p style="font-size: 13px; color: #6B5560;">Mã OTP có hiệu lực trong vòng <strong>${params.expiresMinutes} phút</strong>. Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.</p>
      </div>
    `;

    const text = `Xin chào ${params.fullName}, Mã OTP đặt lại mật khẩu của bạn là: ${params.otp} (Hiệu lực ${params.expiresMinutes} phút).`;

    return this.sendMail({
      to: params.to,
      subject: `[Lớp Văn chị Vân] Mã xác thực OTP đặt lại mật khẩu: ${params.otp}`,
      html,
      text,
    });
  }

  /**
   * Gửi Email thông tin tài khoản đăng nhập cho học sinh mới được cấp
   */
  static async sendStudentWelcomeEmail(params: {
    to: string;
    fullName: string;
    studentCode: string;
    password?: string;
    loginUrl?: string;
  }): Promise<boolean> {
    const loginUrl = params.loginUrl || `${ENV.FRONTEND_URL}/login`;

    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #FFF6F9; border: 1px solid #F3D9E3; border-radius: 24px; color: #3B2A35;">
        <h2 style="color: #A61E4D; margin-top: 0;">Lớp Văn chị Vân — Thông tin tài khoản học tập</h2>
        <p>Xin chào <strong>${params.fullName}</strong>,</p>
        <p>Chào mừng em đến với Lớp Văn chị Vân! Giáo viên quản lý đã khởi tạo tài khoản học tập trực tuyến dành riêng cho em:</p>
        <div style="background-color: #FFFFFF; border: 2px dashed #F8A5C2; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <p style="margin: 6px 0; font-size: 15px;">👉 <strong>Mã học sinh:</strong> <span style="color: #2F6FA8; font-weight: 700;">${params.studentCode}</span></p>
          <p style="margin: 6px 0; font-size: 15px;">👉 <strong>Email đăng nhập:</strong> ${params.to}</p>
          ${
            params.password
              ? `<p style="margin: 6px 0; font-size: 15px;">🔑 <strong>Mật khẩu ban đầu:</strong> <span style="background: #FFF0F5; padding: 3px 10px; border-radius: 6px; font-weight: 700; color: #D6336C;">${params.password}</span></p>`
              : ''
          }
        </div>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${loginUrl}" style="background-color: #D6336C; color: #FFFFFF; text-decoration: none; padding: 12px 28px; border-radius: 12px; font-weight: 700; display: inline-block;">Đăng nhập ngay vào lớp</a>
        </p>
        <p style="font-size: 13px; color: #6B5560; line-height: 1.6;">
          💡 <em>Em có thể đăng nhập bằng địa chỉ Email hoặc Mã học sinh (<strong>${params.studentCode}</strong>). Hãy đổi mật khẩu sau lần đăng nhập đầu tiên để bảo vệ tài khoản nhé!</em>
        </p>
      </div>
    `;

    const text = `Xin chào ${params.fullName}, Tài khoản Lớp Văn chị Vân của em đã sẵn sàng. Mã HS: ${params.studentCode}, Email: ${params.to}, Mật khẩu: ${params.password || '(Đã thiết lập)'}. Link đăng nhập: ${loginUrl}`;

    return this.sendMail({
      to: params.to,
      subject: `[Lớp Văn chị Vân] Thông tin tài khoản học sinh - ${params.studentCode}`,
      html,
      text,
    });
  }

  /**
   * Gửi Email xác nhận tài khoản sau khi đăng ký
   */
  static async sendEmailVerification(params: {
    to: string;
    fullName: string;
    otp: string;
    verificationToken: string;
    expiresHours: number;
  }): Promise<boolean> {
    const verifyUrl = `${ENV.FRONTEND_URL}/verify-email?token=${params.verificationToken}&email=${encodeURIComponent(params.to)}`;

    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #FFF6F9; border: 1px solid #F3D9E3; border-radius: 24px; color: #3B2A35;">
        <h2 style="color: #A61E4D; margin-top: 0;">Lớp Văn chị Vân — Xác thực địa chỉ Email</h2>
        <p>Xin chào <strong>${params.fullName}</strong>,</p>
        <p>Cảm ơn bạn đã tham gia hệ thống Quản lý <strong>Lớp Văn chị Vân</strong>. Vui lòng xác thực địa chỉ email của bạn bằng mã OTP hoặc đường dẫn dưới đây:</p>
        <div style="background-color: #FFFFFF; border: 2px dashed #A8C8EC; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0;">
          <p style="margin: 0 0 8px 0; font-size: 14px; color: #6B5560;">Mã xác thực Email (OTP):</p>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1F4E79;">${params.otp}</div>
        </div>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${verifyUrl}" style="background-color: #2F6FA8; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; display: inline-block;">Xác nhận địa chỉ Email</a>
        </p>
        <p style="font-size: 13px; color: #6B5560;">Mã xác thực có hiệu lực trong vòng <strong>${params.expiresHours} giờ</strong>.</p>
      </div>
    `;

    const text = `Xin chào ${params.fullName}, Mã OTP xác thực email của bạn là: ${params.otp} (Hiệu lực ${params.expiresHours} giờ). Đường dẫn xác thực: ${verifyUrl}`;

    return this.sendMail({
      to: params.to,
      subject: `[Lớp Văn chị Vân] Xác thực địa chỉ Email tài khoản của bạn`,
      html,
      text,
    });
  }

  /**
   * Gửi Email thông báo Phiếu học phí hàng tháng cho Học sinh / Phụ huynh
   */
  static async sendTuitionSlipEmail(params: {
    to: string;
    studentName: string;
    studentCode: string;
    className: string;
    monthLabel: string;
    formattedAmount: string;
    transferContent: string;
    teacherComment?: string;
    status: 'UNPAID' | 'PAID';
  }): Promise<boolean> {
    const tuitionUrl = `${ENV.FRONTEND_URL}/tuition`;
    const statusBadge =
      params.status === 'PAID'
        ? '<span style="background: #DCEBFA; color: #1F4E79; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;">Đã thanh toán</span>'
        : '<span style="background: #FFE0EB; color: #A61E4D; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;">Chờ thanh toán</span>';

    const commentHtml = params.teacherComment
      ? `
        <div style="background-color: #E9F3FF; border-radius: 16px; padding: 16px 20px; margin: 20px 0;">
          <p style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: #1F4E79;">Nhận xét của giáo viên:</p>
          <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #3B2A35;">${params.teacherComment}</p>
        </div>
      `
      : '';

    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 32px; background-color: #FBF6EA; border: 2px solid #F8A5C2; border-radius: 24px; color: #3B2A35;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="color: #A61E4D; margin: 0;">Phiếu học phí tháng ${params.monthLabel}</h2>
          <p style="margin: 4px 0 10px 0; font-size: 14px; color: #6B5560; font-weight: 600;">Lớp Văn chị Vân</p>
          ${statusBadge}
        </div>

        <div style="background-color: #FFFFFF; border: 1px solid #F3D9E3; border-radius: 16px; padding: 16px 20px; margin-bottom: 16px;">
          <p style="margin: 6px 0; font-size: 14px;"><strong>Họ và tên:</strong> ${params.studentName}</p>
          <p style="margin: 6px 0; font-size: 14px;"><strong>Mã học sinh:</strong> ${params.studentCode}</p>
          <p style="margin: 6px 0; font-size: 14px;"><strong>Lớp:</strong> ${params.className}</p>
          <p style="margin: 6px 0; font-size: 14px;"><strong>Tháng:</strong> ${params.monthLabel}</p>
        </div>

        <div style="background-color: #FFE0EB; border-radius: 16px; padding: 18px; text-align: center; margin-bottom: 16px;">
          <div style="font-size: 13px; font-weight: 700; color: #A61E4D;">Học phí 1 tháng</div>
          <div style="font-size: 32px; font-weight: 800; color: #A61E4D; margin-top: 4px;">${params.formattedAmount}</div>
        </div>

        <div style="background-color: #FFFFFF; border: 1px solid #F3D9E3; border-radius: 16px; padding: 16px 20px;">
          <p style="margin: 0 0 8px 0; font-size: 14px; font-weight: 700; color: #3B2A35;">Thông tin chuyển khoản học phí:</p>
          <p style="margin: 4px 0; font-size: 14px;">• <strong>Chủ tài khoản:</strong> HA THAO VAN</p>
          <p style="margin: 4px 0; font-size: 14px;">• <strong>Số tài khoản:</strong> 1907 3422 4380 15 (Techcombank)</p>
          <p style="margin: 4px 0; font-size: 14px;">• <strong>Nội dung chuyển khoản:</strong> <span style="color: #A61E4D; font-weight: 700;">${params.transferContent}</span></p>
        </div>

        ${commentHtml}

        <p style="text-align: center; margin: 24px 0 12px 0;">
          <a href="${tuitionUrl}" style="background-color: #D6336C; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; display: inline-block;">Xem phiếu học phí &amp; quét mã QR trên web</a>
        </p>

        <p style="text-align: center; font-size: 13px; font-style: italic; color: #A61E4D; margin-bottom: 0;">
          Cảm ơn phụ huynh đã đồng hành cùng lớp! — Chị Vân
        </p>
      </div>
    `;

    const text = `Phiếu học phí tháng ${params.monthLabel} - Học sinh ${params.studentName} (${params.studentCode} - ${params.className}): ${params.formattedAmount}. Chủ TK: HA THAO VAN - STK: 1907 3422 4380 15 - Nội dung CK: ${params.transferContent}. Xem chi tiết tại: ${tuitionUrl}`;

    return this.sendMail({
      to: params.to,
      subject: `[Lớp Văn chị Vân] Phiếu học phí tháng ${params.monthLabel} — ${params.studentName} (${params.className})`,
      html,
      text,
    });
  }

  /**
   * Gửi Email thông báo chung từ Giáo viên tới Học sinh / Phụ huynh
   */
  static async sendGeneralNotificationEmail(params: {
    to: string;
    studentName: string;
    title: string;
    body: string;
    senderName: string;
    typeLabel: string;
  }): Promise<boolean> {
    const notificationsUrl = `${ENV.FRONTEND_URL}/notifications`;
    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #FFF6F9; border: 1px solid #F3D9E3; border-radius: 24px; color: #3B2A35;">
        <div style="margin-bottom: 12px;">
          <span style="background: #DCEBFA; color: #1F4E79; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;">${params.typeLabel}</span>
        </div>
        <h2 style="color: #A61E4D; margin: 0 0 12px 0;">${params.title}</h2>
        <p>Xin chào <strong>${params.studentName}</strong>,</p>
        <div style="background-color: #FFFFFF; border: 1px solid #F3D9E3; border-radius: 16px; padding: 18px 20px; margin: 18px 0; line-height: 1.65; white-space: pre-line;">${params.body}</div>
        <p style="text-align: center; margin: 24px 0 12px 0;">
          <a href="${notificationsUrl}" style="background-color: #D6336C; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; display: inline-block;">Mở trang Thông báo</a>
        </p>
        <p style="font-size: 13px; color: #6B5560; margin-bottom: 0;">Gửi từ <strong>${params.senderName}</strong> · Lớp Văn chị Vân</p>
      </div>
    `;

    return this.sendMail({
      to: params.to,
      subject: `[Lớp Văn chị Vân] ${params.title}`,
      html,
      text: `Xin chào ${params.studentName}, ${params.title}: ${params.body}`,
    });
  }
}
