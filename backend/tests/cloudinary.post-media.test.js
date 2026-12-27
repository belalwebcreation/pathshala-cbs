import assert from 'node:assert/strict';
import test from 'node:test';
import { CloudinaryStorageProvider } from '../src/integrations/storage/CloudinaryStorageProvider.js';
import { createPostSchema } from '../src/validators/social.validator.js';

test('cloudinary provider reports unconfigured and upload returns 503', async () => {
  const saved = { ...process.env };
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  try {
    const provider = new CloudinaryStorageProvider();
    assert.equal(provider.isConfigured(), false);
    await assert.rejects(
      () => provider.uploadFile({ buffer: Buffer.from('x') }),
      (err) => err.statusCode === 503 && err.code === 'CLOUDINARY_NOT_CONFIGURED'
    );
    assert.deepEqual(await provider.deleteFile({ publicId: 'pathshala-cbs/posts/a' }), { skipped: true });
  } finally {
    Object.assign(process.env, saved);
  }
});

test('createPost media accepts only Cloudinary post URLs', () => {
  const base = { content: 'hi', category: 'bangla-sahitya' };
  const ok = createPostSchema.parse({
    ...base,
    media: [{ url: 'https://res.cloudinary.com/demo/image/upload/v1/pathshala-cbs/posts/a.jpg', publicId: 'pathshala-cbs/posts/a' }],
  });
  assert.equal(ok.media.length, 1);
  assert.throws(() =>
    createPostSchema.parse({ ...base, media: [{ url: 'https://evil.example/a.jpg', publicId: 'pathshala-cbs/posts/a' }] })
  );
  assert.throws(() =>
    createPostSchema.parse({
      ...base,
      media: Array.from({ length: 5 }, (_, i) => ({
        url: 'https://res.cloudinary.com/demo/image/upload/a.jpg',
        publicId: `pathshala-cbs/posts/a${i}`,
      })),
    })
  );
  // text-only post still valid without media
  assert.deepEqual(createPostSchema.parse(base).media, []);
});
