import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8")) as {
  version: string;
};

export default defineConfig({
  plugins: [react()],
  // Le code de l'interface PC est partagé tel quel (client API, types, utilitaires).
  resolve: {
    alias: { "@shared": fileURLToPath(new URL("../frontend/src", import.meta.url)) },
    // Le code partagé de ../frontend prend React ici : frontend/node_modules n'existe pas en CI.
    dedupe: ["react", "react-dom"],
  },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: "es" },
  build: { target: "es2022" },
});
