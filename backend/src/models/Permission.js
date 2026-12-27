import mongoose from 'mongoose';

const permissionSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    nameBn: { type: String, required: true, trim: true },
    nameEn: { type: String, required: true, trim: true },
    category: { type: String, default: 'general', trim: true },
  },
  { timestamps: true }
);

export const Permission = mongoose.model('Permission', permissionSchema);
