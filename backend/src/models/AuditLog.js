import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorRole: { type: String, trim: true, maxlength: 40, default: '' },
    action: { type: String, required: true, trim: true, maxlength: 80, index: true },
    targetType: { type: String, trim: true, maxlength: 40, default: '', index: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    // Metadata only — never store private message content or secrets here.
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, trim: true, maxlength: 64, default: '' },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
