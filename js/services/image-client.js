import { MAX_IMAGE_COUNT, MAX_IMAGE_BYTES, MAX_SOURCE_BYTES, utf8Bytes, validateImages } from './image-policy.js';

export function resizeDataUrl(dataUrl, maxSize = 360, quality = 0.62) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (!image.width || !image.height || image.width * image.height > 40000000) { reject(new Error('圖片尺寸過大，請先縮小圖片')); return; }
      const scale = Math.min(maxSize / image.width, maxSize / image.height, 1);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) { reject(new Error('瀏覽器無法處理圖片，請更換瀏覽器後再試')); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    image.onerror = () => reject(new Error('無法讀取圖片，請選擇 JPG、PNG 或 WebP'));
    image.src = dataUrl;
  });
}
export async function fitImage(dataUrl, byteLimit = MAX_IMAGE_BYTES) {
  for (const [size, quality] of [[720, 0.68], [600, 0.6], [480, 0.52], [360, 0.46]]) {
    const result = await resizeDataUrl(dataUrl, size, quality);
    if (utf8Bytes(result) <= byteLimit) return result;
  }
  throw new Error('圖片壓縮後仍過大，請選擇較小的圖片');
}
export async function uploadProductImage(file) {
  if (!file?.size) return '';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('請選擇 JPG、PNG 或 WebP 圖片');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('原始圖片不可超過 10 MB，請先縮小後再上傳');
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('圖片讀取失敗')); reader.readAsDataURL(file);
  });
  return fitImage(data);
}
export async function uploadProductImages(files) {
  const chosen = [...files].filter(file => file?.size);
  if (chosen.length > MAX_IMAGE_COUNT) throw new Error(`每個商品最多上傳 ${MAX_IMAGE_COUNT} 張圖片`);
  const images = [];
  // Decode serially to avoid retaining several full-size images in mobile memory.
  for (const file of chosen) images.push(await uploadProductImage(file));
  return validateImages(images);
}
