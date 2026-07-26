import * as esbuild from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

const outdir = "dist";
rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

await esbuild.build({
  entryPoints: {
    background: "src/background.ts",
    "content-script": "src/content-script.ts",
    inject: "src/inject.ts",
    popup: "src/popup.ts",
  },
  bundle: true,
  outdir,
  format: "iife",
  target: "es2022",
  platform: "browser",
  sourcemap: true,
  logLevel: "info",
});

cpSync("manifest.json", `${outdir}/manifest.json`);
cpSync("popup.html", `${outdir}/popup.html`);
cpSync("popup.css", `${outdir}/popup.css`);
cpSync("icons", `${outdir}/icons`, { recursive: true });

console.log(`\nBundled extension written to ${outdir}/ — load it via chrome://extensions -> "Load unpacked".`);
