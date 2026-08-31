"use client";

import { useEffect, useMemo, useState } from "react";
import ReactCrop, { centerCrop, makeAspectCrop, type Crop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Button } from "@/components/ui/button";

/**
 * 画像アップロード前のクロッピングUI（react-image-crop 使用）
 *
 * 選択された画像ファイルをプレビュー表示し、ドラッグで範囲選択 →
 * 「確定」で Canvas によりトリミングした File を onCrop に返す。
 * クロップはクライアントサイドで行い、サーバーには切り取り後の画像のみ送る
 * （Canvas 再描画のため EXIF メタデータも除去される）。
 *
 * 注意: HEIC/HEIF はブラウザの <img> で描画できないため呼び出し側で
 * クロップをスキップすること（stripExif のパススルーと同じ扱い）。
 */
export function ImageCropper({
  imageFile,
  aspectRatio,
  onCrop,
  onCancel,
}: {
  /** クロップ対象の画像ファイル */
  imageFile: File;
  /** アスペクト比（1 = 正方形、3 = 3:1 の横長バナー等） */
  aspectRatio: number;
  /** 確定時にトリミング後の File を受け取る */
  onCrop: (file: File) => void;
  onCancel: () => void;
}) {
  // % 単位で保持し、確定時に元画像の実寸（naturalWidth/Height）へ換算する
  // （表示サイズとの scale 計算を挟まないため、レスポンシブでも精度が落ちない）
  const [crop, setCrop] = useState<Crop | null>(null);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const objectUrl = useMemo(() => URL.createObjectURL(imageFile), [imageFile]);
  useEffect(() => {
    return () => URL.revokeObjectURL(objectUrl);
  }, [objectUrl]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget;
    setImageEl(e.currentTarget);
    // 初期選択範囲: アスペクト比を保って中央に最大 90% 幅
    setCrop(
      centerCrop(
        makeAspectCrop({ unit: "%", width: 90 }, aspectRatio, width, height),
        width,
        height
      )
    );
  };

  const handleConfirm = async () => {
    if (!crop || !imageEl) return;
    setIsProcessing(true);
    setError(null);
    try {
      const { naturalWidth, naturalHeight } = imageEl;
      // % クロップを元画像の実寸に換算
      const sx = (crop.x / 100) * naturalWidth;
      const sy = (crop.y / 100) * naturalHeight;
      const sw = (crop.width / 100) * naturalWidth;
      const sh = (crop.height / 100) * naturalHeight;
      if (sw < 1 || sh < 1) {
        setError("切り抜き範囲が小さすぎます");
        setIsProcessing(false);
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(sw);
      canvas.height = Math.round(sh);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas の初期化に失敗しました");
      ctx.drawImage(imageEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      // PNG は透過を保持（ロゴ用途）、それ以外は JPEG に変換
      const isPng = imageFile.type === "image/png";
      const outputType = isPng ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("画像の生成に失敗しました"))),
          outputType,
          isPng ? undefined : 0.9
        );
      });

      // 元ファイル名の拡張子を出力形式に合わせて差し替える
      const baseName = imageFile.name.replace(/\.[^.]+$/, "") || "image";
      const file = new File([blob], `${baseName}.${isPng ? "png" : "jpg"}`, {
        type: outputType,
      });
      onCrop(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "切り抜きに失敗しました");
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      {/* PC（lg以上）ではモーダルを広げて画像を大きく表示する（スマホは従来どおり） */}
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white p-4 lg:max-w-2xl lg:p-6">
        <h2 className="mb-3 text-base font-bold text-gray-900">画像を切り抜き</h2>

        <div className="min-h-0 flex-1 overflow-auto">
          <div className="flex justify-center">
            <ReactCrop
              crop={crop ?? undefined}
              onChange={(_, percentCrop) => setCrop(percentCrop)}
              aspect={aspectRatio}
              keepSelection
            >
              {/* ReactCrop は子に素の img を要求する（next/image は不可） */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={objectUrl}
                alt="切り抜きプレビュー"
                onLoad={handleImageLoad}
                onError={() =>
                  setError("画像を表示できません（対応していない形式の可能性があります）")
                }
                className="max-h-[60vh] w-auto max-w-full"
              />
            </ReactCrop>
          </div>
        </div>

        <p className="mt-2 text-xs text-gray-500">
          ドラッグで範囲を選択してください
        </p>
        {error && <p className="mt-1 text-sm text-red-600">{error}</p>}

        <div className="mt-3 flex gap-3">
          <Button
            variant="outline"
            className="flex-1"
            onClick={onCancel}
            disabled={isProcessing}
          >
            キャンセル
          </Button>
          <Button
            className="flex-1"
            onClick={handleConfirm}
            disabled={!crop || !imageEl || isProcessing}
          >
            {isProcessing ? "処理中..." : "確定"}
          </Button>
        </div>
      </div>
    </div>
  );
}
