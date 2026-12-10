import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  // .tsx のコンポーネントをテストから読み込めるようにする（tsconfig は jsx: preserve のため、
  // 指定しないと旧方式の変換になり「React is not defined」になる）
  esbuild: {
    jsx: "automatic",
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
