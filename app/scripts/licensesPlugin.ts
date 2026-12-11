/**
 * A Vite plugin that makes the app's "Open-source licenses" page, licenses.html, which the footer
 * links to. The licenses of the software the app includes (React, HiGHS, zxing-cpp and others)
 * ask for their notices to come with every copy of it, and each copy of the app is one. The page
 * has, in this order:
 *   - the app's own license (LICENSE, at the top of the repository);
 *   - the license files of the packages the app needs to run: package.json's dependencies and
 *     theirs, as installed in node_modules (except type definitions, @types/*, which aren't
 *     shipped). Packages with the same license text share a section;
 *   - the licenses of code compiled into those packages' WebAssembly files that the packages don't
 *     include, kept in licenses/ (COMPILED_IN, below; licenses/README.md explains them).
 * A package without a license file stops the build, so that no new dependency is left out.
 * `npm run dev` serves the page at the same address as the built app.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { EARLY_THEME } from "../src/theme.ts";

const FILE = "licenses.html";
const APP = fileURLToPath(new URL("../", import.meta.url));
const REPOSITORY = "https://github.com/swordsgnat/keto_optimizer";

/** Code compiled into the WebAssembly file of a package in `in`, listed when one of those is. */
const COMPILED_IN = [
  {
    name: "zxing-cpp", url: "https://github.com/zxing-cpp/zxing-cpp", file: "zxing-wasm-cpp.txt", in: ["zxing-wasm"],
    about: "Reads barcodes in browsers that can't read them themselves. It's compiled, with zxing-wasm's C++ bindings, "
           + "into zxing-wasm's barcode reader.",
  },
  {
    name: "Emscripten", url: "https://emscripten.org", file: "emscripten.txt", in: ["highs", "zxing-wasm"],
    about: "Its runtime is part of the WebAssembly files of highs and zxing-wasm, and of the code that loads them.",
  },
  {
    name: "musl", url: "https://musl.libc.org", file: "musl.txt", in: ["highs", "zxing-wasm"],
    about: "A C library, which Emscripten compiles into the same files.",
  },
];

/** The plugin: the page is made for each build, and for each request to the development server. */
export function licenses(): Plugin {
  return {
    name: "keto-balance-licenses",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== `/${FILE}`) return next();
        try {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(licensesPage());
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle() {
      try {
        this.emitFile({ type: "asset", fileName: FILE, source: licensesPage() });
      } catch (error) {
        this.error(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

interface PackageJson {
  name: string;
  version: string;
  homepage?: string;
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
}

/** An installed package the app needs to run. */
interface Package {
  name: string;
  version: string;
  url: string;
  license: string;   // its license file(s)
}

/** The page, as HTML. */
export function licensesPage(): string {
  const packages = runtimePackages();
  // Packages whose license text is the same (React's three, for example) share a section.
  const groups = new Map<string, Package[]>();
  for (const item of packages) groups.set(clean(item.license), [...(groups.get(clean(item.license)) ?? []), item]);
  const names = new Set(packages.map((item) => item.name));
  const compiledIn = COMPILED_IN.filter((item) => item.in.some((name) => names.has(name)));

  const sections = [
    section("Keto Balance", `Its code: ${link(REPOSITORY, REPOSITORY.replace("https://", ""))}`,
            readFileSync(path.join(APP, "..", "LICENSE"), "utf8")),
    ...[...groups].map(([license, group]) => section(
      andList(group.map((item) => escape(item.name))),
      group.map((item) => `${link(item.url, item.name)} ${escape(item.version)}`).join(" · "),
      license)),
    ...compiledIn.map((item) => section(escape(item.name), `${escape(item.about)} ${link(item.url, item.url.replace("https://", ""))}`,
                                        readFileSync(path.join(APP, "licenses", item.file), "utf8"))),
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open-source licenses · Keto Balance</title>
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<script>${EARLY_THEME}</script>
<style>
  /* The app's colors and font (src/ui/styles.css). */
  :root { color-scheme: dark; --bg: #141816; --card: #1e2421; --text: #e8ece9; --line: #36403b; --accent: #5cc3a3;
          font: 16px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
  :root[data-theme="light"] { color-scheme: light; --bg: #f5f4ef; --card: #ffffff; --text: #1d2321; --line: #d9dcd6;
                              --accent: #1d6b57; }
  body { margin: 0; }
  main { max-width: 48rem; margin: 0 auto; padding: 1rem 1rem 3rem; }
  a { color: var(--accent); }
  h1 { font-size: 1.6rem; }
  h2 { font-size: 1.2rem; margin: 2.5rem 0 0.5rem; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.8rem; line-height: 1.4; padding: 0.75rem;
        background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
</style>
</head>
<body>
<main>
<h1>Open-source licenses</h1>
<p><a href="./">Keto Balance</a> is by Tanner Lindsay and Nathaniel Cope, under the MIT License, below. It includes the
open-source software after it, whose licenses ask for these notices to come with it.</p>
${sections.join("\n")}
</main>
</body>
</html>
`;
}

/** The packages the app needs to run (package.json's dependencies, and theirs), by name. */
function runtimePackages(): Package[] {
  const found = new Map<string, Package>();   // by folder, in case two versions of one are installed
  const visit = (name: string, from: string) => {
    if (name.startsWith("@types/")) return;
    const dir = packageFolder(name, from);
    if (found.has(dir)) return;
    const json = readJson(path.join(dir, "package.json"));
    found.set(dir, { name, version: json.version, url: homepage(json), license: licenseText(dir, name) });
    for (const dependency of Object.keys(json.dependencies ?? {})) visit(dependency, dir);
  };
  for (const name of Object.keys(readJson(path.join(APP, "package.json")).dependencies ?? {})) visit(name, APP);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Where a package is installed, found as Node.js finds it: in node_modules here, or further up. */
function packageFolder(name: string, from: string): string {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name);
    if (existsSync(path.join(candidate, "package.json"))) return candidate;
    if (path.dirname(dir) === dir) throw new Error(`licenses: the package ${name} isn't installed (run npm install)`);
  }
}

/** A package's license files (LICENSE, LICENSE.md, COPYING, NOTICE and the like), one after another. */
function licenseText(dir: string, name: string): string {
  const files = readdirSync(dir).filter((file) => /^(licen[cs]e|copying|notice)([-._][\w-]+)?(\.(md|txt))?$/i.test(file)).sort();
  if (files.length === 0) {
    throw new Error(`licenses: ${name} has no license file. Copy its license into licenses/ and list it in `
                    + "scripts/licensesPlugin.ts.");
  }
  return files.map((file) => clean(readFileSync(path.join(dir, file), "utf8"))).join("\n\n");
}

/** A package's website: its homepage, else its repository, else its page on npm. */
function homepage(json: PackageJson): string {
  const repository = typeof json.repository === "string" ? json.repository : json.repository?.url;
  for (const url of [json.homepage, repository?.replace(/^git\+/, "").replace(/\.git$/, "")]) {
    if (url?.startsWith("https://")) return url;
  }
  return `https://www.npmjs.com/package/${json.name}`;
}

const readJson = (file: string): PackageJson => JSON.parse(readFileSync(file, "utf8"));
/**
 * Text with the same line endings everywhere (Windows checkouts have \r\n), without a byte order
 * mark or blank lines around it. The first line keeps its indent (the Apache License's title is centered).
 */
const clean = (text: string) => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd();
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (url: string, text: string) => `<a href="${escape(url)}">${escape(text)}</a>`;
/** "a", "a and b", "a, b and c". */
const andList = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
/** A section: a heading (HTML), a line about it (HTML), and the license text (plain text). */
const section = (heading: string, about: string, license: string) =>
  `<section>\n<h2>${heading}</h2>\n<p>${about}</p>\n<pre>${escape(clean(license))}</pre>\n</section>`;
