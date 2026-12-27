import mongoose from 'mongoose';
import { ALL_ROLES } from '../constants/index.js';

const roleSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      enum: ALL_ROLES,
    },
    nameBn: { type: String, required: true, trim: true },
    nameEn: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    permissions: {
      type: [String],
      default: [],
    },
    isSystem: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Role = mongoose.model('Role', roleSchema);
