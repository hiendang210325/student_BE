import mongoose, { Document, Schema, Model } from 'mongoose';
import bcrypt from 'bcryptjs';
import {
  APP_ROLES,
  AppRole,
  ACCOUNT_STATUS,
  AccountStatus,
} from '../config/constants.js';
import { ENV } from '../config/env.js';

export interface IUser {
  username: string;
  email?: string | null;
  studentCode?: string | null;
  studentProfile?: mongoose.Types.ObjectId | null;
  password?: string;
  fullName: string;
  role: AppRole;
  status: AccountStatus;
  isActive: boolean;
  isEmailVerified: boolean;
  emailVerifiedAt?: Date | null;
  failedLoginAttempts: number;
  lockUntil?: Date | null;
  lastLoginAt?: Date | null;
  lastLoginIp?: string;
  passwordChangedAt?: Date | null;
  avatarUrl?: string;
  phoneNumber?: string;
  title?: string;
  bio?: string;
  address?: string;
  isDeleted: boolean;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IUserDocument extends IUser, Document {
  comparePassword(candidatePassword: string): Promise<boolean>;
  isCurrentlyLocked(): boolean;
  incrementLoginAttempts(): Promise<void>;
  resetLoginAttempts(ipAddress?: string): Promise<void>;
  changedPasswordAfter(jwtTimestamp: number): boolean;
}

export interface IUserModel extends Model<IUserDocument> {}

const userSchema = new Schema<IUserDocument, IUserModel>(
  {
    username: {
      type: String,
      required: [true, 'Tên đăng nhập là bắt buộc'],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [3, 'Tên đăng nhập phải có ít nhất 3 ký tự'],
      maxlength: [50, 'Tên đăng nhập tối đa 50 ký tự'],
      index: true,
    },
    email: {
      type: String,
      required: false,
      unique: true,
      sparse: true,
      trim: true,
      lowercase: true,
      default: undefined,
      match: [/^\S+@\S+\.\S+$/, 'Email không đúng định dạng'],
      index: true,
    },
    studentCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
      default: undefined,
      index: true,
    },
    studentProfile: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      default: null,
    },
    password: {
      type: String,
      required: [true, 'Mật khẩu là bắt buộc'],
      minlength: [6, 'Mật khẩu phải có ít nhất 6 ký tự'],
      select: false,
    },
    fullName: {
      type: String,
      required: [true, 'Họ và tên là bắt buộc'],
      trim: true,
    },
    role: {
      type: String,
      enum: Object.values(APP_ROLES),
      default: APP_ROLES.USER,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(ACCOUNT_STATUS),
      default: ACCOUNT_STATUS.ACTIVE,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    lockUntil: {
      type: Date,
      default: null,
      select: false,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    lastLoginIp: {
      type: String,
      default: '',
    },
    passwordChangedAt: {
      type: Date,
      default: null,
      select: false,
    },
    avatarUrl: {
      type: String,
      default: '',
    },
    phoneNumber: {
      type: String,
      default: '',
      trim: true,
    },
    title: {
      type: String,
      default: 'Giáo viên phụ trách',
      trim: true,
      maxlength: [100, 'Chức danh tối đa 100 ký tự'],
    },
    bio: {
      type: String,
      default: '',
      trim: true,
      maxlength: [400, 'Giới thiệu tối đa 400 ký tự'],
    },
    address: {
      type: String,
      default: '',
      trim: true,
      maxlength: [200, 'Địa chỉ tối đa 200 ký tự'],
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.failedLoginAttempts;
        delete ret.lockUntil;
        delete ret.passwordChangedAt;
        return ret;
      },
    },
  }
);

// Tự động đồng bộ trường isActive theo status và băm mật khẩu bằng BCrypt trước khi lưu
userSchema.pre('save', async function (next) {
  // Đồng bộ cờ isActive với status
  if (this.isModified('status')) {
    this.isActive = this.status === ACCOUNT_STATUS.ACTIVE;
  } else if (this.isModified('isActive')) {
    this.status = this.isActive ? ACCOUNT_STATUS.ACTIVE : ACCOUNT_STATUS.LOCKED;
  }

  // Không băm lại nếu mật khẩu không thay đổi
  if (!this.isModified('password') || !this.password) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(ENV.BCRYPT_SALT_ROUNDS);
    this.password = await bcrypt.hash(this.password, salt);

    // Nếu không phải tài khoản mới tạo, ghi nhận thời điểm đổi mật khẩu (trừ đi 1s để tránh lệch thời gian ký JWT)
    if (!this.isNew) {
      this.passwordChangedAt = new Date(Date.now() - 1000);
    }
    next();
  } catch (err: any) {
    next(err);
  }
});

// Đối chiếu mật khẩu người dùng nhập vào với mật khẩu đã băm trong DB
userSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

// Kiểm tra tài khoản hiện có đang bị khóa tạm thời do nhập sai mật khẩu quá số lần hay không
userSchema.methods.isCurrentlyLocked = function (): boolean {
  if (this.status === ACCOUNT_STATUS.BANNED) return true;
  if (this.status === ACCOUNT_STATUS.LOCKED && !this.lockUntil) return true;
  if (this.lockUntil && this.lockUntil.getTime() > Date.now()) {
    return true;
  }
  return false;
};

// Tăng số lần đăng nhập thất bại và tự động khóa tài khoản nếu vượt ngưỡng cho phép
userSchema.methods.incrementLoginAttempts = async function (): Promise<void> {
  // Nếu thời gian khóa trước đó đã hết hạn thì đặt lại bộ đếm về 1
  if (this.lockUntil && this.lockUntil.getTime() <= Date.now()) {
    this.failedLoginAttempts = 1;
    this.lockUntil = null;
    if (this.status === ACCOUNT_STATUS.LOCKED) {
      this.status = ACCOUNT_STATUS.ACTIVE;
      this.isActive = true;
    }
  } else {
    this.failedLoginAttempts = (this.failedLoginAttempts || 0) + 1;
    if (this.failedLoginAttempts >= ENV.MAX_LOGIN_ATTEMPTS && !this.isCurrentlyLocked()) {
      this.lockUntil = new Date(Date.now() + ENV.LOCK_TIME_MINUTES * 60 * 1000);
      this.status = ACCOUNT_STATUS.LOCKED;
      this.isActive = false;
    }
  }
  await this.save({ validateBeforeSave: false });
};

// Đặt lại bộ đếm đăng nhập sai sau khi đăng nhập thành công
userSchema.methods.resetLoginAttempts = async function (ipAddress?: string): Promise<void> {
  this.failedLoginAttempts = 0;
  this.lockUntil = null;
  if (this.status === ACCOUNT_STATUS.LOCKED) {
    this.status = ACCOUNT_STATUS.ACTIVE;
    this.isActive = true;
  }
  this.lastLoginAt = new Date();
  if (ipAddress) {
    this.lastLoginIp = ipAddress;
  }
  await this.save({ validateBeforeSave: false });
};

// Kiểm tra xem người dùng có đổi mật khẩu sau thời điểm Access Token được cấp hay không
userSchema.methods.changedPasswordAfter = function (jwtTimestamp: number): boolean {
  if (this.passwordChangedAt) {
    const changedTimestamp = Math.floor(this.passwordChangedAt.getTime() / 1000);
    return jwtTimestamp < changedTimestamp;
  }
  return false;
};

export const User = mongoose.model<IUserDocument, IUserModel>('User', userSchema);
