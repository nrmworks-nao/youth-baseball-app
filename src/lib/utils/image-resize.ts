const MAX_DIMENSION = 2048;

/** Canvas経由で画像を再描画しEXIFメタデータ（位置情報等）を削除する */
export async function stripExif(file: File): Promise<Blob> {
  // HEIC/HEIFはCanvas変換が困難なためそのまま返す
  if (file.type === "image/heic" || file.type === "image/heif") {
    return file;
  }

  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      const { width, height } = img;
      // リサイズが必要な場合は長辺2048pxに収める
      const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
      const newWidth = Math.round(width * scale);
      const newHeight = Math.round(height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = newWidth;
      canvas.height = newHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, newWidth, newHeight);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Canvas toBlob failed"));
        },
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(img.src);
      reject(new Error("Image load failed"));
    };
    img.src = URL.createObjectURL(file);
  });
}
