import mongoose, { Document, Schema, Model } from 'mongoose';

export type HomeworkFileType = 'PDF' | 'DOCX' | 'XLSX' | 'IMAGE';

export interface IHomeworkAttachment {
  id: string;
  originalName: string;
  storedName: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  fileType: HomeworkFileType;
}

export interface IHomework {
  title: string;
  classId: mongoose.Types.ObjectId;
  className: string;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:mm
  dueAt: Date;
  instructions: string;
  attachments: IHomeworkAttachment[];
  assignedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IHomeworkDocument extends IHomework, Document {}

export interface IHomeworkModel extends Model<IHomeworkDocument> {}

const attachmentSchema = new Schema<IHomeworkAttachment>(
  {
    id: { type: String, required: true },
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    mimeType: { type: String, default: 'application/octet-stream' },
    sizeBytes: { type: Number, default: 0 },
    fileType: {
      type: String,
      enum: ['PDF', 'DOCX', 'XLSX', 'IMAGE'],
      required: true,
    },
  },
  { _id: false }
);

const homeworkSchema = new Schema<IHomeworkDocument, IHomeworkModel>(
  {
    title: {
      type: String,
      required: [true, 'Tiêu đề bài tập là bắt buộc'],
      trim: true,
    },
    classId: {
      type: Schema.Types.ObjectId,
      ref: 'ClassRoom',
      required: [true, 'Lớp học được giao là bắt buộc'],
      index: true,
    },
    className: {
      type: String,
      required: [true, 'Tên lớp học là bắt buộc'],
      trim: true,
      index: true,
    },
    dueDate: {
      type: String,
      required: [true, 'Ngày hạn nộp là bắt buộc'],
      trim: true,
    },
    dueTime: {
      type: String,
      default: '23:59',
      trim: true,
    },
    dueAt: {
      type: Date,
      required: true,
      index: true,
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    assignedByName: {
      type: String,
      default: 'Chị Vân',
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, any>) {
        ret.id = ret._id ? ret._id.toString() : '';
        if (ret.classId) {
          ret.classId = ret.classId.toString();
        }
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

homeworkSchema.index({ className: 1, createdAt: -1 });

export const Homework = mongoose.model<IHomeworkDocument, IHomeworkModel>(
  'Homework',
  homeworkSchema
);
