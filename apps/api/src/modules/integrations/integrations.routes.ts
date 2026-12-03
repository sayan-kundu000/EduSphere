import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { getDb } from '../../db/index.js';
import { mediaAssets } from '../../db/schema.js';
import { Errors } from '../../lib/errors.js';
import { getParam } from '../../lib/params.js';
import { authenticate } from '../../middleware/auth.js';
import { assertLessonUnlockedForUser } from '../progress/progress.routes.js';

export const integrationsRouter = Router();

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/json',
  'image/png',
  'image/jpeg',
  'video/mp4',
  'application/zip',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024 },
});

function resolveSafeStoragePath(storageKey: string): string {
  const baseDir = path.resolve(env.STORAGE_LOCAL_DIR);
  const resolved = path.resolve(baseDir, storageKey);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    throw Errors.forbidden('Invalid storage path.');
  }
  return resolved;
}

integrationsRouter.post('/storage/upload', authenticate, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return next(Errors.badRequest('File upload is required under field "file".'));
    if (!ALLOWED_MIMES.has(req.file.mimetype)) {
      return next(Errors.badRequest(`Unsupported MIME type: ${req.file.mimetype}`));
    }

    const assetKind = ['video', 'attachment', 'submission'].includes(String(req.body.assetKind))
      ? String(req.body.assetKind)
      : 'submission';

    const ext = path.extname(req.file.originalname).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    const key = path.posix.join(assetKind === 'video' ? 'videos' : 'uploads', `${crypto.randomUUID()}${ext}`);
    const fullPath = resolveSafeStoragePath(key);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, req.file.buffer);

    const checksum = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const db = await getDb();
    const [asset] = await db
      .insert(mediaAssets)
      .values({
        id: crypto.randomUUID(),
        ownerId: req.user!.id,
        storageKey: key,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        sha256Checksum: checksum,
        assetKind,
      })
      .returning();

    res.status(201).json({ data: asset });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get('/storage/:assetId/download', authenticate, async (req, res, next) => {
  try {
    const db = await getDb();
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, getParam(req.params.assetId, 'assetId')));
    if (!asset) return next(Errors.notFound('Asset not found.'));

    const fullPath = resolveSafeStoragePath(asset.storageKey);
    if (!fs.existsSync(fullPath)) {
      return next(Errors.notFound('Stored object missing on storage volume.'));
    }

    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(asset.originalName)}"`);
    res.setHeader('X-Content-Sha256', asset.sha256Checksum);
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post('/video/playback-token', authenticate, async (req, res, next) => {
  try {
    const lessonId = typeof req.body?.lessonId === 'string' ? req.body.lessonId : '';
    if (!lessonId) return next(Errors.badRequest('lessonId is required.'));

    const { lesson } = await assertLessonUnlockedForUser(req.user!.id, req.user!.role, lessonId);
    if (!lesson.videoAssetId) {
      return next(Errors.notFound('Lesson has no video asset attached.'));
    }

    const token = jwt.sign(
      {
        sub: req.user!.id,
        lessonId: lesson.id,
        assetId: lesson.videoAssetId,
        type: 'video_playback',
      },
      env.VIDEO_SIGNING_SECRET,
      { expiresIn: '15m' }
    );

    res.json({
      data: {
        token,
        expiresInSeconds: 900,
        streamUrl: `/api/v1/integrations/video/stream/${lesson.videoAssetId}?token=${encodeURIComponent(token)}`,
        hlsManifestUrl: `/api/v1/integrations/video/manifest/${lesson.videoAssetId}.m3u8?token=${encodeURIComponent(token)}`,
      },
    });
  } catch (err) {
    next(err);
  }
});

function verifyVideoPlaybackToken(token: string, expectedAssetId: string): void {
  if (!token) throw Errors.unauthorized('Signed video playback token is required.');
  try {
    const decoded = jwt.verify(token, env.VIDEO_SIGNING_SECRET) as { assetId?: string; type?: string };
    if (decoded.type !== 'video_playback' || decoded.assetId !== expectedAssetId) {
      throw Errors.forbidden('Playback token is invalid for this asset.');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AppError') throw err;
    throw Errors.unauthorized('Video playback token is invalid or expired.');
  }
}

integrationsRouter.get('/video/manifest/:assetId.m3u8', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    verifyVideoPlaybackToken(token, getParam(req.params.assetId, 'assetId'));

    const manifest = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:10',
      '#EXTINF:10.0,',
      `/api/v1/integrations/video/stream/${getParam(req.params.assetId, 'assetId')}?token=${encodeURIComponent(token)}`,
      '#EXT-X-ENDLIST',
    ].join('\n');

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.send(manifest);
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get('/video/stream/:assetId', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    verifyVideoPlaybackToken(token, getParam(req.params.assetId, 'assetId'));

    const db = await getDb();
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, getParam(req.params.assetId, 'assetId')));
    if (!asset) return next(Errors.notFound('Video asset not found.'));

    const filePath = resolveSafeStoragePath(asset.storageKey);
    if (!fs.existsSync(filePath)) return next(Errors.notFound('Video file missing on storage volume.'));

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.header('range');

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', end - start + 1);
      res.setHeader('Content-Type', asset.mimeType || 'video/mp4');
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', fileSize);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', asset.mimeType || 'video/mp4');
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    next(err);
  }
});
