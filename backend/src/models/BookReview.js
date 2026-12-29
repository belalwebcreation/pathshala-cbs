import mongoose from 'mongoose';

const bookReviewSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    bookTitle: { type: String, required: true, trim: true, maxlength: 160 },
    bookAuthor: { type: String, required: true, trim: true, maxlength: 120 },
    coverUrl: { type: String, default: '' },
    // Cloudinary publicId when the cover was uploaded through
    // POST /reviews/cover; deleted with the review. External cover
    // URLs have no publicId and are never sent to Cloudinary delete.
    coverPublicId: { type: String, default: '', select: false },
    genre: { type: String, required: true, trim: true, lowercase: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5, index: true },
    review: { type: String, required: true, trim: true, maxlength: 5000 },
    readingExperience: { type: String, trim: true, maxlength: 500, default: '' },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

bookReviewSchema.index({ bookTitle: 'text', bookAuthor: 'text', review: 'text' });
// One author's reviews on their profile, newest first (cursor pages).
bookReviewSchema.index({ authorId: 1, deletedAt: 1, createdAt: -1, _id: -1 });

export const BookReview = mongoose.model('BookReview', bookReviewSchema);
