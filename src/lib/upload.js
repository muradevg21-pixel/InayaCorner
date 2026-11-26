'use strict';
/**
 * Image uploads (products, banners, categories, logos).
 * - Only JPEG / PNG / WEBP / GIF, max 5 MB each; SVG is refused (it can carry scripts).
 * - Files are re-checked by their magic bytes after upload and given random names.
 * - The deferred CSRF token is verified once multer has parsed the multipart body.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config');
const { verifyDeferredCsrf, rejectCsrf } = require('./security');
const { back } = require('./helpers');

const KINDS = ['products', 'banners', 'categories', 'sellers', 'site'];
for (const k of KINDS) fs.mkdirSync(path.join(config.uploadDir, k), { recursive: true });

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

function sniff(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(12);
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString() === 'GIF8') return 'image/gif';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

function allFiles(req) {
  if (!req.files) return req.file ? [req.file] : [];
  if (Array.isArray(req.files)) return req.files;
  return Object.values(req.files).flat();
}

function removeFiles(files) {
  for (const f of files) fs.unlink(f.path, () => {});
}

/**
 * Returns middleware: multer -> magic-byte check -> CSRF check.
 * `fields` = [{ name: 'images', maxCount: 8 }, ...]
 */
function upload(kind, fields) {
  if (!KINDS.includes(kind)) throw new Error('unknown upload kind ' + kind);
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, path.join(config.uploadDir, kind)),
    filename: (req, file, cb) => cb(null, Date.now().toString(36) + '-' + crypto.randomBytes(6).toString('hex') + (EXT[file.mimetype] || '.bin')),
  });
  const mw = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 12, fields: 300, fieldSize: 200 * 1024 },
    fileFilter: (req, file, cb) => cb(null, Boolean(EXT[file.mimetype])),
  }).fields(fields);

  return (req, res, next) => {
    mw(req, res, (err) => {
      if (err) {
        removeFiles(allFiles(req));
        const msg = err.code === 'LIMIT_FILE_SIZE'
          ? res.locals.tt('Each image must be 5 MB or smaller.', 'প্রতিটি ছবি সর্বোচ্চ ৫ MB হতে পারবে।')
          : res.locals.tt('Upload failed: ', 'আপলোড ব্যর্থ: ') + err.message;
        res.flash('error', msg);
        return res.redirect(back(req, '/'));
      }
      if (req.csrfDeferred && !verifyDeferredCsrf(req)) {
        removeFiles(allFiles(req));
        return rejectCsrf(req, res);
      }
      const files = allFiles(req);
      const bad = files.filter((f) => sniff(f.path) !== f.mimetype);
      if (bad.length) {
        removeFiles(files);
        res.flash('error', res.locals.tt('Only real JPG, PNG, WEBP or GIF images are allowed.', 'শুধুমাত্র আসল JPG, PNG, WEBP বা GIF ছবি আপলোড করা যাবে।'));
        return res.redirect(back(req, '/'));
      }
      for (const f of files) f.url = `/uploads/${kind}/${f.filename}`;
      next();
    });
  };
}

/** Deletes a previously uploaded file (only inside the uploads folder). */
function deleteUpload(url) {
  if (!url || !String(url).startsWith('/uploads/')) return;
  const file = path.resolve(config.uploadDir, String(url).replace(/^\/uploads\//, ''));
  if (!file.startsWith(path.resolve(config.uploadDir) + path.sep)) return;
  fs.unlink(file, () => {});
}

const filesOf = (req, field) => ((req.files && req.files[field]) || []).map((f) => f.url);

module.exports = { upload, deleteUpload, filesOf };
