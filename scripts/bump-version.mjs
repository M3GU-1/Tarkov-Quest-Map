#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const rawArg = (process.argv[2] || "").trim().replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(rawArg)) {
  console.error("Usage: node scripts/bump-version.mjs <semver>  (e.g. 0.2.1 or v0.2.1)");
  process.exit(1);
}

const nextVersion = rawArg;

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

const tauriConfPath = path.join(root, "src-tauri", "tauri.conf.json");
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
tauriConf.version = nextVersion;
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, "utf8");

const cargoPath = path.join(root, "src-tauri", "Cargo.toml");
const cargoSrc = fs.readFileSync(cargoPath, "utf8");
const cargoNext = cargoSrc.replace(
  /(\[package\][\s\S]*?^version\s*=\s*)"[^"]+"/m,
  `$1"${nextVersion}"`,
);
if (cargoNext === cargoSrc && !cargoSrc.includes(`version = "${nextVersion}"`)) {
  console.error("Failed to update version in src-tauri/Cargo.toml");
  process.exit(1);
}
fs.writeFileSync(cargoPath, cargoNext, "utf8");

const updaterPath = path.join(root, "src", "lib", "updater.ts");
if (fs.existsSync(updaterPath)) {
  const updaterSrc = fs.readFileSync(updaterPath, "utf8");
  const updaterNext = updaterSrc.replace(
    /export const APP_VERSION_FALLBACK = "[^"]+";/,
    `export const APP_VERSION_FALLBACK = "${nextVersion}";`,
  );
  fs.writeFileSync(updaterPath, updaterNext, "utf8");
}

console.log(`Updated app version to ${nextVersion}:`);
console.log("  - package.json");
console.log("  - src-tauri/tauri.conf.json");
console.log("  - src-tauri/Cargo.toml");
console.log("  - src/lib/updater.ts");
console.log("");
console.log("Next release commands:");
console.log(`  git add -A && git commit -m "Release v${nextVersion}"`);
console.log(`  git tag v${nextVersion}`);
console.log(`  git push origin main --tags`);
