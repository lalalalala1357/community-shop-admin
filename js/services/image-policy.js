// Leave headroom below Firestore's 1 MiB document limit for metadata and names.
export const MAX_IMAGE_COUNT = 4;
export const MAX_IMAGE_BYTES = 180000;
export const MAX_IMAGE_DOCUMENT_BYTES = 850000;
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
export function utf8Bytes(value) { return new TextEncoder().encode(value).length; }
export function safeImageUrl(value) {
  return typeof value === 'string' && (value === '' || /^https:\/\/[^\s<>"']+$/i.test(value) || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value));
}
export function validateImages(imageUrls) {
  if (!Array.isArray(imageUrls) || imageUrls.length > MAX_IMAGE_COUNT) throw new Error(`每個商品最多上傳 ${MAX_IMAGE_COUNT} 張圖片`);
  for (const image of imageUrls) {
    if (!safeImageUrl(image)) throw new Error('圖片需為 JPG、PNG、WebP 或有效的 HTTPS 圖片網址');
    if (utf8Bytes(image) > MAX_IMAGE_BYTES) throw new Error('圖片過大，請縮小尺寸後再試');
  }
  if (utf8Bytes(JSON.stringify({ imageUrls })) > MAX_IMAGE_DOCUMENT_BYTES) throw new Error('圖片總容量過大，請減少張數後再試');
  return imageUrls;
}
