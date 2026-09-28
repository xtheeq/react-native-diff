/**
 * Language resolution (GUIDE §10.3).
 *
 * Maps a file path/name to a Shiki language id from `@shikijs/langs`. The
 * lookup is a curated allowlist — hosts statically import only the grammars
 * they want to ship, so the library never imports grammars itself. Unknown
 * files resolve to `'text'` (plain), and callers skip tokenization entirely
 * for `'text'`.
 */

/** Curated extension → Shiki language id map (mirrors `@shikijs/langs` ids). */
export const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  "1c": "1c",
  as: "actionscript-3",
  ada: "ada",
  adoc: "asciidoc",
  asciidoc: "asciidoc",
  astro: "astro",
  awk: "awk",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  bat: "bat",
  cmd: "bat",
  c: "c",
  h: "c",
  cs: "csharp",
  cpp: "cpp",
  hpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hh: "cpp",
  cmake: "cmake",
  cob: "cobol",
  coffee: "coffeescript",
  clash: "clash",
  css: "css",
  csv: "csv",
  cue: "cue",
  d: "d",
  dart: "dart",
  diff: "diff",
  patch: "diff",
  Dockerfile: "dockerfile",
  dockerfile: "dockerfile",
  elm: "elm",
  erb: "erb",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  hrl: "erlang",
  fs: "fsharp",
  go: "go",
  graphql: "graphql",
  gql: "graphql",
  groovy: "groovy",
  haml: "haml",
  hbs: "handlebars",
  hs: "haskell",
  hcl: "hcl",
  hjson: "hjson",
  html: "html",
  htm: "html",
  http: "http",
  java: "java",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  json5: "json5",
  jsonc: "jsonc",
  jsonl: "jsonl",
  jsx: "jsx",
  kt: "kotlin",
  kts: "kotlin",
  lean: "lean",
  less: "less",
  lua: "lua",
  Makefile: "makefile",
  md: "markdown",
  markdown: "markdown",
  mdx: "mdx",
  nix: "nix",
  pas: "pascal",
  php: "php",
  pl: "perl",
  pm: "perl",
  ps1: "powershell",
  prisma: "prisma",
  proto: "protobuf",
  py: "python",
  pyw: "python",
  pyi: "python",
  qml: "qml",
  r: "r",
  rb: "ruby",
  rs: "rust",
  scss: "scss",
  scala: "scala",
  sc: "scala",
  sol: "solidity",
  sql: "sql",
  styl: "stylus",
  svelte: "svelte",
  swift: "swift",
  tf: "terraform",
  toml: "toml",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  twig: "twig",
  vala: "vala",
  vb: "vb",
  vue: "vue",
  wasm: "wasm",
  wgsl: "wgsl",
  xml: "xml",
  xsl: "xml",
  yaml: "yaml",
  yml: "yaml",
  zig: "zig",
};

/** Special filenames without an extension. */
const SPECIAL_FILENAMES: Record<string, string> = {
  Dockerfile: "dockerfile",
  Makefile: "makefile",
  "CMakeLists.txt": "cmake",
  ".gitignore": "gitignore",
  ".env": "dotenv",
  Gemfile: "ruby",
  Rakefile: "ruby",
  Vagrantfile: "ruby",
};

/** Resolves a file name/path to a Shiki language id (defaulting to text). */
export function getFiletypeFromFileName(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? "";
  if (base === "") {
    return "text";
  }
  if (EXTENSION_TO_LANGUAGE[base] != null) {
    return EXTENSION_TO_LANGUAGE[base];
  }
  if (SPECIAL_FILENAMES[base] != null) {
    return SPECIAL_FILENAMES[base];
  }
  // Compound extensions first (e.g., .blade.php, .component.ts).
  const compound = base.match(/\.([^.]+\.[^.]+)$/)?.[1];
  if (compound != null && EXTENSION_TO_LANGUAGE[compound] != null) {
    return EXTENSION_TO_LANGUAGE[compound];
  }
  const simple = base.match(/\.([^.]+)$/)?.[1];
  if (simple != null && EXTENSION_TO_LANGUAGE[simple] != null) {
    return EXTENSION_TO_LANGUAGE[simple];
  }
  return "text";
}

/** True when the language id is the plain-text fallback. */
export function isPlainLanguage(language: string): boolean {
  return language === "text";
}

/** The model fields language resolution reads. */
export interface DiffLanguageSource {
  /** New-file name/path. */
  name: string;
  /** Previous name/path, when the file was renamed or moved. */
  prevName?: string;
  /** Explicit language set on the model (`parseDiffFromFile`). */
  lang?: string;
}

/** One Shiki language id per diff side. */
export interface DiffLanguages {
  /** Language for the deletion (old) side. */
  deletions: string;
  /** Language for the addition (new) side. */
  additions: string;
}

/**
 * Resolves the highlighting language per side.
 *
 * An explicit language — the view's `languageOverride` or the model's `lang` —
 * applies to both sides. Otherwise each side resolves from its own filename, so
 * a rename across extensions (`foo.js` → `bar.ts`) highlights the old side with
 * the old grammar. Mirrors the reference's `getDiffLanguages`.
 */
export function resolveDiffLanguages(source: DiffLanguageSource, override?: string): DiffLanguages {
  const explicit = override ?? source.lang;
  if (explicit != null && explicit !== "") {
    return { deletions: explicit, additions: explicit };
  }
  return {
    deletions: getFiletypeFromFileName(source.prevName ?? source.name),
    additions: getFiletypeFromFileName(source.name),
  };
}
