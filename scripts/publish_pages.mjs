// 完成品を、GitHub Pages が配信する gh-pages ブランチへ送る（ソースは main ブランチで、別に push する）。
// 使い方: pnpm pages            （コミットメッセージを指定する場合: pnpm pages "メッセージ"）
import { execFileSync, execSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = "https://github.com/strayedwave/vectortools.git";
const BRANCH = "gh-pages";
const BASE = "/vectortools/";
// 公開されるコミットには、GitHub の非公開用アドレスを使う。
const NAME = "strayedwave";
const EMAIL = "25120285+strayedwave@users.noreply.github.com";

const root = fileURLToPath(new URL("..", import.meta.url));
const run = (command) => execSync(command, { cwd: root, stdio: "inherit" });

run("node scripts/build_licenses.mjs");
run("pnpm check");
run("pnpm test");

const work = mkdtempSync(join(tmpdir(), "vectortools-pages-"));
const output = join(work, "build");
const site = join(work, "site");
try {
  run(`pnpm exec vite build --base=${BASE} --outDir "${output}" --emptyOutDir`);

  execFileSync("git", ["clone", "--branch", BRANCH, "--single-branch", REPOSITORY, site], { stdio: "inherit" });
  const git = (...args) => execFileSync("git", args, { cwd: site, encoding: "utf8" });
  git("config", "user.name", NAME);
  git("config", "user.email", EMAIL);
  git("config", "core.autocrlf", "false");
  for (const name of readdirSync(site)) {
    if (name !== ".git") rmSync(join(site, name), { recursive: true, force: true });
  }
  cpSync(output, site, { recursive: true });
  // Jekyll の処理を通さず、ファイルをそのまま配信する。
  writeFileSync(join(site, ".nojekyll"), "");

  git("add", "-A");
  if (git("status", "--porcelain").trim()) {
    git("commit", "-m", process.argv[2] ?? "Publish site");
    execFileSync("git", ["push", "origin", BRANCH], { cwd: site, stdio: "inherit" });
    console.log("公開用ブランチへ送りました。反映には 1〜2 分かかります。");
  } else {
    console.log("公開中の内容から、変更はありません。");
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
