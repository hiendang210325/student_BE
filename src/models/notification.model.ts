import mongoose, { Document, Schema, Model } from 'mongoose';

export type NotificationCategory = 'SCHEDULE' | 'TUITION' | 'DOCUMENT' | 'GENERAL';
export type NotificationSource = 'AUTO' | 'MANUAL';

export interface INotificationRelatedItem {
  label: string;
  value: string;
  isStatusBadge?: boolean;
  statusText?: string;
  statusTone?: 'pink' | 'blue';
}

export interface INotification {
  category: NotificationCategory;
  typeChipLabel: string;
  source: NotificationSource;
  title: string;
  preview: string;
  body: string;
  senderName: string;
  recipientsSummary: string;
  targetClasses: string[];
  recipientStudentIds: mongoose.Types.ObjectId[];
  readByStudentIds: mongoose.Types.ObjectId[];
  relatedBoxTitle: string;
  relatedItems: INotificationRelatedItem[];
  primaryCtaLabel: string;
  targetPath: string;
  emailSentCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface INotificationDocument extends INotification, Document {}
export interface INotificationModel extends Model<INotificationDocument> {}

const relatedItemSchema = new Schema<INotificationRelatedItem>(
  {
    label: { type: String, required: true, trim: true },
    value: { type: String, default: '', trim: true },
    isStatusBadge: { type: Boolean, default: false },
    statusText: { type: String, default: '' },
    statusTone: { type: String, enum: ['pink', 'blue'], default: 'blue' },
  },
  { _id: false }
);

const notificationSchema = new Schema<INotificationDocument, INotificationModel>(
  {
    category: {
      type: String,
      enum: ['SCHEDULE', 'TUITION', 'DOCUMENT', 'GENERAL'],
      default: 'GENERAL',
      index: true,
    },
    typeChipLabel: {
      type: String,
      default: 'Thông báo chung',
      trim: true,
    },
    source: {
      type: String,
      enum: ['AUTO', 'MANUAL'],
      default: 'MANUAL',
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    preview: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    senderName: {
      type: String,
      default: 'Chị Vân',
      trim: true,
    },
    recipientsSummary: {
      type: String,
      default: '',
      trim: true,
    },
    targetClasses: {
      type: [String],
      default: [],
    },
    recipientStudentIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Student',
        index: true,
      },
    ],
    readByStudentIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Student',
      },
    ],
    relatedBoxTitle: {
      type: String,
      default: 'Thông tin liên quan',
      trim: true,
    },
    relatedItems: {
      type: [relatedItemSchema],
      default: [],
    },
    primaryCtaLabel: {
      type: String,
      default: 'Xem tổng quan',
      trim: true,
    },
    targetPath: {
      type: String,
      default: '/',
      trim: true,
    },
    emailSentCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        ret.recipientStudentIds = Array.isArray(ret.recipientStudentIds)
          ? ret.recipientStudentIds.map((id: any) => id.toString())
          : [];
        ret.readByStudentIds = Array.isArray(ret.readByStudentIds)
          ? ret.readByStudentIds.map((id: any) => id.toString())
          : [];
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

notificationSchema.index({ createdAt: -1 });
notificationSchema.index({ recipientStudentIds: 1, createdAt: -1 });

export const Notification = mongoose.model<
  INotificationDocument,
  INotificationModel
>('Notification', notificationSchema);

// ==================== CẤU HÌNH NHẮC TỰ ĐỘNG ====================
export interface INotificationSetting {
  key: string;
  scheduleReminderOn: boolean;
  scheduleSendTime: string; // HH:mm
  lastScheduleRunDate: string; // YYYY-MM-DD
  tuitionReminderOn: boolean;
  tuitionSendTime: string; // HH:mm
  tuitionMonthlyDay: number; // 1..28
  tuitionRepeatDays: number; // 1..30
  lastTuitionRunDate: string; // YYYY-MM-DD
  updatedAt: Date;
}

export interface INotificationSettingDocument
  extends INotificationSetting,
    Document {}

const notificationSettingSchema = new Schema<INotificationSettingDocument>(
  {
    key: { type: String, default: 'GLOBAL', unique: true },
    scheduleReminderOn: { type: Boolean, default: true },
    scheduleSendTime: { type: String, default: '08:00', trim: true },
    lastScheduleRunDate: { type: String, default: '' },
    tuitionReminderOn: { type: Boolean, default: true },
    tuitionSendTime: { type: String, default: '08:00', trim: true },
    tuitionMonthlyDay: { type: Number, default: 5, min: 1, max: 28 },
    tuitionRepeatDays: { type: Number, default: 7, min: 1, max: 30 },
    lastTuitionRunDate: { type: String, default: '' },
  },
  { timestamps: true }
);

export const NotificationSetting = mongoose.model<INotificationSettingDocument>(
  'NotificationSetting',
  notificationSettingSchema
);
