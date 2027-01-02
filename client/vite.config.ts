import { defineConfig, type Plugin } from "vite";

/** After minifying, lines are left only in shaders and markup, where the spaces they start with mean nothing. */
const withoutIndents: Plugin = {
  name: "without-indents",
  generateBundle: {
    order: "post",
    handler(_, bundle) {
      for (const file of Object.values(bundle)) if (file.type === "chunk") file.code = file.code.replace(/\n\s+/g, "\n");
    },
  },
};

export default defineConfig({
  plugins: [withoutIndents],
  build: { target: "es2022", assetsInlineLimit: 0 },
  server: {
    fs: { allow: [".."] },
    proxy: { "/ws": { target: "ws://127.0.0.1:8080", ws: true }, "/api": "http://127.0.0.1:8080" },
  },
});
