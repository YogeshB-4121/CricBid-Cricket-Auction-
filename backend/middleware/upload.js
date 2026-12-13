const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');

if (!env.IS_VERCEL) {
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
}

const ALLOWED_MIME_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

function hasValidImageMagicBytes(buffer, mime) {
  if (!buffer || buffer.length < 12) return false;
  if (mime === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_EXT[file.mimetype]) {
      return cb(new Error('Only PNG, JPEG, and WEBP image files are allowed.'));
    }
    return cb(null, true);
  },
});

function saveValidatedImage(file) {
  if (!file) return null;
  const ext = ALLOWED_MIME_EXT[file.mimetype];
  if (!ext || !hasValidImageMagicBytes(file.buffer, file.mimetype)) {
    const err = new Error('Uploaded file failed image signature validation.');
    err.status = 400;
    throw err;
  }

  // On Vercel Serverless, return a validated base64 data URI so logos/photos persist across instances
  if (env.IS_VERCEL) {
    return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  }

  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
  const filename = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.join(env.UPLOAD_DIR, filename);
  fs.writeFileSync(fullPath, file.buffer);
  return `/uploads/${filename}`;
}

module.exports = {
  upload,
  saveValidatedImage,
};
