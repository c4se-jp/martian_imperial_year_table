import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: { imperial_calendar: resolve(import.meta.dirname, "../packages/imperial_calendar/src/index.ts") },
  },
  build: {
    target: "es2020",
    outDir: process.env.MARTIAN_BUNDLE_DIR ?? resolve(import.meta.dirname, "MartianImperialCalendar/Resources"),
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, "bridge.ts"),
      name: "MartianCalendarBundle",
      formats: ["iife"],
      fileName: () => "calendar-bridge.js",
    },
  },
});
