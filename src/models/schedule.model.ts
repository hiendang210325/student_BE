import mongoose, { Document, Schema, Model } from 'mongoose';

export type WeekdayCode = 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'CN';

export interface ISchedule {
  classId: mongoose.Types.ObjectId;
  className: string;
  roomNumber?: string;
  weekdays: WeekdayCode[];
  startTime: string; // HH:mm (VD: "18:00")
  endTime: string; // HH:mm (VD: "19:30")
  startDate: string; // YYYY-MM-DD (ngày bắt đầu áp dụng)
  endDate?: string | null; // YYYY-MM-DD (ngày kết thúc khi xóa lịch, giữ lại lịch sử quá khứ)
  isActive: boolean;
  bgColor: string;
  textColor: string;
  cancelledDates: string[]; // Danh sách các ngày YYYY-MM-DD báo nghỉ lẻ từng buổi
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IScheduleDocument extends ISchedule, Document {}

export interface IScheduleModel extends Model<IScheduleDocument> {}

const scheduleSchema = new Schema<IScheduleDocument, IScheduleModel>(
  {
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'ClassRoom',
      required: [true, 'Lớp học là bắt buộc'],
      index: true,
    },
    className: {
      type: String,
      required: [true, 'Tên lớp học là bắt buộc'],
      trim: true,
      index: true,
    },
    roomNumber: {
      type: String,
      default: '',
      trim: true,
    },
    weekdays: {
      type: [String],
      enum: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
      required: [true, 'Vui lòng chọn ít nhất một thứ trong tuần'],
    },
    startTime: {
      type: String,
      required: [true, 'Giờ bắt đầu là bắt buộc'],
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'Giờ bắt đầu phải theo định dạng HH:mm'],
    },
    endTime: {
      type: String,
      required: [true, 'Giờ kết thúc là bắt buộc'],
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'Giờ kết thúc phải theo định dạng HH:mm'],
    },
    startDate: {
      type: String,
      required: [true, 'Ngày bắt đầu áp dụng là bắt buộc'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Ngày bắt đầu phải theo định dạng YYYY-MM-DD'],
    },
    endDate: {
      type: String,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    bgColor: {
      type: String,
      default: '#CFE3FF',
      trim: true,
    },
    textColor: {
      type: String,
      default: '#1F4E79',
      trim: true,
    },
    cancelledDates: {
      type: [String],
      default: [],
    },
    note: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        ret.classId = ret.classId ? ret.classId.toString() : '';
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const Schedule = mongoose.model<IScheduleDocument, IScheduleModel>(
  'Schedule',
  scheduleSchema
);
