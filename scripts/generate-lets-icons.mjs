import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(root, "icons", "ui");
const iconSetPath = path.join(root, "node_modules", "@iconify-json", "lets-icons", "icons.json");

// Keep the public data-icon API stable while sourcing every glyph from Lets Icons.
const iconSources = {
  add: "add-ring-light",
  back: "arrow-left-light",
  cancel: "cancel-light",
  chevronDown: "expand-down-light",
  check: "done-light",
  close: "close-round-light",
  convention: "file-dock-light",
  download: "download-light",
  edit: "edit-light",
  error: "dell-light",
  finish: "flag-finish-light",
  hide: "view-hide-light",
  info: "info-light",
  install: "arhive-import-light",
  login: "sign-in-circle-light",
  logout: "sign-out-circle-light",
  menu: "meatballs-menu",
  redo: "refund-forward-light",
  report: "chart-light",
  rules: "book-open-light",
  save: "save-light",
  settings: "setting-line-light",
  success: "done-ring-round-light",
  swap: "refresh-2-light",
  themeDark: "moon-light",
  themeLight: "sun-light",
  trash: "trash-light",
  undo: "refund-back-light",
  upload: "upload-light",
  user: "user-light",
  warning: "question-light",
};

const customIcons = {
  panel: {
    source: "figma:curtain_right_expand_left:180445:15197",
    body: `<g fill="none" stroke="currentColor" stroke-linecap="round">
  <rect x="4" y="4" width="17" height="17" rx="2"/>
  <path d="M16 4v17"/>
  <path d="m10.5 10-2 2.5 2 2.5M8.5 12.5H14"/>
</g>`,
  },
  share: {
    source: "lucide:share-2",
    body: `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="18" cy="5" r="3"/>
  <circle cx="6" cy="12" r="3"/>
  <circle cx="18" cy="19" r="3"/>
  <path d="m8.59 13.51 6.83 3.98m-.01-10.98-6.82 3.98"/>
</g>`,
  },
};

const iconSet = JSON.parse(fs.readFileSync(iconSetPath, "utf8"));
const sourceIcons = iconSet.icons || {};
const missingSources = Object.entries(iconSources)
  .filter(([, source]) => !sourceIcons[source])
  .map(([alias, source]) => `${alias} -> ${source}`);
if (missingSources.length) throw new Error(`Lets Icons sources are missing:\n${missingSources.join("\n")}`);

const usedAliases = new Set();
for (const relativePath of ["index.html", "app.js"]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  for (const match of source.matchAll(/data-icon=["']([A-Za-z0-9_-]+)["']/g)) usedAliases.add(match[1]);
}
const missingAliases = [...usedAliases].filter((alias) => !iconSources[alias] && !customIcons[alias]);
if (missingAliases.length) throw new Error(`Application icon aliases are not mapped: ${missingAliases.sort().join(", ")}`);

function writeIfChanged(filePath, contents) {
  if (fs.existsSync(filePath) && fs.readFileSync(filePath, "utf8") === contents) return;
  fs.writeFileSync(filePath, contents);
}

fs.mkdirSync(outputDirectory, { recursive: true });

for (const [alias, source] of Object.entries(iconSources)) {
  const icon = sourceIcons[source];
  const width = icon.width || iconSet.width || 24;
  const height = icon.height || iconSet.height || 24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="24" height="24" fill="none">\n${icon.body}\n</svg>\n`;
  writeIfChanged(path.join(outputDirectory, `${alias}.svg`), svg);
}

for (const [alias, icon] of Object.entries(customIcons)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none">\n${icon.body}\n</svg>\n`;
  writeIfChanged(path.join(outputDirectory, `${alias}.svg`), svg);
}

const manifest = Object.fromEntries(Object.entries(iconSources).map(([alias, source]) => [alias, {
  path: `icons/ui/${alias}.svg`,
  source: `lets-icons:${source}`,
}]));
for (const [alias, icon] of Object.entries(customIcons)) {
  manifest[alias] = { path: `icons/ui/${alias}.svg`, source: icon.source };
}
writeIfChanged(path.join(outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
