import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 画像最適化
  images: {
    // 最適化した画像を Vercel・next start がキャッシュする最短の時間（秒）= 1 日。
    // avatars の署名URLは全員で共有し、1 日の有効期限の間は同じ URL になる（/api/storage/avatar-urls、ADR-0107）。
    // 古い写真（Cache-Control: max-age=3600 で保存されたもの）も、署名URLの有効期間中はキャッシュから返す。
    // 同じ URL のまま中身が変わる画像は置かない（写真・チームのロゴ / バナーは差し替えのたびに ?t= を変える。
    // 連絡・予定・商品の画像・アルバム・スコアブックはアップロードごとに別のパス）
    minimumCacheTTL: 86400,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        // private バケット（albums / avatars / scorebooks）の署名URL
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/sign/**",
      },
    ],
  },

  // セキュリティヘッダー
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-XSS-Protection", value: "1; mode=block" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
    {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
      ],
    },
  ],
};

export default nextConfig;
