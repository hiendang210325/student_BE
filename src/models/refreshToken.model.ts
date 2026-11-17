import mongoose, { Document, Schema, Model } from 'mongoose';

export interface IRefreshToken {
  user: mongoose.Types.ObjectId;
  tokenHash: string;
  familyId: string;
  deviceInfo: string;
  userAgent: string;
  ipAddress: string;
  rememberMe: boolean;
  expiresAt: Date;
  lastUsedAt: Date;
  isRevoked: boolean;
  revokedAt?: Date | null;
  revokedReason?: string | null;
  replacedByTokenHash?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRefreshTokenDocument extends IRefreshToken, Document {
  isExpired(): boolean;
  isActiveSession(): boolean;
}

export interface IRefreshTokenModel extends Model<IRefreshTokenDocument> {}

const refreshTokenSchema = new Schema<IRefreshTokenDocument, IRefreshTokenModel>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    familyId: {
      type: String,
      required: true,
      index: true,
    },
    deviceInfo: {
      type: String,
      default: 'Thiết bị không xác định',
    },
    userAgent: {
      type: String,
      default: '',
    },
    ipAddress: {
      type: String,
      default: '',
    },
    rememberMe: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    lastUsedAt: {
      type: Date,
      default: Date.now,
    },
    isRevoked: {
      type: Boolean,
      default: false,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
    },
    replacedByTokenHash: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'refresh_tokens',
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        delete ret._id;
        delete ret.__v;
        delete ret.tokenHash;
        delete ret.replacedByTokenHash;
        return ret;
      },
    },
  }
);

// Tự động dọn dẹp các Refresh Token đã hết hạn sau 7 ngày kể từ mốc expiresAt
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

refreshTokenSchema.methods.isExpired = function (): boolean {
  return Date.now() >= this.expiresAt.getTime();
};

refreshTokenSchema.methods.isActiveSession = function (): boolean {
  return !this.isRevoked && !this.isExpired();
};

export const RefreshToken = mongoose.model<IRefreshTokenDocument, IRefreshTokenModel>(
  'RefreshToken',
  refreshTokenSchema
);
