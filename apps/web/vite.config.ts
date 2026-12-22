import { defineConfig } from "vite";

// Relative paths, so the built folder works from any static host or sub-path.
export default defineConfig({ base: "./", build: { target: "es2022" }, server: { fs: { allow: ["../.."] } } });
