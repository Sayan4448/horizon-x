// Publie une nouvelle version : met le numéro à jour partout, commite, crée le tag et pousse.
// GitHub Actions construit alors l'installateur signé et la release lue par la mise à jour automatique.
// Usage : npm run release -- 1.0.1
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("Usage : npm run release -- X.Y.Z");
  process.exit(1);
}

const git = (...args) => execFileSync("git", args, { stdio: "inherit" });
const status = execFileSync("git", ["status", "--porcelain"]).toString().trim();
if (status) {
  console.error("Des modifications ne sont pas commitées : commitez-les d'abord.\n" + status);
  process.exit(1);
}

const json = (file, edit) => {
  const data = JSON.parse(readFileSync(file, "utf8"));
  edit(data);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
};
json("package.json", (p) => (p.version = version));
json("src-tauri/tauri.conf.json", (c) => (c.version = version));
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").replace(/^version = ".*"$/m, `version = "${version}"`);
writeFileSync("src-tauri/Cargo.toml", cargo);
// Cargo.lock suit la version du paquet.
execFileSync("cargo", ["update", "-p", "horizon-x", "--offline"], { cwd: "src-tauri", stdio: "inherit" });

git("add", "package.json", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock");
git("commit", "-m", `Version ${version}`);
git("tag", `v${version}`);
git("push", "origin", "HEAD", `v${version}`);
console.log(`\nv${version} poussée : la release se construit sur GitHub Actions (~10 min).`);
