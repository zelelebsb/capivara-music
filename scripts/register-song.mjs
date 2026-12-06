#!/usr/bin/env node
/**
 * Capivara Music — Song Registration, Validation & Offline Cache Sync
 *
 * Usage:
 *   node scripts/register-song.mjs songs/<slug>.json [--no-bump]
 *   node scripts/register-song.mjs --sync-only [--no-bump]
 *
 * What it does:
 *   1. Validates song JSON schema (metadata, section types, levels 0-5, unique IDs).
 *   2. Updates songs/index.json automatically.
 *   3. Syncs PRECACHE_URLS in sw.js with all files in songs/*.json.
 *   4. Increments CACHE_NAME (capivara-music-vN -> vN+1) so tablets pull the new song offline.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SONGS_DIR = path.join(ROOT, "songs");
const INDEX_PATH = path.join(SONGS_DIR, "index.json");
const SW_PATH = path.join(ROOT, "sw.js");

const VALID_TYPES = new Set(["it", "v", "pr", "r1", "r2", "p", "f"]);
const CORE_PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./songs/index.json"
];

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

function validateSong(song, filePath) {
  const required = ["id", "title", "artists", "key", "bpm", "sections"];
  for (const field of required) {
    if (song[field] === undefined || song[field] === null || song[field] === "") {
      fail(`${filePath}: campo obrigatório ausente: "${field}"`);
    }
  }
  if (!/^[a-z0-9-]+$/.test(song.id)) {
    fail(`${filePath}: "id" deve usar apenas minúsculas, números e hífen (recebido: "${song.id}")`);
  }
  if (typeof song.bpm !== "number" || song.bpm < 30 || song.bpm > 240) {
    fail(`${filePath}: "bpm" inválido (${song.bpm})`);
  }
  if (!Array.isArray(song.sections) || song.sections.length === 0) {
    fail(`${filePath}: "sections" deve ser um array não vazio`);
  }

  const seenIds = new Set();
  song.sections.forEach((s, idx) => {
    const pos = `seção #${idx + 1}`;
    for (const f of ["id", "seq", "code", "type", "name", "status", "groove", "cueIn", "cueOut", "fill"]) {
      if (s[f] === undefined || s[f] === null || s[f] === "") {
        fail(`${filePath} (${pos}): campo ausente "${f}"`);
      }
    }
    if (seenIds.has(s.id)) {
      fail(`${filePath} (${pos}): id duplicado "${s.id}"`);
    }
    seenIds.add(s.id);
    if (!VALID_TYPES.has(s.type)) {
      fail(`${filePath} (${pos}): type "${s.type}" inválido. Use um de: ${[...VALID_TYPES].join(", ")}`);
    }
    if (typeof s.level !== "number" || s.level < 0 || s.level > 5) {
      fail(`${filePath} (${pos}): level deve ser número entre 0 e 5 (recebido: ${s.level})`);
    }
    if (!Array.isArray(s.kit) || s.kit.length === 0) {
      fail(`${filePath} (${pos}): "kit" deve ser array com ao menos 1 item`);
    }
    if (!Array.isArray(s.lines) || s.lines.length === 0) {
      fail(`${filePath} (${pos}): "lines" deve ser array com ao menos 1 linha (para modo Cifra)`);
    }
  });

  return {
    total: song.sections.length,
    activeDrums: song.sections.filter((s) => s.level > 0).length,
    tacet: song.sections.filter((s) => s.level === 0).length
  };
}

function main() {
  const args = process.argv.slice(2);
  const noBump = args.includes("--no-bump");
  const syncOnly = args.includes("--sync-only");
  const targetArg = args.find((a) => !a.startsWith("--"));

  if (!syncOnly && !targetArg) {
    fail("Uso: node scripts/register-song.mjs songs/<slug>.json [--no-bump]  OU  --sync-only");
  }

  // Load current index
  let indexData = { version: 1, songs: [] };
  if (fs.existsSync(INDEX_PATH)) {
    indexData = JSON.parse(fs.readFileSync(INDEX_PATH, "utf8"));
  }
  if (!Array.isArray(indexData.songs)) indexData.songs = [];

  if (targetArg) {
    const absTarget = path.resolve(ROOT, targetArg);
    if (!fs.existsSync(absTarget)) fail(`Arquivo não encontrado: ${absTarget}`);
    const song = JSON.parse(fs.readFileSync(absTarget, "utf8"));
    const stats = validateSong(song, targetArg);

    const relFile = "./" + path.relative(ROOT, absTarget).split(path.sep).join("/");
    const entry = {
      id: song.id,
      file: relFile,
      title: song.title,
      artists: song.artists,
      key: song.key,
      bpm: song.bpm,
      duration: song.duration || ""
    };

    const existingIdx = indexData.songs.findIndex((s) => s.id === song.id);
    if (existingIdx >= 0) {
      indexData.songs[existingIdx] = entry;
      console.log(`Atualizada em songs/index.json: ${song.title}`);
    } else {
      indexData.songs.push(entry);
      console.log(`Adicionada em songs/index.json: ${song.title}`);
    }

    const cols = song.defaultCols || (song.sections.length > 16 ? 6 : 4);
    const rows = Math.ceil(song.sections.length / cols);
    console.log(
      `Validado: ${stats.total} seções (${stats.activeDrums} bateria / ${stats.tacet} tacet) • Grade ${cols}×${rows} • Tom ${song.key} • ${song.bpm} BPM`
    );
  }

  // Validate all songs listed in index.json
  const songFiles = [];
  for (const entry of indexData.songs) {
    const abs = path.resolve(ROOT, entry.file);
    if (!fs.existsSync(abs)) fail(`Música listada no index não existe: ${entry.file}`);
    const song = JSON.parse(fs.readFileSync(abs, "utf8"));
    validateSong(song, entry.file);
    songFiles.push(entry.file);
  }

  fs.writeFileSync(INDEX_PATH, JSON.stringify(indexData, null, 2) + "\n", "utf8");

  // Update sw.js PRECACHE_URLS and bump CACHE_NAME
  let sw = fs.readFileSync(SW_PATH, "utf8");
  const allUrls = [...CORE_PRECACHE, ...songFiles];
  const precacheBlock = `const PRECACHE_URLS = [\n${allUrls.map((u) => `  "${u}"`).join(",\n")}\n];`;
  if (!/const PRECACHE_URLS = \[[\s\S]*?\];/.test(sw)) {
    fail("Não encontrei PRECACHE_URLS em sw.js");
  }
  sw = sw.replace(/const PRECACHE_URLS = \[[\s\S]*?\];/, precacheBlock);

  const cacheMatch = sw.match(/const CACHE_NAME = "capivara-music-v(\d+)";/);
  if (!cacheMatch) fail("Não encontrei CACHE_NAME no formato capivara-music-vN em sw.js");
  const currentVer = Number(cacheMatch[1]);
  const nextVer = noBump ? currentVer : currentVer + 1;
  sw = sw.replace(
    /const CACHE_NAME = "capivara-music-v\d+";/,
    `const CACHE_NAME = "capivara-music-v${nextVer}";`
  );

  fs.writeFileSync(SW_PATH, sw, "utf8");
  console.log(`sw.js sincronizado: ${allUrls.length} arquivos em cache • CACHE_NAME = capivara-music-v${nextVer}`);
}

main();
