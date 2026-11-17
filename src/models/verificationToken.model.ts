import mongoose, { Document, Schema, Model } from 'mongoose';
import {
  VERIFICATION_TOKEN_TYPES,
  VerificationTokenType,
} from '../config/constants.js';

export interface IVerificationToken {
  user: mongoose.Types.ObjectId;
  email: string;
  type: VerificationTokenType;
  tokenHash: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  isUsed: boolean;
  usedAt?: Date | null;
  ipAddress?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IVerificationTokenDocument extends IVerificationToken, Document {
  isExpired(): boolean;
  isValid(): boolean;
}

export interface IVerificationTokenModel extends Model<IVerificationTokenDocument> {}

const verificationTokenSchema = new Schema<
  IVerificationTokenDocument,
  IVerificationTokenModel
>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    type: {
      type: String,
      enum: Object.values(VERIFICATION_TOKEN_TYPES),
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    otpHash: {
      type: String,
      required: true,
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    isUsed: {
      type: Boolean,
      default: false,
      index: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    ipAddress: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
    collection: 'verification_tokens',
  }
);

// Tự động xóa bản ghi sau 24 giờ kể từ khi hết hạn
verificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

verificationTokenSchema.methods.isExpired = function (): boolean {
  return Date.now() >= this.expiresAt.getTime();
};

verificationTokenSchema.methods.isValid = function (): boolean {
  return !this.isUsed && !this.isExpired() && this.attempts < this.maxAttempts;
};

export const VerificationToken = mongoose.model<
  IVerificationTokenDocument,
  IVerificationTokenModel
>('VerificationToken', verificationTokenSchema);
