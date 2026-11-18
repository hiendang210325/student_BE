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
   * Gửi Email chứa mã OTP 6 số và đường dẫn đặt lại mật khẩu (Quên mật khẩu)
   */
  static async sendPasswordResetEmail(params: {
    to: string;
    fullName: string;
    otp: string;
    resetToken: string;
    expiresMinutes: number;
  }): Promise<boolean> {
    const resetUrl = `${ENV.FRONTEND_URL}/login?resetToken=${params.resetToken}&email=${encodeURIComponent(params.to)}`;

    const html = `
      <div style="font-family: 'Nunito', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background-color: #FFF6F9; border: 1px solid #F3D9E3; border-radius: 24px; color: #3B2A35;">
        <h2 style="color: #A61E4D; margin-top: 0;">Lớp Văn chị Vân — Đặt lại mật khẩu</h2>
        <p>Xin chào <strong>${params.fullName}</strong>,</p>
        <p>Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản gắn với địa chỉ email <strong>${params.to}</strong>.</p>
        <div style="background-color: #FFFFFF; border: 2px dashed #F8A5C2; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0;">
          <p style="margin: 0 0 8px 0; font-size: 14px; color: #6B5560;">Mã xác thực OTP (6 chữ số):</p>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #A61E4D;">${params.otp}</div>
        </div>
        <p>Hoặc bạn có thể nhấn trực tiếp vào liên kết bên dưới để đặt lại mật khẩu:</p>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${resetUrl}" style="background-color: #D6336C; color: #FFFFFF; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 700; display: inline-block;">Đặt lại mật khẩu ngay</a>
        </p>
        <p style="font-size: 13px; color: #6B5560;">Mã OTP và đường dẫn có hiệu lực trong vòng <strong>${params.expiresMinutes} phút</strong>. Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.</p>
      </div>
    `;

    const text = `Xin chào ${params.fullName}, Mã OTP đặt lại mật khẩu của bạn là: ${params.otp} (Hiệu lực ${params.expiresMinutes} phút). Đường dẫn đặt lại mật khẩu: ${resetUrl}`;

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
}
