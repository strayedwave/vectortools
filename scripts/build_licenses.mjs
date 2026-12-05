// 公開物に同梱するライセンス一覧（public/THIRD_PARTY_LICENSES.txt）を作る。
// npm の部品は node_modules の原文を使い、原文を持たないパッケージと、コードに取り込んだものは、ここで補う。
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, "utf8").replaceAll("\r\n", "\n").trim();

const mit = read("vendor/tsumiki/LICENSE").split("\n").slice(4).join("\n");
const mitFor = (holder) => `MIT License\n\n${holder}\n\n${mit.trim()}`;

/** npm パッケージにライセンスの原文がないもの */
const MISSING = {
  "solid-js": read("scripts/licenses/solid.txt"),
  "@solidjs/web": read("scripts/licenses/solid.txt"),
  fontkit: read("scripts/licenses/fontkit.txt"),
  dfa: mitFor("Copyright (c) Devon Govett"),
  brotli: `${mitFor("Copyright (c) Devon Govett")}

The Brotli decoder (dec/) is:
Copyright 2013 Google Inc. All Rights Reserved.
Licensed under the Apache License, Version 2.0 (full text under @swc/helpers in this file,
or http://www.apache.org/licenses/LICENSE-2.0).`,
};

const packages = Object.values(
  JSON.parse(execSync("pnpm licenses list --prod --json", { cwd: root, encoding: "utf8" })),
).flat().sort((a, b) => a.name.localeCompare(b.name));

const entries = packages.map(({ name, versions, license, paths }) => {
  const files = readdirSync(paths[0]).filter((file) => /^(licen[sc]e|copying|notice)/i.test(file)).sort();
  const text = files.length
    ? files.map((file) => readFileSync(`${paths[0]}/${file}`, "utf8").replaceAll("\r\n", "\n").trim()).join("\n\n")
    : MISSING[name];
  if (!text) throw new Error(`${name} のライセンス原文がありません。MISSING に追加してください。`);
  return [`${name} ${versions.join(", ")} (${license})`, text];
});

entries.push(
  ["Tsumiki (UI components)", read("vendor/tsumiki/LICENSE")],
  ["Lucide (icon shapes)", read("scripts/licenses/lucide.txt")],
  ["webgl-noise (2D simplex noise shader)", read("scripts/licenses/webgl-noise.txt")],
  ["Hash without Sine (shader hash functions), by Dave Hoskins", mitFor("Copyright (c) 2014 David Hoskins")],
  ["Unicode data (used through fontkit and its dependencies)", read("scripts/licenses/unicode.txt")],
);

const header = `Third-party software included in this site.
Fonts are licensed under the SIL Open Font License 1.1: see fonts/OFL.txt (Libre Caslon Condensed),
fonts/Geist-OFL.txt and fonts/NotoSansJP-OFL.txt.`;
const rule = "=".repeat(78);

writeFileSync(
  `${root}public/THIRD_PARTY_LICENSES.txt`,
  `${header}\n\n${entries.map(([title, text]) => `${rule}\n${title}\n${rule}\n\n${text}\n`).join("\n")}`,
);
console.log(`public/THIRD_PARTY_LICENSES.txt: ${entries.length} entries`);
