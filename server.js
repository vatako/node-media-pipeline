
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');

const { detectImageFormat } = require('./utils/magicBytes');
const { processImage } = require('./services/mediaService');

const app = express();
const PORT = process.env.PORT || 3000;

const UPLOADS_DIR = path.join(__dirname, 'uploads');
const MANIFEST_PATH = path.join(UPLOADS_DIR, 'manifest.json');


if (!fsSync.existsSync(UPLOADS_DIR)) {
  fsSync.mkdirSync(UPLOADS_DIR, { recursive: true });
}


const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 МБ
    files: 1
  }
});


app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));


async function readManifest() {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeManifest(list) {
  await fs.writeFile(MANIFEST_PATH, JSON.stringify(list, null, 2), 'utf8');
}


app.post('/api/images', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не передан (поле "image")' });
    }

    
    const format = detectImageFormat(req.file.buffer);
    if (!format) {
      return res.status(400).json({
        error: 'Файл не является допустимым изображением (JPEG/PNG/WebP)'
      });
    }

   
    const watermarkText = req.body.watermark || '';
    const quality = req.body.quality;

    const meta = await processImage(req.file.buffer, { watermarkText, quality }, format);

    
    const manifest = await readManifest();
    const record = {
      ...meta,
      watermarkText: String(watermarkText).slice(0, 30),
      createdAt: new Date().toISOString()
    };
    manifest.unshift(record);
    await writeManifest(manifest);

    return res.status(201).json(record);
  } catch (err) {
    next(err);
  }
});

app.get('/api/images', async (req, res, next) => {
  try {
    const manifest = await readManifest();
    res.json(manifest);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/images/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const manifest = await readManifest();
    const idx = manifest.findIndex((item) => item.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Изображение не найдено' });
    }

    const item = manifest[idx];
    const thumbPath = path.join(UPLOADS_DIR, `${id}-thumb.webp`);
    const fullPath = path.join(UPLOADS_DIR, `${id}-full.webp`);

    await fs.unlink(thumbPath).catch(() => {});
    await fs.unlink(fullPath).catch(() => {});

    manifest.splice(idx, 1);
    await writeManifest(manifest);

    res.json({ ok: true, deleted: item });
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Файл превышает лимит 5 МБ' });
    }
    return res.status(400).json({ error: 'Ошибка загрузки: ' + err.code });
  }
  if (err && err.status === 400) {
    return res.status(400).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});