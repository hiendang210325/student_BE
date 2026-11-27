import mongoose, { Document, Schema, Model } from 'mongoose';

export type TuitionPaymentStatus = 'UNPAID' | 'PAID';
export type TuitionPaymentMethod = 'TRANSFER' | 'CASH';

export interface ITuitionRecord {
  classId: mongoose.Types.ObjectId;
  className: string;
  studentId: mongoose.Types.ObjectId;
  studentCode: string;
  studentName: string;
  month: number; // 1..12
  year: number; // YYYY
  amount: number; // VND
  attendedCountSnapshot?: number | null;
  unitPriceSnapshot?: number | null;
  teacherComment: string;
  status: TuitionPaymentStatus;
  paymentMethod?: TuitionPaymentMethod | null;
  paidAt?: Date | null;
  emailSentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITuitionRecordDocument extends ITuitionRecord, Document {}

export interface ITuitionRecordModel extends Model<ITuitionRecordDocument> {}

const tuitionRecordSchema = new Schema<
  ITuitionRecordDocument,
  ITuitionRecordModel
>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'ClassRoom',
      required: true,
      index: true,
    },
    className: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'Student',
      required: true,
      index: true,
    },
    studentCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    studentName: {
      type: String,
      required: true,
      trim: true,
    },
    month: {
      type: Number,
      required: true,
      min: 1,
      max: 12,
    },
    year: {
      type: Number,
      required: true,
      min: 2020,
      max: 2100,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    attendedCountSnapshot: {
      type: Number,
      default: null,
    },
    unitPriceSnapshot: {
      type: Number,
      default: null,
    },
    teacherComment: {
      type: String,
      default: '',
      trim: true,
      maxlength: [500, 'Nhận xét của giáo viên tối đa 500 ký tự'],
    },
    status: {
      type: String,
      enum: ['UNPAID', 'PAID'],
      default: 'UNPAID',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['TRANSFER', 'CASH'],
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    emailSentAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        if (ret.classId) ret.classId = ret.classId.toString();
        if (ret.studentId) ret.studentId = ret.studentId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

tuitionRecordSchema.index(
  { classId: 1, studentId: 1, year: 1, month: 1 },
  { unique: true }
);
tuitionRecordSchema.index({ year: 1, month: 1, classId: 1 });

export const TuitionRecord = mongoose.model<
  ITuitionRecordDocument,
  ITuitionRecordModel
>('TuitionRecord', tuitionRecordSchema);
