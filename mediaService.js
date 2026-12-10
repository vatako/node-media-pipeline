
const sharp = require('sharp');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');

const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');


function escapeXml(str) {
  return String(str).replace(/[&<>'"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;'
  }[ch]));
}

function createWatermarkSvg(text, width) {
  const safeText = escapeXml(text);
  const svgWidth = Math.max(80, Math.min(width, 400)); 
  const svg = `
    <svg width="${svgWidth}" height="48" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${svgWidth}" height="48" rx="6" fill="rgba(0,0,0,0.45)" />
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
            font-family="Arial, sans-serif" font-size="18" fill="rgba(255,255,255,0.9)">
        ${safeText}
      </text>
    </svg>
  `;
  return Buffer.from(svg);
}

/**
 * Обрабатывает изображение.
 * @param {Buffer} buffer 
 * @param {{ watermarkText?: string, quality?: number }} options
 * @param {string} format 
 */
async function processImage(buffer, options = {}, format) {
  const { watermarkText = '', quality = 80 } = options;


  const q = Math.min(95, Math.max(30, Number(quality) || 80));

 
  const wmText = String(watermarkText).slice(0, 30).trim();

  const id = crypto.randomUUID();
  const thumbPath = path.join(UPLOADS_DIR, `${id}-thumb.webp`);
  const fullPath = path.join(UPLOADS_DIR, `${id}-full.webp`);


  let meta;
  try {
    meta = await sharp(buffer).rotate().metadata();
  } catch (err) {
    const e = new Error('Файл повреждён или не является изображением');
    e.status = 400;
    throw e;
  }

  if (!meta.width || !meta.height) {
    const e = new Error('Не удалось определить размеры изображения');
    e.status = 400;
    throw e;
  }


  await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'cover' })
    .webp({ quality: 75 })
    .toFile(thumbPath);

  let fullPipeline = sharp(buffer)
    .rotate()
    .resize({ width: 1200, withoutEnlargement: true });

  if (wmText.length > 0) {

    const targetWidth = Math.min(meta.width, 1200);
    const targetHeight = Math.round(meta.height * (targetWidth / meta.width));

    const svgWidth = Math.min(targetWidth, 400);
    const svgHeight = 48;
    if (svgWidth <= targetWidth && svgHeight <= targetHeight) {
      const svgBuf = createWatermarkSvg(wmText, svgWidth);
      fullPipeline = fullPipeline.composite([
        { input: svgBuf, gravity: 'southeast' }
      ]);
    }
  }

  await fullPipeline.webp({ quality: q }).toFile(fullPath);


  const thumbStat = await fs.stat(thumbPath);
  const fullStat = await fs.stat(fullPath);

  const originalSize = buffer.length;
  const finalSize = fullStat.size;
  const compressionPercent = originalSize > 0
    ? Math.round((1 - finalSize / originalSize) * 1000) / 10
    : 0;

  const fullMeta = await sharp(fullPath).metadata();

  return {
    id,
    originalFormat: format,
    originalSize,
    finalSize,
    compressionPercent,
    width: fullMeta.width,
    height: fullMeta.height,
    thumbUrl: `/uploads/${id}-thumb.webp`,
    fullUrl: `/uploads/${id}-full.webp`
  };
}

module.exports = { processImage, createWatermarkSvg, escapeXml };