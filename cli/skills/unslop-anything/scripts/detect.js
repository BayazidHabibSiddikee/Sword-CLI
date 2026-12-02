#!/usr/bin/env node
"use strict";

// Dr. Unslopovich's static detector. Reads mobile source (SwiftUI, UIKit,
// Jetpack Compose, Android XML, React Native, Expo, Flutter, Ionic) and flags
// patterns that make an app look generated or behave like a website.
// No dependencies, no network, no model. It reads code; it never runs the app.

const fs = require("fs");
const path = require("path");

const VERSION = 1;
// The package version that --version prints. The skill folder ships on its own, without the root package.json, so
// it keeps its own copy; a test checks that it matches package.json.
const PACKAGE_VERSION = "3.4.0";

const STACK_BY_EXT = {
  ".swift": "swift",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".dart": "dart",
  ".tsx": "js",
  ".jsx": "js",
  ".ts": "js",
  ".js": "js",
  ".mjs": "js",
  ".mts": "js", // issue #416
  ".cts": "js",
  ".cjs": "js",
  ".vue": "web",
  ".svelte": "web",
  ".astro": "web",
  ".html": "web",
  ".twig": "web",
  ".njk": "web",
  ".liquid": "web",
  ".hbs": "web",
  ".handlebars": "web",
  ".ejs": "web",
  ".htm": "web", // issue #416
  ".xml": "xml",
  ".css": "css",
  ".scss": "css",
  ".less": "css",
  ".pcss": "css", // issue #416: PostCSS, plain CSS syntax
  ".postcss": "css",
};

// Server-rendered templates whose last extension is not markup on its own:
// a bare .php or .erb file may hold no HTML at all.
const STACK_BY_SUFFIX = {
  ".blade.php": "web",
  ".html.erb": "web",
};

function stackForFile(file) {
  const name = path.basename(file).toLowerCase();
  for (const [suffix, stack] of Object.entries(STACK_BY_SUFFIX)) {
    if (name.endsWith(suffix) && name.length > suffix.length) return stack;
  }
  return STACK_BY_EXT[path.extname(name)];
}

const SKIP_DIRS = new Set([
  "node_modules", ".git", "Pods", "build", "dist", ".expo", ".dart_tool",
  "DerivedData", ".gradle", ".idea", ".vscode", "coverage", "vendor", ".next",
  "www", ".unslop-anything", ".unslopovich", "Carthage", ".build", "generated", "__generated__",
]);

const TEST_FILE = /(^|[./_-])(test|tests|spec|stories|story|preview|previews|fixture|fixtures|mock|mocks)\.[a-z]+$|_test\.dart$|PreviewParameterProvider\.kt$/i;
const TEST_FILE_NATIVE = /(?:Tests?|Previews)\.(?:swift|kt)$/;
const TEST_DIR = /^(?:__tests__|__mocks__|__fixtures__|test|tests|testing|fixtures|mocks|androidTest|testDebug|UITests|e2e)$/;

const SEVERITY_RANK = { critical: 0, noticeable: 1, minor: 2 };

// ---------- helpers ----------

function hexToHsl(hex) {
  const n = parseInt(hex, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

// Six-digit hex colors in a snippet: #RRGGBB, 0xFFRRGGBB, Color(0xRRGGBB),
// and #AARRGGBB in Android XML. #RRGGBBAA drops its alpha, and the short
// forms expand (#RGB -> #RRGGBB, #RGBA -> #RRGGBB) so alpha and short
// colors are read the same way as #RRGGBB. 0xRRGGBB is read too, after the
// 0xFF form, so an eight-digit 0xFFRRGGBB is never misread as 0xFFRRGG.
function hexColors(snippet, stack) {
  const out = [];
  const re = stack === "xml"
    ? /#(?:[0-9a-fA-F]{2})?([0-9a-fA-F]{6})\b|0x[fF]{2}([0-9a-fA-F]{6})\b|0x([0-9a-fA-F]{6})\b/g
    : /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|0x[fF]{2}([0-9a-fA-F]{6})\b|0x([0-9a-fA-F]{6})\b/g;
  let m;
  while ((m = re.exec(snippet))) {
    let hex = m[1] || m[2] || m[3];
    if (hex.length === 8) hex = hex.slice(0, 6);
    else if (hex.length === 4) hex = hex.slice(0, 3).split("").map((c) => c + c).join("");
    else if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    out.push(hex.toUpperCase());
  }
  return out;
}

// rgb()/rgba(), hsl()/hsla() and oklch()/oklab() colors in a snippet, as
// uppercase hex, so they can go through the same checks as hex stops. Commas or spaces both work
// (`rgb(124, 58, 237)`, `rgb(124 58 237 / 50%)`, `hsl(262 83% 58%)`, or Tailwind
// `rgb(124_58_237)`); alpha is ignored.
function cssFunctionColors(snippet) {
  const out = [];
  const num = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+))";
  const sep = "(?:\\s+|\\s*[,_]\\s*)";
  const re = new RegExp(`\\b(rgba?|hsla?)\\(\\s*${num}(%|deg|grad|rad|turn)?${sep}${num}(%)?${sep}${num}(%)?`, "gi");
  const hex2 = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0");
  let m;
  while ((m = re.exec(snippet))) {
    const [, fn, a, aUnit, b, bPct, c, cPct] = m;
    let r, g, bl;
    if (fn[0].toLowerCase() === "r") {
      const channel = (v, pct) => (pct ? (parseFloat(v) * 255) / 100 : parseFloat(v));
      [r, g, bl] = [channel(a, aUnit === "%"), channel(b, bPct), channel(c, cPct)];
    } else {
      const toDeg = { turn: 360, rad: 180 / Math.PI, grad: 0.9 }[(aUnit || "").toLowerCase()] || 1;
      const h = ((((parseFloat(a) * toDeg) % 360) + 360) % 360) / 360;
      const sat = Math.min(1, Math.max(0, parseFloat(b) / 100));
      const lig = Math.min(1, Math.max(0, parseFloat(c) / 100));
      const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
      const p = 2 * lig - q;
      const hue = (t) => {
        t = (t + 1) % 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      [r, g, bl] = [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
    }
    out.push((hex2(r) + hex2(g) + hex2(bl)).toUpperCase());
  }
  // oklch(L C H) and oklab(L a b), converted to sRGB and clamped to its gamut.
  // L may be a percent and is clamped to 0..1, with 0 and 1 read as black and
  // white; C, a and b may be percents of 0.4; negative C is 0; `none` is 0. A
  // color with a chroma under 0.04 is a near-gray and is skipped.
  const okNum = "([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?|none)";
  const okSep = "(?:\\s+|\\s*_\\s*)";
  const okRe = new RegExp(`\\b(oklch|oklab)\\(\\s*${okNum}(%)?${okSep}${okNum}(%)?${okSep}${okNum}(%|deg|grad|rad|turn)?`, "gi");
  const value = (v) => (v.toLowerCase() === "none" ? 0 : parseFloat(v));
  const gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;
  while ((m = okRe.exec(snippet))) {
    const [, fn, l, lPct, x, xPct, y, yUnit] = m;
    const L = Math.min(1, Math.max(0, lPct ? value(l) / 100 : value(l)));
    if (L === 0 || L === 1) {
      out.push(L ? "FFFFFF" : "000000");
      continue;
    }
    let a, b;
    if (fn.toLowerCase() === "oklch") {
      const chroma = Math.max(0, xPct ? (value(x) * 0.4) / 100 : value(x));
      if (yUnit === "%") continue;
      const toRad = ({ turn: 360, rad: 180 / Math.PI, grad: 0.9 }[(yUnit || "").toLowerCase()] || 1) * (Math.PI / 180);
      [a, b] = [chroma * Math.cos(value(y) * toRad), chroma * Math.sin(value(y) * toRad)];
    } else {
      if (yUnit && yUnit !== "%") continue;
      [a, b] = [xPct ? (value(x) * 0.4) / 100 : value(x), yUnit ? (value(y) * 0.4) / 100 : value(y)];
    }
    if (Math.hypot(a, b) < 0.04) continue;
    const lc = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const mc = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const sc = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
      -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
      -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
    ].map((v) => hex2(gamma(Math.min(1, Math.max(0, v)))));
    out.push(rgb.join("").toUpperCase());
  }
  return out;
}

// Flutter's Color.fromARGB(a, r, g, b) and Color.fromRGBO(r, g, b, opacity) in a
// snippet, as uppercase hex, so they go through the same checks as
// Color(0xFFRRGGBB). Alpha and opacity are dropped, as they are for hex, and
// may be any expression. A channel that is not a literal (a variable, an
// expression) skips the color. Flutter keeps the low eight bits of a channel.
function flutterColors(snippet) {
  const out = [];
  const re = /\bColor\.from(ARGB|RGBO)\(/g;
  let m;
  while ((m = re.exec(snippet))) {
    const open = m.index + m[0].length - 1;
    const end = closeIndex(snippet.slice(0, open + 500), open);
    if (end < 0) continue;
    const close = end - 1;
    // Split on top-level commas only: the opacity may be a call of its own.
    const args = [];
    let depth = 0;
    let start = open + 1;
    for (let i = start; i <= close; i++) {
      const c = snippet[i];
      if ("([{".includes(c)) depth++;
      else if (i === close || (c === "," && depth === 0)) {
        args.push(snippet.slice(start, i).trim());
        start = i + 1;
      } else if (")]}".includes(c)) depth--;
    }
    const rgb = m[1] === "ARGB" ? args.slice(1, 4) : args.slice(0, 3);
    if (args.length < 4 || !rgb.every((c) => /^(?:0x[0-9a-fA-F]+|\d+)$/.test(c))) continue;
    out.push(rgb.map((c) => (Number(c) & 0xff).toString(16).padStart(2, "0")).join("").toUpperCase());
  }
  return out;
}

// SwiftUI's Color(red:green:blue:) in a snippet, as uppercase hex, so it goes
// through the same checks as Color(hex: 0x7C3AED). Components run from 0 to 1
// and are often written as a fraction (124 / 255). A leading color space
// (.sRGB) and a trailing opacity are skipped; a component that is not a
// number skips the color.
function swiftRgbColors(snippet) {
  const out = [];
  const number = "\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
  const component = `(${number})(?:\\s*\\/\\s*(${number}))?`;
  const re = new RegExp(`\\bColor\\(\\s*(?:\\.\\w+\\s*,\\s*)?red\\s*:\\s*${component}\\s*,\\s*green\\s*:\\s*${component}\\s*,\\s*blue\\s*:\\s*${component}\\s*[,)]`, "g");
  const hex2 = (value, divisor) => {
    const unit = divisor === undefined ? Number(value) : Number(value) / Number(divisor);
    return Math.round(Math.min(1, Math.max(0, unit)) * 255).toString(16).padStart(2, "0");
  };
  let m;
  while ((m = re.exec(snippet))) {
    if ([m[2], m[4], m[6]].some((divisor) => Number(divisor) === 0)) continue;
    out.push((hex2(m[1], m[2]) + hex2(m[3], m[4]) + hex2(m[5], m[6])).toUpperCase());
  }
  return out;
}

// Jetpack Compose's Color(red = ..., green = ..., blue = ...) in a snippet,
// as uppercase hex, so it goes through the same checks as Color(0xFF7C3AED).
// Components may be ints (0 to 255) or floats (0 to 1, typically ending in f).
// A trailing alpha is skipped; a component that is not a number skips the color.
function composeColors(snippet) {
  const out = [];
  const number = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?[fF]?";
  const re = new RegExp(`\\bColor\\(\\s*red\\s*=\\s*(${number})\\s*,\\s*green\\s*=\\s*(${number})\\s*,\\s*blue\\s*=\\s*(${number})\\s*[,)]`, "g");
  let m;
  while ((m = re.exec(snippet))) {
    const raw = [m[1], m[2], m[3]];
    const isFloat = raw.some((c) => /[.fF]/.test(c));
    const hex = raw.map((c) => {
      const num = parseFloat(c);
      if (Number.isNaN(num)) return null;
      if (isFloat) {
        return Math.round(Math.min(1, Math.max(0, num)) * 255).toString(16).padStart(2, "0");
      }
      return Math.round(Math.min(255, Math.max(0, num))).toString(16).padStart(2, "0");
    });
    if (hex.every(Boolean)) out.push(hex.join("").toUpperCase());
  }
  return out;
}

// The purple, indigo, violet and hot-pink band that default AI palettes live in.
function isSlopHue(hex) {
  const { h, s, l } = hexToHsl(hex);
  return s >= 0.4 && l >= 0.2 && l <= 0.85 && h >= 235 && h <= 340;
}

function isSaturated(hex) {
  const { s, l } = hexToHsl(hex);
  return s >= 0.35 && l >= 0.15 && l <= 0.9;
}

// Also the CSS named colors in that band (rebeccapurple, hotpink, ...), which a
// plain \bpurple\b or \bpink\b does not reach, UIKit system colors (.systemPurple, ...)
// and Flutter accent swatches (Colors.purpleAccent, ...).
const SLOP_COLOR_NAME = /(?:\.|Colors\.|Color\.|\b)(?:system)?(purple|deepPurple|indigo|violet|pink|magenta|fuchsia|rebeccapurple|mediumpurple|blueviolet|darkviolet|darkorchid|mediumorchid|hotpink|deeppink|mediumvioletred)(?:Accent)?\b/i;

// Replace comments with spaces, keeping offsets and newlines, so rules never
// match commented-out code. Strings are kept.
function blankComments(text, stack) {
  const out = text.split("");
  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  };
  if (stack === "xml") {
    for (let i = text.indexOf("<!--"); i !== -1; ) {
      const close = text.indexOf("-->", i + 4);
      if (close === -1) break;
      blank(i, close + 3);
      i = text.indexOf("<!--", close + 3);
    }
    return out.join("");
  }
  let htmlCommentOpen = stack === "web";
  const web = htmlCommentOpen;
  const frontmatter = web ? /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) : null;
  const frontmatterEnd = frontmatter ? frontmatter[0].length : 0;
  let rawTag = false;
  let inRaw = false;
  let inTag = false;
  let braces = 0;
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      if (c === "\\") { i += 2; continue; }
      if (c === quote || (c === "\n" && quote !== "`")) quote = null;
      i++;
      continue;
    }
    if (htmlCommentOpen && c === "<" && text.startsWith("<!--", i)) {
      const close = text.indexOf("-->", i + 4);
      if (close === -1) htmlCommentOpen = false;
      else {
        blank(i, close + 3);
        i = close + 3;
        continue;
      }
    }
    if (c === "/" && next === "/") {
      // Skip URLs such as https:// outside quotes. CSS also permits
      // protocol-relative URLs in url(...); skip the whole unquoted URL so
      // slashes in its path are not mistaken for a line comment.
      if (text[i - 1] === ":") { i += 2; continue; }
      if ((stack === "css" || stack === "web") && /\burl\(\s*$/i.test(text.slice(0, i))) {
        const end = text.indexOf(")", i + 2);
        i = end === -1 ? text.length : end + 1;
        continue;
      }
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
      continue;
    }
    if (c === "/" && stack === "js" && isRegexStart(text, i)) {
      i = skipRegex(text, i);
      continue;
    }
    if (stack === "swift" && c === '"') {
      // Swift raw strings use #"..."# (or more hashes). Quotes and // inside
      // them are literal text, not delimiters or comments.
      let hashes = 0;
      while (text[i - 1 - hashes] === "#") hashes++;
      if (hashes > 0) {
        const closing = (text.startsWith('"""', i) ? '"""' : '"') + "#".repeat(hashes);
        const end = text.indexOf(closing, i + 1);
        i = end === -1 ? text.length : end + closing.length;
        continue;
      }
    }
    if ((c === '"' && TRIPLE_QUOTE_STACKS.has(stack) && text.startsWith('"""', i)) || (c === "'" && stack === "dart" && text.startsWith("'''", i))) {
      i = skipTripleQuoted(text, i, stack === "kotlin" || (stack === "dart" && dartRawQuote(text, i)));
      continue;
    }
    if (web && i >= frontmatterEnd) {
      if (inRaw) {
        if (c === "<" && /^<\/(?:script|style)\b/i.test(text.slice(i, i + 9))) inRaw = false;
      } else if (c === "{") braces++;
      else if (c === "}" && braces > 0) braces--;
      else if (braces === 0) {
        if (!inTag && c === "<" && /[A-Za-z]/.test(next || "")) {
          inTag = true;
          rawTag = /^<(?:script|style)\b/i.test(text.slice(i, i + 8));
        } else if (inTag && c === ">") {
          inTag = false;
          inRaw = rawTag && text[i - 1] !== "/";
        }
      }
      if (c === "`" && !inRaw && !inTag && braces === 0) { i++; continue; }
    }
    if (stack === "dart" && dartRawQuote(text, i)) {
      let k = i + 1;
      while (k < text.length && text[k] !== c && text[k] !== "\n") k++;
      i = text[k] === c ? k + 1 : k;
      continue;
    }
    if (c === '"' || c === "`" || (c === "'" && stack !== "swift")) {
      // An apostrophe between letters is prose (JSX text such as Don't), not a string.
      if (proseApostrophe(text, i)) { i++; continue; }
      quote = c;
    }
    i++;
  }
  return out.join("");
}

const TRIPLE_QUOTE_STACKS = new Set(["swift", "kotlin", "dart"]);

function dartRawQuote(text, i) {
  return (text[i] === "'" || text[i] === '"') && text[i - 1] === "r" && !/[\w$]/.test(text[i - 2] || "");
}

function skipTripleQuoted(text, i, raw) {
  const closer = text.slice(i, i + 3);
  for (let k = i + 3; k < text.length; k++) {
    if (!raw && text[k] === "\\") k++;
    else if (text.startsWith(closer, k)) return k + 3;
  }
  return text.length;
}

// Collect string literal contents with their starting offsets. This is used by
// rules that care about a whole literal rather than text inside it. It keeps
// JSX prose apostrophes, Swift interpolation and Swift raw strings from being
// mistaken for ordinary quote delimiters.
function stringLiterals(code, stack) {
  const literals = [];
  const quoteStart = (i) =>
    (stack === "dart" && dartRawQuote(code, i)) || (!proseApostrophe(code, i) && (code[i] === '"' || code[i] === "'" || code[i] === "`"));

  const rawHashes = (i) => {
    if (stack !== "swift" || code[i] !== '"') return 0;
    let count = 0;
    while (code[i - 1 - count] === "#") count++;
    return count;
  };

  const isTriple = (i) =>
    TRIPLE_QUOTE_STACKS.has(stack) && (code[i] === '"' || (code[i] === "'" && stack === "dart")) && code.startsWith(code[i].repeat(3), i);

  const openLiteral = (i) => {
    const quote = code[i];
    const hashes = rawHashes(i);
    const triple = isTriple(i);
    const delimiter = triple ? quote.repeat(3) : quote;
    return {
      start: i,
      from: i + delimiter.length,
      closer: delimiter + "#".repeat(hashes),
      escapes: hashes === 0 && !(triple && stack === "kotlin") && !(stack === "dart" && dartRawQuote(code, i)),
      interpolates: stack === "swift" && quote === '"' && hashes === 0,
      lineBound: !triple && hashes === 0 && quote !== "`",
    };
  };

  const frames = [];
  let i = 0;
  while (i < code.length) {
    const top = frames[frames.length - 1];
    const c = code[i];
    if (!top) {
      if (quoteStart(i)) {
        frames.push(openLiteral(i));
        i = frames[frames.length - 1].from;
      } else {
        i++;
      }
    } else if (top.closer === undefined) {
      if (c === "\\" && code[i + 1] === "(") {
        frames.push({ depth: 0 });
        i += 2;
      } else if (quoteStart(i)) {
        frames.push(openLiteral(i));
        i = frames[frames.length - 1].from;
      } else {
        if (c === "(") top.depth++;
        else if (c === ")") {
          if (top.depth === 0) frames.pop();
          else top.depth--;
        }
        i++;
      }
    } else if (top.escapes && c === "\\") {
      if (top.interpolates && code[i + 1] === "(") {
        frames.push({ depth: 0 });
        i += 2;
      } else {
        i += 2;
      }
    } else if (code.startsWith(top.closer, i)) {
      literals.push({ start: top.start, from: top.from, contents: code.slice(top.from, i), closed: true });
      frames.pop();
      i += top.closer.length;
    } else if (top.lineBound && c === "\n") {
      literals.push({ start: top.start, from: top.from, contents: code.slice(top.from, i) });
      frames.pop();
    } else {
      i++;
    }
  }
  while (frames.length) {
    const frame = frames.pop();
    if (frame.closer !== undefined) literals.push({ start: frame.start, from: frame.from, contents: code.slice(frame.from) });
  }
  return literals;
}

// A slash starts a regex literal when it follows an operator, an opening
// bracket, a keyword such as return, or the start of the text.
function isRegexStart(text, i) {
  let j = i - 1;
  while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--;
  if (j < 0 || text[j] === "\n") return text[i + 1] !== ">";
  // Not after <, > or }: those are JSX closing tags and text such as {a}/{b}.
  if ((text[j] === "+" || text[j] === "-") && text[j - 1] === text[j]) return false;
  if ("(,=:[!&|?{;+-*%~^".includes(text[j])) return true;
  const tail = text.slice(Math.max(0, j - 6), j + 1);
  if (/\b(?:return|typeof|case|do|else|in|void|yield|await)$/.test(tail)) return true;
  if (!/(?<![\w$.])of$/.test(tail)) return false;
  let k = j - 2;
  while (k >= 0 && (text[k] === " " || text[k] === "\t" || text[k] === "\n")) k--;
  return k >= 0 && /[\w$)\]}]/.test(text[k]);
}

// Index just past a regex literal starting at i (flags included). Stops at
// the end of the line if the literal is not closed.
function skipRegex(text, i) {
  let inClass = false;
  for (let k = i + 1; k < text.length; k++) {
    const c = text[k];
    if (c === "\n") return k;
    if (c === "\\") { k++; continue; }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      k++;
      while (k < text.length && /[a-z]/i.test(text[k])) k++;
      return k;
    }
  }
  return text.length;
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function proseApostrophe(text, i) {
  return text[i] === "'" && /[\p{L}\p{M}]$/u.test(text.slice(Math.max(0, i - 2), i)) && /^\p{L}/u.test(text.slice(i + 1, i + 3));
}

// Index of the ">" that closes the tag, skipping any "{...}" attribute expression so an arrow
// function (=>) or a comparison inside it does not end the tag early. -1 when nothing closes it.
function tagEnd(text, from, onExpression) {
  const end = walkTag(text, from, undefined, onExpression);
  return end === -1 ? text.indexOf(">", from) : end;
}

// An element whose class string makes it a card: Bootstrap's "card", or Tailwind's
// rounded + border (or ring-1) + shadow (or bg-card). Variants such as hover: are ignored.
function isClassCard(name, attributes) {
  if (/^(?:input|button|select|textarea|img|picture|video|iframe|hr|label|option)$/i.test(name)) return false;
  // Walk the attributes one by one, so a class="card" inside another attribute's value or a
  // JSX expression is not read as this element's class.
  let value;
  for (const m of attributes.matchAll(/([^\s=/>{}]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(["'`])([^"'`]*)\4\s*\}|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^\s>]+))?/g)) {
    if (m[1] === "class" || m[1] === "className") {
      value = m[2] ?? m[3] ?? m[5];
      break;
    }
  }
  if (value === undefined) return false;
  const classes = value.split(/\s+/).filter((c) => c && !c.includes(":"));
  if (classes.includes("card")) return true;
  return classes.some((c) => /^rounded(?:-|$)/.test(c) && c !== "rounded-full" && c !== "rounded-none")
    && classes.some((c) => c === "border" || c === "ring-1")
    && classes.some((c) => c === "bg-card" || (/^shadow(?:-|$)/.test(c) && c !== "shadow-none"));
}

// Find a nested element while skipping attribute values and stopping at the
// outer element's matching close tag.
// tagNames may also be a function (name, attributes) => boolean, to match on a class.
function containsNestedTag(text, from, outerTag, tagNames, rangeEnd = text.length, inExpression = false, nesting = 0) {
  if (nesting > 200) return false;
  const expected = typeof tagNames === "function" ? null : new Set(tagNames);
  const anyTag = /^<(\/?)\s*([A-Za-z][\w:.-]*)(?=[\s/>])/;
  let depth = 1;
  let offset = from;
  let budget = 4 * (rangeEnd - from) + 10000;
  while (offset < rangeEnd) {
    if (inExpression) {
      const skipped = skipExpressionLiteral(text, offset, rangeEnd);
      if (skipped !== offset) {
        offset = skipped;
        continue;
      }
    }
    const start = text.indexOf("<", offset);
    if (start === -1 || start >= rangeEnd) return false;
    const remaining = text.slice(start);
    const tag = anyTag.exec(remaining);
    if (!tag) {
      offset = start + 1;
      continue;
    }
    const expressions = [];
    const end = tagEnd(text, start + tag[0].length, (open, close) => expressions.push([open, close]));
    budget -= (end === -1 ? text.length : end) - start;
    if (budget < 0) return false;
    if (end === -1 || end >= rangeEnd) {
      offset = start + 1;
      continue;
    }
    // A comparison such as `count < limit && <Card />` can look like an
    // opening tag until the later JSX element. Reject that candidate so the
    // scanner can continue at the real `<Card />`.
    if (hasUnexpectedOpenAngle(text, start + tag[0].length, end, expressions)) {
      offset = start + 1;
      continue;
    }
    for (const [open, close] of expressions) {
      if (containsNestedTag(text, open, outerTag, tagNames, close, true, nesting + 1)) return true;
    }
    const closing = tag[1] === "/";
    const name = tag[2];
    const selfClosing = /\/\s*$/.test(text.slice(start + tag[0].length, end));
    if (!closing && (expected ? expected.has(name) : tagNames(name, text.slice(start + tag[0].length, end)))) return true;
    if (name === outerTag) {
      if (closing && --depth === 0) return false;
      if (!closing && !selfClosing) depth++;
    }
    offset = end + 1;
  }
  return false;
}

function hasUnexpectedOpenAngle(text, from, to, expressions) {
  let expressionIndex = 0;
  let quote = null;
  for (let i = from; i < to; i++) {
    const expression = expressions[expressionIndex];
    if (expression && i === expression[0]) {
      i = expression[1];
      expressionIndex++;
      continue;
    }
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "<") return true;
  }
  return false;
}

function skipExpressionLiteral(text, at, end) {
  const c = text[at];
  if ((c === "'" || c === '"' || c === "`") && !proseApostrophe(text, at)) {
    for (let i = at + 1; i < end; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === c) return i + 1;
    }
    return end;
  }
  if (c === "/" && text[at + 1] === "/") {
    const newline = text.indexOf("\n", at + 2);
    return newline === -1 || newline >= end ? end : newline + 1;
  }
  if (c === "/" && text[at + 1] === "*") {
    const close = text.indexOf("*/", at + 2);
    return close === -1 || close >= end ? end : close + 2;
  }
  return at;
}

// Walks an opening tag from `from` and returns the index of its closing ">", or -1. A > inside a
// quoted attribute value (title="a > b") does not end the tag, and a brace inside a string or a
// regex literal in an expression (onLoad={() => f("}")}) does not close it. `own(i)` is called
// for each character outside {...} expressions: the element's own attributes.
function walkTag(text, from, own, onExpression) {
  let depth = 0;
  let quote = null;
  let expressionStart = -1;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (own && depth === 0) own(i);
    if (quote) {
      if (c === "\\" && depth > 0) i++;
      else if (c === quote) quote = null;
    } else if ((c === '"' || c === "'" || (depth > 0 && c === "`")) && !(depth > 0 && proseApostrophe(text, i))) quote = c;
    else if (c === "/" && depth > 0 && regexInExpression(text, i)) i = skipRegex(text, i) - 1;
    else if (c === "{") {
      if (depth === 0) expressionStart = i + 1;
      depth++;
    }
    else if (c === "}" && depth > 0) {
      depth--;
      if (depth === 0 && expressionStart !== -1) {
        onExpression?.(expressionStart, i);
        expressionStart = -1;
      }
    }
    else if (c === ">" && depth === 0) return i;
  }
  return -1;
}

// Like tagEnd, but JSX inside an attribute expression is read as JSX, so an
// apostrophe in its text (<p>Don't stop</p>) is not taken for a quote. -1 when
// nothing closes the tag.
function jsxTagEnd(text, from, onExpression) {
  let quote = null;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "{") {
      const close = jsxExpressionEnd(text, i + 1);
      if (close === -1) return -1;
      onExpression?.(i + 1, close);
      i = close;
    } else if (c === ">") return i;
  }
  return -1;
}

// Index of the "}" closing a JSX expression that starts at `from`, or -1.
function jsxExpressionEnd(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const skipped = skipExpressionLiteral(text, i, text.length);
    if (skipped !== i) {
      i = skipped - 1;
      continue;
    }
    const c = text[i];
    if (c === "/" && regexInExpression(text, i)) i = skipRegex(text, i) - 1;
    else if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    } else if (c === "<" && /[A-Za-z>]/.test(text[i + 1] ?? "") && jsxCanStart(text, i)) {
      const end = jsxElementEnd(text, i);
      if (end === -1) return -1;
      i = end - 1;
    }
  }
  return -1;
}

// A "<" starts JSX after an operator, an opening bracket, an arrow or
// return; after a value it is a comparison (a <b).
function jsxCanStart(text, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  if (j < 0 || "(,=:?&|{[!".includes(text[j])) return true;
  if (text[j] === ">" && text[j - 1] === "=") return true;
  return /\breturn$/.test(text.slice(Math.max(0, j - 6), j + 1));
}

// Index just past the JSX element starting at `at`, children included, or -1.
function jsxElementEnd(text, at) {
  const name = /^<([A-Za-z][\w:.-]*)?/.exec(text.slice(at, at + 200))[0];
  const open = jsxTagEnd(text, at + name.length);
  if (open === -1) return -1;
  if (text[open - 1] === "/") return open + 1;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "{") {
      i = jsxExpressionEnd(text, i + 1);
      if (i === -1) return -1;
    } else if (c === "<" && text[i + 1] === "/") {
      const close = text.indexOf(">", i);
      return close === -1 ? -1 : close + 1;
    } else if (c === "<" && /[A-Za-z>]/.test(text[i + 1] ?? "")) {
      const end = jsxElementEnd(text, i);
      if (end === -1) return -1;
      i = end - 1;
    }
  }
  return -1;
}

function exactIoniconSparkleValue(value, isAngularBinding = false) {
  const variants = /^(?:sparkles(?:-outline|-sharp)?|sparkles(?:Outline|Sharp))$/;
  let candidate = value.trim();
  if (candidate.startsWith("{") && candidate.endsWith("}")) {
    candidate = candidate.slice(1, -1).trim();
    if (variants.test(candidate)) return true;
  }
  const quoted = /^(?:"([^"\\]*)"|'([^'\\]*)'|`([^`\\]*)`)$/;
  const inner = quoted.exec(candidate);
  if (inner) candidate = inner[1] ?? inner[2] ?? inner[3];
  // Angular bindings are themselves quoted in templates, so unwrap one
  // additional exact string literal (for example [icon]="'sparkles-outline'").
  // Plain name attributes treat those apostrophes as part of the literal value.
  if (isAngularBinding) {
    const nested = quoted.exec(candidate);
    if (nested) candidate = nested[1] ?? nested[2] ?? nested[3];
  }
  return variants.test(candidate);
}

function isOwnTagAttribute(text, from, index) {
  let depth = 0;
  let quote = null;
  for (let i = from; i < index; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\" && depth > 0) i++;
      else if (c === quote) quote = null;
    } else if (c === "/" && depth > 0 && regexInExpression(text, i)) {
      i = skipRegex(text, i) - 1;
    } else if ((c === '"' || c === "'" || (depth > 0 && c === "`")) && !(depth > 0 && proseApostrophe(text, i))) quote = c;
    else if (c === "{") depth++;
    else if (c === "}" && depth > 0) depth--;
  }
  return depth === 0 && quote === null;
}

function containingTagName(text, index) {
  const starts = /<([A-Za-z][\w:.-]*)(?=[\s/>])/g;
  let owner = null;
  let match;
  let budget = 4 * index + 10000;
  while ((match = starts.exec(text)) && match.index < index) {
    const from = match.index + match[0].length;
    const expressions = [];
    const end = walkTag(text, from, undefined, (open, close) => expressions.push([open, close]));
    budget -= (end === -1 ? text.length : end) - from;
    if (budget < 0) break;
    if (end <= index || end === -1) continue;
    if (!isOwnTagAttribute(text, from, index)) continue;
    if (hasUnexpectedOpenAngle(text, from, end, expressions)) continue;
    // The last still-open candidate owns the attribute. An inner tag in an
    // earlier JSX expression has already ended and therefore cannot own it.
    owner = match[1];
  }
  return owner;
}

// The opening tags of the elements still open at `index`, innermost last.
// Void elements never contain content, and self-closing tags do not either.
function enclosingElementTags(text, index) {
  const voids = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  const stack = [];
  const tagRe = /<(\/?)([A-Za-z][\w:.-]*)(?=[\s/>])/g;
  let m;
  while ((m = tagRe.exec(text)) && m.index < index) {
    const name = m[2];
    if (m[1] === "/") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === name) { stack.length = i; break; }
      }
      continue;
    }
    const end = tagEnd(text, m.index + m[0].length);
    if (end === -1 || end >= index || voids.has(name.toLowerCase())) continue;
    if (/\/\s*$/.test(text.slice(m.index + m[0].length, end))) continue;
    stack.push({ name, tag: text.slice(m.index, end + 1) });
  }
  return stack.map((entry) => entry.tag);
}

// True when an opening tag's own attributes mark it as a rating input
// control: a handler that sets the rating, or a "rate this" label. A
// class like "rating-stars" on a display element is deliberately not
// enough: literal stars shown as a rating are still a claim.
function isRatingInputTag(tag) {
  // A handler that sets the rating, e.g. onClick={() => setRating(4)}
  // (React on*, Vue @click/v-on:, Svelte on:, Angular (click)). The
  // camelCase-hump branch keeps words like "generate" quiet.
  if (/(?:on\w+|@\w+|v-on:\w+|x-on:\w+|on:\w+|\(click\))\s*=\s*["'{][^"'}`]*?(?:\b(?:set|update|handle|change|on)?[Rr]at(?:ing|e)\b|(?<=[a-z])Rat(?:ing|e))/.test(tag)) return true;
  // An accessible label or tooltip that says what the control does.
  if (/(?:aria-label|title)\s*=\s*["'][^"']*\b[Rr]at(?:e|ing)\b/i.test(tag)) return true;
  return false;
}

// The string literal holding the run at [start, end): its opening quote
// must sit on the same line before the run with no unescaped same quote
// between it and the run, and its closing quote on the same line after
// it. Of the quote kinds that fit, the one opening nearest the run wins
// (a line can hold an earlier string of another kind).
function stringLiteralAround(code, start, end) {
  let best = null;
  for (const q of ['"', "'", "`"]) {
    const open = code.lastIndexOf(q, start - 1);
    if (open === -1 || code.slice(open + 1, start).includes("\n")) continue;
    let escaped = false;
    let closed = false;
    for (let i = open + 1; i < start; i++) {
      if (escaped) { escaped = false; continue; }
      if (code[i] === "\\") { escaped = true; continue; }
      if (code[i] === q) { closed = true; break; }
    }
    if (closed) continue;
    let close = -1;
    escaped = false;
    for (let i = end; i < code.length; i++) {
      if (code[i] === "\n") break;
      if (escaped) { escaped = false; continue; }
      if (code[i] === "\\") { escaped = true; continue; }
      if (code[i] === q) { close = i; break; }
    }
    if (close === -1) continue;
    if (!best || open > best.open) best = { open, close };
  }
  return best;
}

// True when a star run is a template for a data-driven rating rather
// than a rating shown as-is: the literal itself is sliced by the rating,
// or it is assigned to a name that is later sliced or indexed by a
// variable (an array of star strings indexed by the rating counts too).
// A constant slice, e.g. slice(0, 3), still shows a fixed number of
// stars and stays a claim.
function isStarTemplate(code, m) {
  const str = stringLiteralAround(code, m.index, m.index + m[0].length);
  if (!str) return false;
  // "★★★★★".slice(0, rating): the literal is rendered from data.
  if (/^\s*\.\s*(?:slice|substring)\s*\([^)]*[A-Za-z]/.test(code.slice(str.close + 1))) return true;
  const before = code.slice(0, str.open);
  const decl = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\[[^\]]*|[^;"']*)$/.exec(before)
    || /([A-Za-z_$][\w$]*)\s*=\s*(?:\[[^\]]*|[^;"']*)$/.exec(before)
    || /([A-Za-z_$][\w$]*)\s*:\s*[^;"']*$/.exec(before);
  if (!decl) return false;
  const name = decl[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const use = new RegExp(`\\b${name}\\s*(?:\\.\\s*(?:slice|substring)\\s*\\([^)]*[A-Za-z]|\\[\\s*[A-Za-z_$])`);
  return use.test(code.slice(str.close + 1));
}

// isRegexStart, plus the slash right after an arrow (() => /x/.test(v)).
function regexInExpression(text, i) {
  let j = i - 1;
  while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--;
  return (text[j] === ">" && text[j - 1] === "=") || isRegexStart(text, i);
}

function* matches(re, text) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  let m;
  while ((m = g.exec(text))) {
    yield m;
    if (m[0] === "") g.lastIndex++;
  }
}

// The CSS to read, with its offset in code. A stylesheet is all CSS. A web
// file (html, vue, svelte, astro) only counts inside <style> blocks, so an
// object literal in a script is not read as a rule.
function stylesheets(code, stack) {
  if (stack === "css") return [{ text: code, offset: 0 }];
  if (stack !== "web") return [];
  return [...matches(/<style\b[^>]*>([\s\S]*?)<\/style>/i, code)].map((m) => ({
    text: m[1],
    offset: m.index + m[0].indexOf(">") + 1,
  }));
}

function splitCssValue(value, separator) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")" && depth > 0) depth--;
    else if (char === separator && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function cssTokens(value) {
  const tokens = [];
  let token = "";
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (const char of value) {
    if (escaped) {
      token += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      token += char;
      escaped = true;
      continue;
    }
    if (quote) {
      token += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === "\"" || char === "'") {
      quote = char;
      token += char;
    } else if (char === "(") {
      depth++;
      token += char;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
      token += char;
    } else if (/\s/.test(char) && depth === 0) {
      if (token) tokens.push(token);
      token = "";
    } else token += char;
  }
  if (token) tokens.push(token);
  return tokens;
}

const DECORATIVE_ANIMATION_NAME = /(?:^|[-_])(?:pulse|ping|bounce|glow|breathe)(?:$|[-_])/i;
const LOADING_ANIMATION_NAME = /(?:^|[-_])(?:spin|loader|loading|skeleton|shimmer)(?:$|[-_])/i;

function decorativeAnimationName(value) {
  const name = value.trim().replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, "$1$2");
  return DECORATIVE_ANIMATION_NAME.test(name) ? name : null;
}

function animationShorthand(value) {
  return splitCssValue(value, ",").map((item) => {
    const tokens = cssTokens(item);
    const name = tokens.map(decorativeAnimationName).find(Boolean) || null;
    const infinite = tokens.some((token) => token.toLowerCase() === "infinite");
    return { name, infinite };
  });
}

function hasDecorativeLoop(selector, body) {
  const isLoadingSelector = (part) => /\b(?:spin|loader|loading|skeleton|shimmer)/i.test(part);
  if (splitCssValue(selector, ",").every(isLoadingSelector)) return false;

  const effective = {
    name: null,
    count: null,
  };
  let order = 0;
  const set = (key, value, important) => {
    const current = effective[key];
    if (!current || Number(important) > Number(current.important) ||
        (important === current.important && order >= current.order)) {
      effective[key] = { value, important, order };
    }
  };

  const uncommentedBody = body.replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const declaration of splitCssValue(uncommentedBody, ";")) {
    const match = /^\s*(animation(?:-name|-iteration-count)?)\s*:\s*([\s\S]*?)\s*$/i.exec(declaration);
    order++;
    if (!match) continue;

    const property = match[1].toLowerCase();
    let value = match[2].trim();
    const important = /!\s*important\s*$/i.test(value);
    value = value.replace(/!\s*important\s*$/i, "").trim();

    if (property === "animation") {
      const items = animationShorthand(value);
      set("name", items.map((item) => item.name), important);
      set("count", items.map((item) => item.infinite), important);
    } else if (property === "animation-name") {
      set("name", splitCssValue(value, ",").map(decorativeAnimationName), important);
    } else {
      set("count", splitCssValue(value, ",").map((item) => item.toLowerCase() === "infinite"), important);
    }
  }

  const names = effective.name?.value || [];
  const counts = effective.count?.value || [];
  if (!names.length || !counts.length) return false;
  return names.some((name, index) => Boolean(
    name && !LOADING_ANIMATION_NAME.test(name) && counts[index % counts.length],
  ));
}

// True when the `brush =` at `index` sits inside a TextStyle(...) or
// SpanStyle(...) call: walk backwards matching parens until the innermost
// still-open `(` is found and check the callee name in front of it.
function isTextBrush(code, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const c = code[i];
    if (c === ")") depth++;
    else if (c === "(") {
      if (depth > 0) depth--;
      else {
        const name = /(?:(?:^|[^\w.])(?:TextStyle|SpanStyle)|\.copy)\s*$/.exec(code.slice(0, i));
        return Boolean(name);
      }
    }
  }
  return false;
}

// True when the match at `index` sits inside a log call (console.*,
// logger.*, Log.*, print, debugPrint, NSLog) or a `throw new ...(...)`
// that is still open there: on the same line, or opened on a line above
// (`logger.error(\n  'Oops'\n)`). Log calls and thrown errors never
// reach the user, so their messages stay quiet — but a call that already
// closed does not hide visible copy after it:
// `console.error(err); return <p>Oops!</p>;` still flags. Parens inside
// string literals do not close the call, so a message such as
// `console.error("a)b", "Oops")` stays quiet.
function insideLogCall(code, index) {
  const lineStart = code.lastIndexOf("\n", index) + 1;
  const before = code.slice(lineStart, index);
  const calls = /\b(?:console|logger|log|Log)\.\w+\s*\(|\b(?:print|debugPrint|NSLog)\s*\(|throw\s+new\s+\w+\s*\(/g;
  let m;
  while ((m = calls.exec(before))) {
    const open = m.index + m[0].lastIndexOf("(");
    if (callStillOpen(before, open)) return true;
  }
  return logCallOpenAbove(code, lineStart, index);
}

function logCallOpenAbove(code, lineStart, index) {
  let start = lineStart;
  for (let lines = 0; lines < 20 && start > 0; lines++) start = code.lastIndexOf("\n", start - 2) + 1;
  start = Math.max(start, index - 4000);
  const calls = /(?:\b(?:console|logger|log|Log)\.\w+|\b(?:print|debugPrint|NSLog)|throw\s+new\s+\w+)\s*$/;
  const open = [];
  let quote = null;
  for (let i = start; i < index; i++) {
    const c = code[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote || (c === "\n" && quote !== "`")) quote = null;
    } else if ((c === '"' || c === "'" || c === "`") && !proseApostrophe(code, i)) quote = c;
    else if (c === "/" && isRegexStart(code, i)) i = skipRegex(code, i) - 1;
    else if (c === "(") open.push(i < lineStart && calls.test(code.slice(Math.max(start, i - 60), i)));
    else if (c === ")") open.pop();
  }
  return open.includes(true);
}

// True when the `(` at `open` has no matching `)` before the end of `text`:
// scan forward tracking paren depth, skipping string literals so a paren
// inside a message neither closes nor opens the call.
function callStillOpen(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\"" || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") i++;
        i++;
      }
      continue;
    }
    if (c === "/" && isRegexStart(text, i)) {
      i = skipRegex(text, i) - 1;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return false;
    }
  }
  return depth > 0;
}

// Index just past the bracket that closes the one at `open`.
function closeIndex(text, open, regexes = false) {
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const opener = text[open];
  const closer = pairs[opener];
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote || (c === "\n" && quote !== "`")) quote = null;
    } else if ((c === '"' || c === "'" || c === "`") && !proseApostrophe(text, i)) quote = c;
    else if (regexes && c === "/" && isRegexStart(text, i)) i = skipRegex(text, i) - 1;
    else if (c === opener) depth++;
    else if (c === closer && --depth === 0) return i + 1;
  }
  return -1;
}

function closeOf(text, open) {
  const end = closeIndex(text, open);
  return end < 0 ? text.length : end;
}

function callEnd(text, open, from = open) {
  const end = closeIndex(text, open, true);
  if (end >= 0) return end;
  const eol = text.indexOf("\n", from);
  return eol < 0 ? text.length : eol;
}

// The part of `rest` (the text after a gradient's constructor) during which
// `variable` still holds that gradient: up to the end of the enclosing block,
// or up to the variable's next assignment. A declaration of the same name in a
// nested block (a helper's own `const g`) or a parameter of that name (`g => ...`)
// shadows it and does not end it; the shadowed text is blanked.
function bindingRegion(rest, variable) {
  let depth = 0;
  let blockEnd = rest.length;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "{") depth++;
    else if (rest[i] === "}" && --depth < 0) { blockEnd = i; break; }
  }
  const region = rest.slice(0, blockEnd);
  const closeAt = new Map();
  const open = [];
  for (let i = 0; i < region.length; i++) {
    if (region[i] === "{") open.push(i);
    else if (region[i] === "}") closeAt.set(open.pop(), i);
  }
  const blockEndOf = (brace) => closeAt.get(brace) ?? region.length;

  const events = [];
  const write = new RegExp(`(?<![\\w$.])(?:(const|let|var|val)\\s+)?${variable}\\s*=(?![=>])`, "g");
  for (const m of matches(write, region)) {
    events.push({ index: m.index, declares: Boolean(m[1]), shadows: null });
  }
  const bodyEnd = (from) => {
    let body = from;
    while (/\s/.test(region[body] ?? "")) body++;
    return region[body] === "{" ? blockEndOf(body) : expressionEnd(region, body);
  };
  const arrow = new RegExp(`(?<![\\w$.])${variable}\\s*=>`, "g");
  for (const m of matches(arrow, region)) {
    events.push({ index: m.index, shadows: () => bodyEnd(m.index + m[0].length) });
  }
  const arrowParams = /\(([^()]*)\)\s*(?::[^=;{}()]+)?=>/g;
  for (const m of matches(arrowParams, region)) {
    if (declaresParameter(m[1], variable)) events.push({ index: m.index, shadows: () => bodyEnd(m.index + m[0].length) });
  }
  const functionParams = /\b(?:function\b\s*[\w$]*|fun\s+[\w$.]+|func\s+[\w$]+)\s*(?:<[^>()]*>)?\s*\(([^()]*)\)/g;
  for (const m of matches(functionParams, region)) {
    if (!declaresParameter(m[1], variable)) continue;
    const body = /^[^;{}=()]*\{/.exec(region.slice(m.index + m[0].length));
    if (body) events.push({ index: m.index, shadows: () => blockEndOf(m.index + m[0].length + body[0].length - 1) });
  }
  const lambdaParams = new RegExp(`\\{\\s*(?:[\\w$]+\\s*,\\s*)*(?<![\\w$.])${variable}\\s*(?:,\\s*[\\w$]+\\s*)*(?:->|\\bin\\b)`, "g");
  for (const m of matches(lambdaParams, region)) {
    events.push({ index: m.index, shadows: () => blockEndOf(m.index) });
  }
  events.sort((a, b) => a.index - b.index);

  const enclosing = [];
  let scanned = 0;
  let shadowedUntil = 0;
  let end = region.length;
  const shadowed = [];
  for (const event of events) {
    if (event.index < shadowedUntil) continue;
    for (; scanned < event.index; scanned++) {
      if (region[scanned] === "{") enclosing.push(scanned);
      else if (region[scanned] === "}") enclosing.pop();
    }
    let shadowEnd;
    if (event.shadows) shadowEnd = event.shadows();
    else if (enclosing.length === 0 || !event.declares) { end = event.index; break; }
    else shadowEnd = blockEndOf(enclosing[enclosing.length - 1]);
    shadowed.push([event.index, shadowEnd]);
    shadowedUntil = Math.max(shadowedUntil, shadowEnd);
  }
  if (shadowed.length === 0) return region.slice(0, end);
  const chars = region.slice(0, end).split("");
  for (const [from, to] of shadowed) {
    for (let i = from; i < Math.min(to, end); i++) if (chars[i] !== "\n") chars[i] = " ";
  }
  return chars.join("");
}

function declaresParameter(params, variable) {
  const name = new RegExp(`(?<![\\w$])${variable}\\??$`);
  return params.split(",").some((part) => name.test(part.replace(/=[\s\S]*$/, "").replace(/:[\s\S]*$/, "").trim()));
}

function expressionEnd(text, from) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth === 0) return i;
      depth--;
    } else if (depth === 0 && (c === "," || c === ";" || (c === "\n" && !continuesLine(text, i)))) return i;
  }
  return text.length;
}

function continuesLine(text, newline) {
  const before = text.slice(Math.max(0, newline - 80), newline).trimEnd();
  if (/(?:&&|\|\||\?\?|[?:+\-*\/%=])$/.test(before)) return true;
  return /^\s*(?:[?:.]|&&|\|\||[+\-*\/%]\s)/.test(text.slice(newline + 1, newline + 80));
}

const COLOR_SIGN =/#[0-9a-fA-F]{3,8}\b|0x[0-9a-fA-F]{6,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|\bColors?\.\w|\.(?:purple|indigo|pink|blue|red|green|orange|yellow|white|black|gray|grey)\b/;

// The text that holds the colors of the gradient named at `start`, so a color
// after it (the next CSS rule, a child element's style, the next statement)
// is never read as one of its stops (issue #67). Empty when the name is not a
// gradient definition, e.g. a type like GradientDrawable.Orientation.
function gradientScope(text, start, name) {
  // An element: <LinearGradient colors={...}>, <gradient android:startColor=.../>,
  // or an SVG <linearGradient> whose colors sit on its <stop> children. Other
  // children (an expo-linear-gradient's <Text>) are content, not stops.
  if (name.startsWith("<") || text[start - 1] === "<") {
    const end = tagEnd(text, start);
    if (end === -1) return text.slice(start, text.indexOf("\n", start) >>> 0);
    let scope = text.slice(start, end + 1);
    if (text[end - 1] !== "/") {
      const close = text.indexOf(`</${name.replace(/^</, "")}`, end);
      const body = text.slice(end + 1, close === -1 ? text.length : close);
      // tagEnd() skips "{...}", so a ">" in a JSX expression (offset={i > 0 ...})
      // does not cut the tag before its stopColor.
      for (const stop of matches(/<stop\b/i, body)) {
        const stopEnd = tagEnd(body, stop.index);
        scope += body.slice(stop.index, stopEnd === -1 ? body.length : stopEnd + 1);
      }
    }
    return scope;
  }
  // A call: linear-gradient(...), LinearGradient(colors: ...), Brush.linearGradient(...).
  const paren = start + name.length + (text.slice(start + name.length).match(/^\s*/)?.[0].length ?? 0);
  if (text[paren] !== "(") return "";
  const end = closeOf(text, paren);
  let scope = text.slice(start, end);
  if (COLOR_SIGN.test(scope.slice(name.length))) return scope;
  // A constructor that takes no colors (canvas createLinearGradient, Android
  // GradientDrawable()): they come in a Kotlin .apply { } block right after,
  // or in calls on the variable it is assigned to, for as long as that
  // variable holds it (until it is assigned again).
  const apply = /^\s*\.apply\s*\{/.exec(text.slice(end));
  if (apply) scope += text.slice(end, closeOf(text, end + apply[0].length - 1));
  // The assignment may sit on the line above: "const g =\n  ctx.create...".
  const assigned = /([A-Za-z_$][\w$]*)\s*=\s*(?:new\s+)?[\w$.]*$/.exec(text.slice(Math.max(0, start - 200), start));
  if (assigned) {
    // Identifier characters only, so "$" is the one character to escape. The
    // lookbehind is the identifier boundary: \b fails before "$g", and a
    // preceding "." would make it another object's member (other.g).
    const variable = assigned[1].replace(/\$/g, "\\$");
    const region = bindingRegion(text.slice(end), variable);
    for (const call of matches(new RegExp(`(?<![\\w$.])${variable}\\.(?:addColorStop|setColors)\\s*\\(|(?<![\\w$.])${variable}\\.colors\\s*=(?!=)`), region)) {
      const after = call.index + call[0].length;
      let tail;
      if (call[0].endsWith("(")) {
        tail = closeOf(region, after - 1);
      } else {
        // `.colors = intArrayOf(...)` may span lines: read the value through
        // its closing bracket, or to the end of the line for a plain value.
        const at = after + /^\s*(?:new\s+)?[\w$.]*\s*/.exec(region.slice(after))[0].length;
        tail = "([{".includes(region[at]) ? closeOf(region, at) : region.indexOf("\n", call.index) >>> 0;
      }
      scope += region.slice(call.index, tail);
    }
  }
  return scope;
}

// ---------- rules ----------
// Each rule gets ctx { code, stack, file } and returns indexes into code.

// A Swift file that imports AppKit or Cocoa outside any #if, and never imports
// UIKit, builds for macOS only: AppKit does not exist on iOS. macOS does not
// support Dynamic Type for third-party apps, so a fixed size there is not a
// tell. An import inside #if os(macOS) says nothing, since the rest of the
// file may build for iOS.
function macOnlySwift(code) {
  const imports = /^[ \t]*(?:@\w+[ \t]+)*(?:(?:public|package|internal|fileprivate|private)[ \t]+)?import[ \t]+(?:(?:class|struct|enum|protocol|typealias|func|var|let)[ \t]+)?(\w+)/;
  let depth = 0;
  let appKit = false;
  for (const line of code.split("\n")) {
    if (/^[ \t]*#if\b/.test(line)) depth++;
    else if (/^[ \t]*#endif\b/.test(line)) depth = Math.max(0, depth - 1);
    const m = imports.exec(line);
    if (!m) continue;
    if (m[1] === "UIKit") return false;
    if (depth === 0 && (m[1] === "AppKit" || m[1] === "Cocoa")) appKit = true;
  }
  return appKit;
}

function matchOpenBackward(code, closeIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i--) {
    const c = code[i];
    if (c === '"') {
      i--;
      while (i >= 0) {
        if (code[i] === '"') {
          let slashes = 0;
          while (i - 1 - slashes >= 0 && code[i - 1 - slashes] === "\\") slashes++;
          if (slashes % 2 === 0) break;
        }
        i--;
      }
      continue;
    }
    if (c === closeCh) depth++;
    else if (c === openCh && --depth === 0) return i;
  }
  return -1;
}

// True when the `.ignoresSafeArea` / `.edgesIgnoringSafeArea` at `index` sits
// on a background/decorative view (even across a multi-line call or modifier
// chain) or directly inside a `.background(...)` / `.background { ... }`.
function isBackgroundSafeArea(code, index) {
  const BG_CONSTRUCTOR = /^(?:Color|\w*Image|Rectangle|Divider|\w*Gradient)$/;
  // 1) Directly inside a still-open `.background(` or `.background {`.
  const limit = Math.max(0, index - 4000);
  let pDepth = 0;
  let bDepth = 0;
  for (let i = index - 1; i >= limit; i--) {
    const c = code[i];
    if (c === '"') {
      i--;
      while (i >= limit) {
        if (code[i] === '"') {
          let slashes = 0;
          while (i - 1 - slashes >= 0 && code[i - 1 - slashes] === "\\") slashes++;
          if (slashes % 2 === 0) break;
        }
        i--;
      }
      continue;
    }
    if (c === ")") pDepth++;
    else if (c === "(") {
      if (pDepth > 0) pDepth--;
      else {
        if (/\.background\s*$/.test(code.slice(Math.max(0, i - 32), i))) return true;
        break;
      }
    } else if (c === "}") bDepth++;
    else if (c === "{") {
      if (bDepth > 0) bDepth--;
      else {
        let head = i - 1;
        while (head >= 0 && /\s/.test(code[head])) head--;
        if (head >= 0 && code[head] === ")") {
          const open = matchOpenBackward(code, head, "(", ")");
          if (open !== -1) head = open - 1;
        }
        if (/\.background\s*$/.test(code.slice(Math.max(0, head - 31), head + 1))) return true;
        break;
      }
    }
  }
  // 2) Walk backwards through the receiver's modifier chain to its root view.
  let i = index - 1;
  let links = 0;
  while (i >= 0 && links++ < 64) {
    while (i >= 0 && /[\s?!]/.test(code[i])) i--;
    if (i < 0) return false;
    if (code[i] === ")") {
      const open = matchOpenBackward(code, i, "(", ")");
      if (open === -1) return false;
      let end = open - 1;
      while (end >= 0 && /\s/.test(code[end])) end--;
      let start = end;
      while (start >= 0 && /\w/.test(code[start])) start--;
      const name = code.slice(start + 1, end + 1);
      if (BG_CONSTRUCTOR.test(name)) return true;
      let dot = start;
      while (dot >= 0 && /\s/.test(code[dot])) dot--;
      if (dot >= 0 && code[dot] === ".") {
        i = dot - 1;
        continue;
      }
      return /background|Gradient/.test(name);
    }
    if (code[i] === "}") {
      const open = matchOpenBackward(code, i, "{", "}");
      if (open === -1) return false;
      let head = open - 1;
      while (head >= 0 && /\s/.test(code[head])) head--;
      if (head >= 0 && code[head] === ")") {
        const pOpen = matchOpenBackward(code, head, "(", ")");
        if (pOpen === -1) return false;
        head = pOpen - 1;
        while (head >= 0 && /\s/.test(code[head])) head--;
      }
      let start = head;
      while (start >= 0 && /\w/.test(code[start])) start--;
      let dot = start;
      while (dot >= 0 && /\s/.test(code[dot])) dot--;
      if (dot >= 0 && code[dot] === ".") {
        i = dot - 1;
        continue;
      }
      return false;
    }
    if (/\w/.test(code[i])) {
      let cur = i;
      while (cur >= 0 && /\w/.test(code[cur])) {
        let start = cur;
        while (start >= 0 && /\w/.test(code[start])) start--;
        const name = code.slice(start + 1, cur + 1);
        if (BG_CONSTRUCTOR.test(name) || /background|Gradient/.test(name)) return true;
        let dot = start;
        while (dot >= 0 && /\s/.test(code[dot])) dot--;
        if (dot < 0 || code[dot] !== ".") break;
        cur = dot - 1;
        while (cur >= 0 && /[\s?!]/.test(code[cur])) cur--;
      }
      return false;
    }
    return false;
  }
  return false;
}

const CSS_LENGTH_UNIT = "(?:px|rem|em|ex|ch|cap|ic|lh|rlh|vh|vw|vi|vb|vmin|vmax|svh|svw|svi|svb|svmin|svmax|lvh|lvw|lvi|lvb|lvmin|lvmax|dvh|dvw|dvi|dvb|dvmin|dvmax|cqw|cqh|cqi|cqb|cqmin|cqmax|cm|mm|q|in|pt|pc)";
const CSS_NUM_LENGTH = new RegExp(`^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?${CSS_LENGTH_UNIT}?$`, "i");
const CSS_TPL_LENGTH = new RegExp(`^\\$\\{.+\\}${CSS_LENGTH_UNIT}?$`, "i");
const CSS_MATH_FN = /^(?:calc|min|max|clamp|abs|sign|round|mod|rem|env)\(/i;
const CSS_SHADOW_KW = /^(?:inset|!important|none|inherit|initial|unset|revert|revert-layer)$/i;

function shadowTokens(layer) {
  const tokens = [];
  let paren = 0;
  let brace = 0;
  let start = -1;
  for (let i = 0; i <= layer.length; i++) {
    const c = layer[i];
    if (c === "(") {
      if (start === -1) start = i;
      paren++;
    } else if (c === ")" && paren > 0) {
      paren--;
    } else if (c === "$" && layer[i + 1] === "{") {
      if (start === -1) start = i;
      brace++;
      i++;
    } else if (c === "{" && brace > 0) {
      brace++;
    } else if (c === "}" && brace > 0) {
      brace--;
    } else if ((i === layer.length || /\s/.test(c)) && paren === 0 && brace === 0) {
      if (start !== -1) {
        tokens.push(layer.slice(start, i));
        start = -1;
      }
    } else if (start === -1 && i < layer.length && !/\s/.test(c)) {
      start = i;
    }
  }
  return tokens;
}

function glowLayers(list, stack) {
  const layers = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= list.length; i++) {
    const c = list[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if ((c === "," && depth === 0) || i === list.length) {
      layers.push(list.slice(start, i));
      start = i + 1;
    }
  }
  return layers.filter((layer) => {
    const tokens = shadowTokens(layer);
    const isFixedLength = (t) => CSS_NUM_LENGTH.test(t) || CSS_TPL_LENGTH.test(t) || CSS_MATH_FN.test(t);
    const hasNonVarColor = tokens.some((t) => !isFixedLength(t) && !CSS_SHADOW_KW.test(t) && !/^var\(/i.test(t));
    let colorVarIdx = -1;
    if (!hasNonVarColor) {
      colorVarIdx = tokens.findIndex((t) => /^var\(/i.test(t) && isGlowValue(t, stack));
      if (colorVarIdx === -1) {
        for (let i = tokens.length - 1; i >= 0; i--) {
          if (/^var\(/i.test(tokens[i])) { colorVarIdx = i; break; }
        }
      }
    }
    const lengths = tokens.filter((t, i) => isFixedLength(t) || (/^var\(/i.test(t) && i !== colorVarIdx));
    return lengths.length === 0 || (lengths.length >= 3 && (!CSS_NUM_LENGTH.test(lengths[2]) || parseFloat(lengths[2]) > 0));
  });
}

function isGlowValue(value, stack) {
  if (!value) return false;
  if (/black|gray|grey|shadow|\.primary\b|label|0x[0-9a-f]{2}000000|#000(?:000)?(?:[0-9a-f]{2})?\b|#000[0-9a-f]\b|rgba?\([\s_]*0(?:[\s_]*,[\s_]*|[\s_]+)0(?:[\s_]*,[\s_]*|[\s_]+)0/i.test(value)) return false;
  const named = /(?:\.|Colors\.|Color\.|\b)(?:system)?(purple|deepPurple|indigo|violet|pink|magenta|fuchsia|blue|cyan|teal|mint|sky|accentColor|accent)\b/i.test(value.replace(/\b(?:red|green|blue|alpha)\s*[:=]/g, ""));
  const hex = hexColors(value, stack).some(isSaturated);
  const rgbRe = /rgba?\([\s_]*(\d+(?:\.\d+)?)(%?)(?:[\s_]*,[\s_]*|[\s_]+)(\d+(?:\.\d+)?)(%?)(?:[\s_]*,[\s_]*|[\s_]+)(\d+(?:\.\d+)?)(%?)/g;
  let rgbSat = false;
  let rgb;
  while ((rgb = rgbRe.exec(value))) {
    const channels = [[rgb[1], rgb[2]], [rgb[3], rgb[4]], [rgb[5], rgb[6]]].map(([n, pct]) => (pct ? +n * 2.55 : +n));
    if (Math.max(...channels) - Math.min(...channels) > 60) { rgbSat = true; break; }
  }
  const spaces = [
    ...cssFunctionColors(value.replace(/\brgba?\([^)]*\)/gi, "")),
    ...swiftRgbColors(value.replace(/\bUIColor\(/g, "Color(")),
    ...composeColors(value),
    ...flutterColors(value),
  ].some(isSaturated);
  return named || hex || rgbSat || spaces;
}

const SCAN_BUDGET = 10_000_000;

function budgetedTagEnd(code, from, budget) {
  const end = walkTag(code, from);
  budget.spent += (end === -1 ? code.length : end) - from;
  return end === -1 ? code.indexOf(">", from) : end;
}

function ownScrollViewMaps(code, from, budget) {
  const tag = /(?<![\w.])<(?:Animated\.)?ScrollView\b|<\/(?:Animated\.)?ScrollView>/g;
  tag.lastIndex = from;
  let depth = 1;
  let skipDepth = 0;
  let ownFrom = from;
  let mapped = false;
  let m;
  while ((m = tag.exec(code))) {
    if (m[0][1] === "/") {
      if (skipDepth === depth) {
        skipDepth = 0;
        ownFrom = m.index + m[0].length;
      } else if (depth === 1) {
        budget.spent += m.index - from;
        return mapped || /\.map\(/.test(code.slice(ownFrom, m.index));
      }
      depth--;
      continue;
    }
    const end = budgetedTagEnd(code, m.index + m[0].length, budget);
    if (end === -1) continue;
    if (/\/\s*$/.test(code.slice(m.index + m[0].length, end))) continue;
    depth++;
    if (skipDepth === 0 && /\bhorizontal\b(?!\s*=\s*\{\s*false\s*\})/.test(code.slice(m.index, end + 1))) {
      if (/\.map\(/.test(code.slice(ownFrom, m.index))) mapped = true;
      skipDepth = depth;
    }
  }
  budget.spent += code.length - from;
  return false;
}

function hasHorizontalArg(call) {
  let depth = 0;
  let at = 0;
  for (const m of matches(/\bscrollDirection\s*:\s*Axis\.horizontal\b/, call)) {
    for (; at < m.index; at++) {
      if ("([{".includes(call[at])) depth++;
      else if (")]}".includes(call[at])) depth--;
    }
    if (depth === 1) return true;
  }
  return false;
}

function projectRelative(file) {
  const absolute = path.resolve(file);
  for (let dir = path.dirname(absolute); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "package.json"))) return path.relative(dir, absolute);
    if (path.dirname(dir) === dir) return file;
  }
}

function maskStrings(code, stack) {
  if (stack === "js" || stack === "web") {
    return code.replace(/(\{\s*)(?:"[^"\n]*"|'[^'\n]*'|`[^`]*`)(?=\s*\})/g, (m, open) => open + m.slice(open.length).replace(/[^\n]/g, " "));
  }
  return blankLiterals(code, stack);
}

function blankLiterals(code, stack, closedOnly = false) {
  const masked = code.split("");
  for (const literal of stringLiterals(code, stack)) {
    if (closedOnly && !literal.closed) continue;
    for (let i = literal.from; i < literal.from + literal.contents.length; i++) if (masked[i] !== "\n") masked[i] = " ";
  }
  return masked.join("");
}

function ownerTagName(code, index) {
  const from = Math.max(0, index - 2000);
  return containingTagName(code.slice(from, index + 4000), index - from);
}

const rules = [
  {
    id: "slop-gradient",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "Purple, indigo, or pink gradient: the default AI palette.",
    fix: "Use a flat surface from the theme. Keep a gradient only if it comes from the brand (logo, icon) and record that as a Keep line under Brand in .unslop-anything/chart.md.",
    find({ code, stack, file }) {
      const stem = path.basename(file).replace(/\.[^.]+$/, "");
      const lastWord = stem.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z\d]+/).filter(Boolean).pop();
      if (/^(?:icons?|logos?|brands?)$/i.test(lastWord || "")) return [];
      const hits = [];
      let spent = 0;
      for (const m of matches(/(?<!<\/)(?:LinearGradient|linearGradient|RadialGradient|radialGradient|AngularGradient|ConicGradient|MeshGradient|Brush\.(?:linear|radial|horizontal|vertical|sweep)Gradient|linear-gradient|radial-gradient|conic-gradient|GradientDrawable|<gradient\b)/, code)) {
        const lineStart = code.lastIndexOf("\n", m.index) + 1;
        if (/^\s*(?:import|export\s+\{|from)\b/.test(code.slice(lineStart, m.index))) continue;
        // Only the gradient's own stops count, not whatever follows it.
        const stops = gradientScope(code, m.index, m[0]);
        spent += stops.length;
        if (spent > SCAN_BUDGET) break;
        if ([...hexColors(stops, stack), ...cssFunctionColors(stops), ...flutterColors(stops), ...swiftRgbColors(stops), ...composeColors(stops)].some(isSlopHue) || SLOP_COLOR_NAME.test(stops)) hits.push(m.index);
      }
      // Tailwind: bg-gradient-to-r from-violet-600 to-fuchsia-500, and v4's bare bg-radial / bg-conic.
      for (const m of matches(/["'`][^"'`\n]*\bbg-(?:(?:gradient|linear)-|(?:radial|conic)(?=[-/!\s"'`]))[^"'`\n]*["'`]/, code)) {
        // The stops may sit in another string of the same cn(...) / clsx(...) call.
        let scope = m[0];
        const from = Math.max(0, m.index - 400);
        for (const c of matches(/\b(?:cn|cx|clsx|classnames|classNames|twMerge|twJoin)\s*\(/, code.slice(0, m.index))) {
          const open = c.index + c[0].length - 1;
          const close = callEnd(code, open, m.index + m[0].length);
          // The outermost call that holds the string: a nested clsx(...) keeps the outer stops.
          if (close > m.index) {
            scope = code.slice(open, close);
            break;
          }
        }
        // Arbitrary stops carry the color itself: from-[#7c3aed], from-[rgb(...)], from-[hsl(...)].
        const arbitrary = [...scope.matchAll(/\b(?:from|via|to)-\[([^\]]+)\]/g)].map((s) => s[1].replace(/_/g, " ")).join(" ");
        if (/\b(?:from|via|to)-(?:purple|violet|indigo|fuchsia|pink)-\d{2,3}\b/.test(scope) || [...hexColors(arbitrary, stack), ...cssFunctionColors(arbitrary)].some(isSlopHue)) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "gradient-text",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "Gradient-filled text.",
    fix: "Emphasize with weight or size from the type scale, in a solid theme color.",
    find({ code }) {
      const hits = [];
      const re = /<MaskedView|\bShaderMask\s*\(|\.foregroundStyle\(\s*(?:LinearGradient|\.linearGradient)|\.foregroundStyle\([^)]*Gradient|background-clip:\s*text|-webkit-background-clip:\s*text|\bbg-clip-text\b|\bforeground\s*:\s*\(?\s*Paint\(\s*\)(?:\s*\.\.(?!shader\b)\w+\s*=(?:[ \t]*\r?\n\s*(?=\S))?(?:[^;\n(),.\s]|[ \t]+(?!\s|\.\.)|\.(?!\.))*?(?:\((?:[^()]|\([^()]*\))*\)(?:[^;\n(),.\s]|[ \t]+(?!\s|\.\.)|\.(?!\.))*?)*?)*?\s*\.\.shader\s*=\s*\(?\s*(?:const\s+)?(?:\w+\.)?(?:(?:Linear|Radial|Sweep)Gradient\b|Gradient\.(?:linear|radial|sweep)\b)/;
      for (const m of matches(re, code)) hits.push(m.index);
      // Compose: only a brush passed to TextStyle/SpanStyle is gradient text.
      // Modifier.background(brush = ...) and Modifier.border(..., brush = ...)
      // are plain gradient surfaces, not text, so they stay with slop-gradient.
      for (const m of matches(/brush\s*=\s*Brush\.\w+Gradient/, code)) {
        if (isTextBrush(code, m.index)) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "template-theme",
    family: "looks-generated",
    severity: "noticeable",
    stacks: null,
    message: "The project template's default color is still the theme.",
    fix: "Pick the brand's own accent and define semantic roles (background, surface, text, accent, destructive). Ask first if that purple has become the brand.",
    find({ code, stack, file }) {
      const re = stack === "xml"
        ? /#(?:[fF]{2})?(?:6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC])\b/
        : /seedColor:\s*Colors\.deepPurple|0x[fF]{2}(?:6650[aA]4|[dD]0[bB][cC][fF][fF]|6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC])\b|#(?:6200[eE][eE]|3700[bB]3|[bB][bB]86[fF][cC]|0[aA]7[eE][aA]4|646[cC][fF]{2}|535[bB][fF]2)\b|<HelloWave\b|<ParallaxScrollView\b|Get started by editing|To get started, edit the|src\s*=\s*["']\/(?:next|vercel)\.svg["']|App-logo-spin|Edit\s*<code>\s*src\/App\.js\s*<\/code>\s*and save to reload/;
      // #646cff / #535bf2 are create-vite's starter link and hover colors,
      // #61dafb is Create React App's (App.css), fine in a React logo file.
      // One finding per file, like drawer-nav: the default tint and the
      // starter-screen components are the same leftover.
      const cra = stack === "css" && !/icon|logo|brand/i.test(path.basename(file || "")) ? /#61[dD][aA][fF][bB]\b/ : null;
      const hits = [matches(re, code).next(), cra && matches(cra, code).next()].filter((h) => h && !h.done).map((h) => h.value.index);
      return hits.length ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "default-font",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Inter is the only font: the default of generated websites.",
    fix: "Pick a type system for this product, or use the platform's system stack. Keep it if the brand chose it, and record that in .unslop-anything/chart.md.",
    find({ code }) {
      // Every family the file loads or sets first, with where Inter shows up.
      // One finding per file, on the first Inter, and none when a second
      // family is loaded too: a display face plus Inter for UI is a pairing.
      const inter = [];
      const others = new Set();
      const add = (name, index) => {
        const family = name.trim().replace(/^(["'])(.*)\1$/, "$2").trim().toLowerCase();
        if (!family || /^var\(|^(?:-apple-system|blinkmacsystemfont|system-ui|ui-[a-z-]+|serif|sans-serif|monospace|cursive|fantasy|math|emoji|inherit|initial|unset|revert|revert-layer)$/.test(family)) return;
        if (family === "inter" || family === "inter var") inter.push(index);
        else others.add(family);
      };
      for (const m of matches(/\bimport\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/, code)) {
        for (const name of m[1].split(",")) add(name.replace(/^\s*type\s+/, "").replace(/\s+as\s+\w+\s*$/, "").replace(/_/g, " "), m.index);
      }
      for (const m of matches(/["']next\/font\/local["']/, code)) others.add("next/font/local");
      for (const m of matches(/["']@fontsource(?:-variable)?\/([\w-]+)(?:\/[^"'\n]*)?["']/, code)) add(m[1].replace(/-/g, " "), m.index);
      // Google Fonts: css2 repeats family=, the old css API joins families with |.
      for (const m of matches(/fonts\.googleapis\.com\/css2?\?[^"')\s]*/, code)) {
        for (const f of m[0].matchAll(/(?:[?&]|&amp;)family=([^&]*)/g)) {
          for (const name of f[1].split(/\||%7C/i)) add(name.split(":")[0].replace(/\+|%20/g, " "), m.index);
        }
      }
      // The first family only: a quoted name, or plain text up to a comma or
      // the end of the declaration. Quotes and < > also end it, so an inline
      // style="font-family: Inter" stops at its own closing quote. An unquoted
      // name can span lines (Inter\n Tight is Inter Tight), so its whitespace
      // is collapsed. --font-family is a custom property, not a declaration.
      for (const m of matches(/(?<![\w-])font-family\s*:\s*("[^"\n]*"|'[^'\n]*'|[^,;{}"'<>]*)/, code)) add(m[1].replace(/!\s*important\s*$/i, "").replace(/\s+/g, " "), m.index);
      for (const m of matches(/\bfontFamily\s*:\s*\[?\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/, code)) add((m[1] ?? m[2] ?? m[3]).split(",")[0], m.index);
      return inter.length && !others.size ? [Math.min(...inter)] : [];
    },
  },
  {
    id: "glow-shadow",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Colored glow shadow.",
    fix: "Shadows carry depth, not color: use the platform elevation or a soft neutral shadow, or remove it.",
    find({ code, stack }) {
      const hits = [];
      // text-shadow is layered like box-shadow (#200); textShadowColor is React
      // Native's text glow (#201); a filter drop-shadow() is one shadow (#199).
      for (const m of matches(/\.shadow\(\s*color:\s*((?:[^,()]|\((?:[^()]|\([^()]*\))*\))+)|(?:shadowColor|textShadowColor)\s*[:=]\s*["']?((?:[^"',;\n}()]|\((?:[^()\n]|\([^()\n]*\))*\))+)|(?:ambientColor|spotColor)\s*=\s*((?:[^,()\n]|\((?:[^()\n]|\([^()\n]*\))*\))+)|\b(?:BoxShadow|Shadow)\(\s*color:\s*((?:[^,()\n]|\((?:[^()\n]|\([^()\n]*\))*\))+)|(?:box|text)-shadow:\s*((?:[^;\n]|(?<=,[ \t\r]*)\n)+)|\bshadow-((?:purple|violet|indigo|pink|fuchsia|blue|cyan|teal|sky)-\d{2,3})\b|\bshadow-\[([^\]\n]+)\]|\bdrop-shadow\(((?:[^()\n]|\([^()\n]*\))*)\)|\b(?:box|text)Shadow\s*:\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`)/, code)) {
        const raw = m.slice(1).find(Boolean) || "";
        const layers = m[5] || m[7] || m[9] || m[10] || m[11] ? glowLayers(raw.replace(/_/g, " "), stack) : raw ? [raw] : [];
        if (layers.some((value) => isGlowValue(value, stack))) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "status-dot",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Small colored dot. Decorative dots next to labels are a common generated tell.",
    fix: "Keep it only if it shows a real status the user acts on, with a text label or shape, never color alone. Otherwise delete it.",
    find({ code, stack }) {
      const hits = [];
      const small = (n) => n >= 3 && n <= 12;
      if (stack === "js" || stack === "web") {
        for (const m of matches(/\bwidth:\s*(\d{1,2})\b/, code)) {
          const n = +m[1];
          if (!small(n)) continue;
          const around = code.slice(Math.max(0, m.index - 120), m.index + 160);
          const radius = /borderRadius:\s*(\d+)/.exec(around);
          if (new RegExp(`height:\\s*${n}\\b`).test(around) && radius && +radius[1] >= n / 2) hits.push(m.index);
        }
        for (const m of matches(/["'`][^"'`\n]*\b(?:[wh]|size)-(?:1|1\.5|2|2\.5|3)\b[^"'`\n]*["'`]/, code)) {
          const dim = "(?:1|1\\.5|2|2\\.5|3)\\b";
          const both = new RegExp(`\\bw-${dim}`).test(m[0]) && new RegExp(`\\bh-${dim}`).test(m[0]);
          if (/\brounded-full\b/.test(m[0]) && (both || new RegExp(`\\bsize-${dim}`).test(m[0]))) hits.push(m.index);
        }
        // Arbitrary Tailwind sizes: w-[6px] h-[6px] and size-[8px] with rounded-full.
        // The lookbehind keeps min-w-[8px] and max-h-[8px] from supplying a dimension.
        const tailwindSize = (name) => new RegExp(`(?<![-\\w])${name}-\\[(\\d+(?:\\.\\d+)?)px\\]`);
        for (const m of matches(/["'`][^"'`\n]*\b(?:[wh]|size)-\[\d+(?:\.\d+)?px\][^"'`\n]*["'`]/, code)) {
          if (!/\brounded-full\b/.test(m[0])) continue;
          const w = tailwindSize("w").exec(m[0]);
          const h = tailwindSize("h").exec(m[0]);
          const s = tailwindSize("size").exec(m[0]);
          const width = w ? +w[1] : s ? +s[1] : NaN;
          const height = h ? +h[1] : s ? +s[1] : NaN;
          if (small(width) && width === height) hits.push(m.index);
        }
      }
      if (stack === "css" || stack === "web") {
        // Plain CSS declarations in one rule or one inline style attribute.
        // Resolve overrides by source order and !important before measuring, so
        // min-/max- prefixes and nested rules cannot supply a dimension or radius.
        const num = "(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
        const valueRx = new RegExp(`^(${num})(px|rem|%)$`, "i");
        const parse = (v) => {
          const m = valueRx.exec(v.trim());
          return m ? { n: +m[1], unit: m[2].toLowerCase() } : null;
        };
        const px = (v, unit) => (unit === "rem" ? v * 16 : v);
        const effective = (text, prop) => {
          const re = new RegExp(`(?:^|[;{])\\s*(?<![-\\w])${prop}\\s*:\\s*([^;}]+)`, "gi");
          let best = null;
          for (const m of matches(re, text)) {
            const important = /!\s*important\b/i.test(m[1]);
            const d = { raw: m[1].replace(/!\s*important\b/i, "").trim(), important };
            if (!best || (d.important && !best.important) || d.important === best.important) best = d;
          }
          return best;
        };
        const measure = (d) => {
          if (!d) return NaN;
          const p = parse(d.raw);
          if (!p || p.unit === "%") return NaN;
          return px(p.n, p.unit);
        };
        const scope = (index) => {
          const open = code.lastIndexOf("{", index);
          if (open === -1 || code.lastIndexOf("}", index) > open) {
            const a = code.lastIndexOf("style=", index);
            if (a === -1) return null;
            const q = code[a + 6];
            if (q !== '"' && q !== "'") return null;
            const to = code.indexOf(q, a + 7);
            if (to === -1 || to < index) return null;
            return { text: code.slice(a + 7, to), key: "s" + a };
          }
          const key = "b" + open;
          if (seen.has(key)) return { key };
          let stop = open + 1;
          while (stop < code.length && code[stop] !== "{" && code[stop] !== "}") stop++;
          return { text: code.slice(open + 1, stop), key };
        };
        const round = (d, w) => {
          if (!d) return false;
          const groups = d.raw.split("/").map((g) => g.trim().split(/\s+/).filter(Boolean));
          if (!groups.length || groups.some((g) => !g.length)) return false;
          return groups.every((g) => {
            const corners = g.length === 1 ? [g[0], g[0], g[0], g[0]]
              : g.length === 2 ? [g[0], g[1], g[0], g[1]]
              : g.length === 3 ? [g[0], g[1], g[2], g[1]]
              : g.length === 4 ? g : null;
            return corners && corners.every((c) => {
              const p = parse(c);
              if (!p) return false;
              return p.unit === "%" ? p.n >= 50 : px(p.n, p.unit) >= w / 2;
            });
          });
        };
        const seen = new Set();
        const widthRx = new RegExp(`(?:^|[;{"'])\\s*(?<![-\\w])width\\s*:\\s*[^;}]+`, "gi");
        for (const m of matches(widthRx, code)) {
          const r = scope(m.index);
          if (!r || seen.has(r.key)) continue;
          seen.add(r.key);
          const w = measure(effective(r.text, "width"));
          if (!small(w)) continue;
          if (measure(effective(r.text, "height")) !== w) continue;
          if (round(effective(r.text, "border-radius"), w)) hits.push(m.index + m[0].search(/width/i));
        }
      }
      if (stack === "swift") {
        for (const m of matches(/\bCircle\(\)/, code)) {
          const f = /^[\s\S]{0,200}?\.frame\(\s*width:\s*(\d+(?:\.\d+)?)\s*,\s*height:\s*(\d+(?:\.\d+)?)/.exec(code.slice(m.index, m.index + 260));
          if (f && small(+f[1]) && +f[1] === +f[2]) hits.push(m.index);
        }
      }
      if (stack === "kotlin") {
        for (const m of matches(/\.size\(\s*(\d+)\.dp\s*\)/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          if (small(+m[1]) && /CircleShape/.test(around)) hits.push(m.index);
        }
      }
      if (stack === "dart") {
        for (const m of matches(/BoxShape\.circle/, code)) {
          const around = code.slice(Math.max(0, m.index - 220), m.index + 120);
          const w = /width:\s*(\d+(?:\.\d+)?)/.exec(around);
          if (w && small(+w[1])) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "nested-cards",
    family: "looks-generated",
    severity: "noticeable",
    stacks: ["js", "kotlin", "dart", "web"],
    message: "A card inside a card.",
    fix: "Keep one container level. Group inner content with spacing, a divider, or a list section instead.",
    find({ code: source, stack }) {
      const hits = [];
      const budget = { spent: 0 };
      const code = maskStrings(source, stack);
      if (stack === "js" || stack === "web") {
        // Vuetify's v-card, Angular Material's mat-card, Quasar's q-card and Element Plus's el-card nest like ion-card (#202, #228).
        // Naive UI's n-card and Ant Design Vue's a-card nest like ion-card too (#266).
        // So does PrimeNG's p-card (#280).
        // NG-ZORRO's nz-card nests the same way (#326).
        // Shoelace's sl-card web component too (#342).
        // TDesign's t-card / TCard nest the same way (#343).
        // Chakra UI v3's Card.Root is the card itself; its Card.Header/Body/Footer parts are not (#305).
        for (const m of matches(/<(Card\.Root|Card|IonCard|ion-card|VCard|v-card|mat-card|QCard|q-card|ElCard|el-card|NCard|n-card|ACard|a-card|p-card|nz-card|sl-card|TCard|t-card)(?=[\s/>])/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (end === -1) continue;
          if (/\/\s*$/.test(code.slice(m.index + m[0].length, end))) continue;
          const tag = m[1];
          const innerTags = tag === "t-card" || tag === "TCard" ? ["t-card", "TCard"] : [tag];
          if (containsNestedTag(code, end + 1, tag, innerTags)) hits.push(m.index);
        }
        // Plain HTML and Tailwind write the card as a class (#414): Bootstrap's card, or
        // rounded + border/ring-1 + shadow/bg-card, the soft bordered box of tells.md section 6.
        for (const m of matches(/<([A-Za-z][\w:.-]*)(?=\s)/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const end = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (end === -1) continue;
          const attributes = code.slice(m.index + m[0].length, end);
          if (/\/\s*$/.test(attributes) || !isClassCard(m[1], attributes)) continue;
          if (containsNestedTag(code, end + 1, m[1], isClassCard)) hits.push(m.index);
        }
      } else {
        // Flutter's Material 3 named constructors Card.filled( and Card.outlined( are cards too (#356).
        const card = /\b(?:Elevated|Outlined|Filled)?Card(?:\.(?:filled|outlined))?\s*[({]/;
        for (const m of matches(card, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          let end = closeOf(code, open);
          const lambda = /^\s*\{/.exec(code.slice(end));
          if (code[open] === "(" && lambda) end = closeOf(code, end + lambda[0].length - 1);
          budget.spent += end - open;
          if (card.test(code.slice(open + 1, end - 1))) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "glass-everywhere",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Blur and glass used on several surfaces in one file.",
    fix: "Keep system materials behind bars and sheets. Make content surfaces opaque.",
    find({ code }) {
      // Tailwind: backdrop-blur, backdrop-blur-<size> and backdrop-blur-[...]
      // count as blur surfaces. backdrop-blur-none removes the blur, so it
      // does not count. backdropFilter in a JS style object counts the same
      // way, except backdropFilter: "none". CSS `backdrop-filter: none` (and the
      // -webkit- form) removes the blur as well.
      const all = [...matches(/\.(?:ultraThin|thin|regular|thick|ultraThick)Material\b|<BlurView\b|backdrop-filter(?!\s*:\s*none\b)|BackdropFilter\(|ImageFilter\.blur|\.glassEffect\(|\bbackdrop-blur(?!-none\b)|\bbackdropFilter\b(?!\s*:\s*["'`]none["'`])/, code)];
      // A `-webkit-backdrop-filter` written next to the standard property is
      // the same blur surface, not a second one (#298): the `backdrop-filter`
      // inside `-webkit-backdrop-filter` already matches, so a standard
      // `backdrop-filter` that follows the prefixed declaration in the same
      // rule is dropped, and likewise a prefixed declaration that follows the
      // standard one, so the pair counts once in either order. A lone
      // prefixed declaration still counts.
      const surfaces = all.filter((m) => {
        if (/supports-\[$|@supports\b[^{};]*$/.test(code.slice(Math.max(0, m.index - 300), m.index))) return false;
        if (code.slice(m.index - 8, m.index) === "-webkit-") {
          return !/(?<!-webkit-)backdrop-filter\s*:(?!\s*none\b)[^{}<]*$/.test(code.slice(0, m.index - 8));
        }
        return !/-webkit-backdrop-filter\s*:(?!\s*none\b)[^{}<]*$/.test(code.slice(0, m.index));
      });
      return surfaces.length >= 3 ? [surfaces[0].index] : [];
    },
  },
  {
    id: "sparkle-icon",
    family: "looks-generated",
    severity: "minor",
    stacks: null,
    message: "Sparkle icon. It usually marks an AI feature or stands in for meaning.",
    fix: "Use an icon that names the action, or a text label. If it marks an AI feature, make sure that feature is not in the way of the core task.",
    find({ code, stack }) {
      // SF Symbols are often derived from "sparkle"/"sparkles" or
      // "wand.and.stars"/"wand.and.sparkles", for example
      // "sparkles.rectangle.stack" and "wand.and.stars.inverse". Iconify
      // names take the form "<set>:sparkles?" or the Nuxt "i-<set>-sparkles?".
      // Check the complete string literal so a quoted symbol is only flagged
      // when the literal is exactly that symbol; substrings and apostrophes
      // inside longer text stay quiet.
      const symbol = /^(?:sparkles?(?:\.[a-z0-9._-]+)?|wand\.and\.(?:stars|sparkles)(?:\.[a-z0-9._-]+)?|[a-z0-9-]+:sparkles?|i-[a-z0-9-]+-sparkles?|wand-magic-sparkles)$/;
      // Fluent UI names its sparkle SparkleRegular, SparkleFilled, or sized like Sparkle24Regular (#324).
      // Material Design Icons (@mdi/font, @mdi/js, Vuetify, MaterialCommunityIcons) call it
      // creation (#357). That is an ordinary word, so only mdi-creation, mdiCreation and an
      // icon or name attribute count, as drawer-nav does for name="menu". A name attribute
      // counts only on an icon component (MaterialCommunityIcons, ion-icon), since
      // <input name="creation"> names a form field.
      // A value in braces must be the whole expression: {"creation"}, not {"creation" + "Date"}.
      const mdi = /(?<![\w-])mdi-creation(?:-outline)?(?![\w-])|\bmdiCreation(?:Outline)?\b|\b(name|icon)\s*=\s*(?:["']creation(?:-outline)?["']|\{\s*["']creation(?:-outline)?["']\s*\})/;
      // Ionicons names its variants sparkles, sparkles-outline and sparkles-sharp (#376). The
      // hyphen suffix is only a name on an icon, so a name or icon attribute needs an icon tag,
      // as with mdi. A React import from "ionicons/icons" names the camelCase variants.
      const ionicons = /(?<![\w:-])(\[(?:name|icon)\]|(?:name|icon))(?![\w:-])\s*=\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\{[^{}]*\})/;
      const ioniconsImport = /\bimport\s*\{([^}]*)\}\s*from\s*["']ionicons\/icons["']/;
      const re = /\bauto_awesome\b|\bAutoAwesome(?:Outlined|Rounded|Sharp|TwoTone)?(?:Icon)?\b|\bSparkles\b|\bSparklesIcon\b|\bSparkle\b|\bSparkleIcon\b|\bSparkles?FillIcon\b|\bSparks(?:Solid)?\b|\bIconSparkles\b|\bWandSparkles\b|\bWandSparklesIcon\b|✨|\b(?:Hi(?:Outline|Mini)?|Lu|Tb|Pi|Bs|Io|Ri)Sparkles?(?:Fill|Line|Outline|Sharp|Bold|Duotone|Light|Thin)?\b|\bRiSparkling(?:2)?(?:Fill|Line)?\b|\bMd(?:Outline|Round|Sharp|TwoTone)?AutoAwesome\b|\bfa(?:WandMagic)?Sparkles\b|(?<![\w-])fa-(?:wand-magic-)?sparkles(?![\w-])|(?<![\w-])ri-sparkling(?:-2)?-(?:line|fill)(?![\w-])|\bBsStars\b|(?<![\w-])bi-stars(?![\w-])|\bSparkle(?:\d{2})?(?:Regular|Filled)\b|\bWand2(?:Icon)?\b|\bStarsIcon\b|\bLucideStars\b|\bAutoFix(?:High|Normal|Off)(?:Outlined|Rounded|Sharp|TwoTone)?(?:Icon)?\b|\bMd(?:Outline|Round|Sharp|TwoTone)?AutoFix(?:High|Normal|Off)\b|\bauto_fix_(?:high|normal|off)\b/;
      const hits = [...matches(re, code)].map((m) => m.index);
      // Lucide's Stars is an alias of Sparkles (#408), but "Stars" is also a plain word and a
      // common rating component. It counts in a Lucide import, and as a <Stars> tag only in a
      // file that imports it from Lucide.
      const lucideImport = /\bimport\s*\{([^}]*)\}\s*from\s*["'](?:lucide-react|lucide-react-native|lucide-vue-next|lucide-svelte|@lucide\/[\w-]+)["']/;
      let lucideStars = false;
      for (const m of matches(lucideImport, code)) {
        let offset = m[0].indexOf("{") + 1;
        for (const specifier of m[1].split(",")) {
          const star = /^\s*Stars(?:\s+as\s+([\w$]+))?\s*$/.exec(specifier);
          if (star) {
            hits.push(m.index + offset + specifier.search(/\S/));
            // Only an unaliased import binds the local name Stars.
            if (!star[1]) lucideStars = true;
          }
          offset += specifier.length + 1;
        }
      }
      if (lucideStars) for (const m of matches(/<Stars\b/, code)) hits.push(m.index);
      let owners = 0;
      for (const pattern of [mdi, ionicons]) {
        for (const m of matches(pattern, code)) {
          if (pattern === ionicons && !exactIoniconSparkleValue(
            m[0].slice(m[0].indexOf("=") + 1), m[1].startsWith("[")
          )) continue;
          if (pattern === mdi ? m[1] === "name" : pattern === ionicons) {
            // `name` and Ionicons attributes only count on icon components.
            if (pattern === ionicons && ++owners > 100) continue;
            const tagName = pattern === ionicons
              ? ownerTagName(code, m.index)
              : [...code.slice(Math.max(0, m.index - 2000), m.index).matchAll(/<([A-Za-z][\w.:-]*)/g)].pop()?.[1];
            if (!/icon/i.test(tagName ?? "")) continue;
          }
          hits.push(m.index);
        }
      }
      for (const m of matches(ioniconsImport, code)) {
        let offset = m[0].indexOf("{") + 1;
        for (const specifier of m[1].split(",")) {
          if (/^\s*sparkles(?:Outline|Sharp)?(?:\s+as\s+[\w$]+)?\s*$/.test(specifier)) {
            hits.push(m.index + offset + specifier.search(/\S/));
          }
          offset += specifier.length + 1;
        }
      }

      for (const literal of stringLiterals(code, stack)) {
        if (symbol.test(literal.contents)) hits.push(literal.start);
      }

      return hits.sort((a, b) => a - b);
    },
  },
  {
    id: "default-lucide",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web"],
    message: "Lucide's generic feature icons (Zap, Rocket, Shield...) at the default stroke (first import in this file).",
    fix: "Pick icons that name the action, not the mood. If the set should stay, give it a house style (stroke width, size) instead of the defaults. If the stroke is already set globally on .lucide in CSS, add default-lucide to ignoreRules in .unslop-anything/config.json.",
    find({ code }) {
      // Reported once per file, like transition-all: the tell is a grid of
      // three or more stock feature icons, not one icon. Sparkles is left
      // to sparkle-icon. A name counts only as a whole name, with Lucide's
      // `...Icon` and `Lucide...` aliases, so ShieldOff or Stars stay quiet.
      // A stroke set on the file's own hand-drawn <svg> or <path> says
      // nothing about the Lucide icons, so those tags are blanked first.
      // An attribute expression holding JSX (children={<Zap ... />}) is
      // kept, since the icons inside it carry their own stroke.
      let strokes = code;
      const plainSvg = /<(?:svg|g|path|circle|rect|line|polyline|polygon|ellipse|use|image|text|tspan|textPath|symbol|marker|defs|clipPath|mask|pattern)(?=[\s/>])/;
      for (const m of matches(plainSvg, code)) {
        let kept = [];
        const keep = (open, close) => {
          if (/<[A-Za-z]/.test(code.slice(open, close))) kept.push([open, close]);
        };
        let end = jsxTagEnd(code, m.index + 1, keep);
        if (end === -1) {
          kept = [];
          end = tagEnd(code, m.index + 1, keep);
        }
        if (end === -1) continue;
        let blank = " ".repeat(end - m.index);
        for (const [open, close] of kept) {
          blank = blank.slice(0, open - m.index) + code.slice(open, close) + blank.slice(close - m.index);
        }
        strokes = strokes.slice(0, m.index) + blank + strokes.slice(end);
      }
      if (/(?<![\w-])(?:strokeWidth|stroke-width|absoluteStrokeWidth)(?![\w-])/.test(strokes)) return [];
      const feature = /^(?:Lucide)?(Zap|Rocket|Shield|ShieldCheck|TrendingUp|Target|Award|Layers|Cpu)(?:Icon)?$/;
      const re = /\bimport\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["'](?:lucide-(?:react|react-native|vue-next|svelte|angular|preact|solid)|@lucide\/(?:vue|svelte|astro))["']/;
      const names = new Set();
      let first = -1;
      for (const m of matches(re, code)) {
        if (first === -1) first = m.index;
        for (const specifier of m[1].split(",")) {
          const name = /^\s*(?:type\s+)?([\w$]+)/.exec(specifier)?.[1];
          const base = name && feature.exec(name)?.[1];
          if (base) names.add(base);
        }
      }
      return names.size >= 3 ? [first] : [];
    },
  },
  {
    id: "emoji-icon",
    family: "looks-generated",
    severity: "minor",
    stacks: ["swift", "kotlin", "dart", "js", "web", "xml"],
    message: "Emoji in interface text, often standing in for an icon.",
    fix: "Use the platform icon set (SF Symbols, Material Symbols) with an accessibility label, or drop it.",
    find({ code }) {
      // Only emoji sitting beside a word, as in "🚀 Fast" or "Video 📺". Emoji
      // pickers, reactions and user content are left alone.
      // A number or an interpolated value counts as the label too when a word
      // follows it, as in "🔥 0-day streak" and `🔥 ${streak}-day streak`.
      const value = String.raw`(?:\d[\d,.]*|\$\{[^}\n]{1,40}\}|\{[^{}\n]{1,40}\})[-\s]?\p{L}{2,}`;
      const emoji = String.raw`(\p{Emoji_Presentation}|\p{Extended_Pictographic}️)`;
      const re = new RegExp(
        String.raw`(?<!\p{L})${emoji}\s?(?:\p{L}{2,}|${value})|\p{L}{2,}\s?${emoji}`,
        "u",
      );
      const hits = [];
      for (const m of matches(re, code)) {
        if ((m[1] || m[2]) === "✨") continue; // reported by sparkle-icon
        const lineStart = code.lastIndexOf("\n", m.index) + 1;
        if (/\b(?:console|logger|log)\.\w+\(|new Response\(|throw new/.test(code.slice(lineStart, m.index))) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "unvirtualized-list",
    family: "performance",
    severity: "noticeable",
    stacks: ["js", "swift", "kotlin", "dart"],
    message: "A list built by mapping items inside a plain scroll container. Every row renders up front.",
    fix: "Use the virtualized list: FlatList or FlashList, List or LazyVStack, LazyColumn, ListView.builder. Then profile scrolling on a real device.",
    find({ code, stack }) {
      const hits = [];
      if (stack === "js" && /ScrollView/.test(code)) {
        const budget = { spent: 0 };
        code = blankLiterals(code, stack);
        for (const m of matches(/(?<![\w.])<(?:Animated\.)?ScrollView\b/, code)) {
          if (budget.spent > SCAN_BUDGET) break;
          const openEnd = budgetedTagEnd(code, m.index + m[0].length, budget);
          if (openEnd === -1) continue;
          if (/\/\s*$/.test(code.slice(m.index + m[0].length, openEnd))) continue;
          // Horizontal scrollers are usually short chip rows and carousels.
          const props = code.slice(m.index, openEnd + 1);
          if (/\bhorizontal\b(?!\s*=\s*\{\s*false\s*\})/.test(props)) continue;
          if (ownScrollViewMaps(code, openEnd + 1, budget)) hits.push(m.index);
        }
      }
      let spent = 0;
      if (stack === "swift") {
        for (const m of matches(/\bScrollView\b[^{\n]*\{\s*VStack\b/, code)) {
          if (spent > SCAN_BUDGET) break;
          const open = code.indexOf("{", m.index);
          const close = closeOf(code, open);
          spent += close - open;
          if (/\bForEach\b/.test(code.slice(open, close))) hits.push(m.index);
        }
      }
      if (stack === "kotlin") {
        for (const m of matches(/\bColumn\s*\(/, code)) {
          if (spent > SCAN_BUDGET) break;
          const headEnd = closeOf(code, m.index + m[0].length - 1);
          spent += headEnd - m.index;
          const head = code.slice(m.index, headEnd);
          if (!/verticalScroll/.test(head)) continue;
          const bodyOpen = code.indexOf("{", m.index + head.length);
          if (bodyOpen === -1 || bodyOpen - (m.index + head.length) > 5) continue;
          const bodyEnd = closeOf(code, bodyOpen);
          spent += bodyEnd - bodyOpen;
          if (/\.forEach\b|\bfor\s*\(/.test(code.slice(bodyOpen, bodyEnd))) hits.push(m.index);
        }
      }
      if (stack === "dart") {
        const scroller = /\bSingleChildScrollView\s*\(|\bListView\s*\(/g;
        for (const m of matches(scroller, code)) {
          if (spent > SCAN_BUDGET) break;
          const open = m.index + m[0].length - 1;
          const close = closeOf(code, open);
          spent += close - open;
          let body = code.slice(open, close);
          if (hasHorizontalArg(body)) continue;
          for (const inner of [...matches(scroller, body)].reverse()) {
            const innerOpen = inner.index + inner[0].length - 1;
            const innerEnd = closeOf(body, innerOpen);
            spent += innerEnd - inner.index;
            if (spent > SCAN_BUDGET) break;
            if (hasHorizontalArg(body.slice(innerOpen, innerEnd))) {
              body = body.slice(0, inner.index) + body.slice(inner.index, innerEnd).replace(/[^\n]/g, " ") + body.slice(innerEnd);
            }
          }
          if (/children:/.test(body) && /\.map\(|(?:[\[,]|\belse)\s*for\s*\(/.test(body)) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "fixed-text-size",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["swift", "js", "dart", "xml"],
    message: "Text that ignores the user's text size setting.",
    fix: "Use platform text styles (.body, MaterialTheme.typography, textTheme) or scale custom sizes (relativeTo:, UIFontMetrics, sp). Then check the screen at the largest size.",
    find({ code, stack }) {
      if (stack === "swift") {
        if (macOnlySwift(code)) return [];
        const hits = [...matches(/\.system\(\s*size:|\.custom\(\s*"[^"]*"\s*,\s*size:\s*[\d.]+\s*\)/, code)].map((m) => m.index);
        if (!/UIFontMetrics|adjustsFontForContentSizeCategory/.test(code)) {
          for (const m of matches(/UIFont\.(?:systemFont|boldSystemFont)\(\s*ofSize:|UIFont\(\s*name:/, code)) hits.push(m.index);
        }
        return hits;
      }
      const re = {
        js: /allowFontScaling\s*[=:]\s*\{?\s*false|maxFontSizeMultiplier\s*[=:]\s*\{?\s*1(?:\.0+)?(?![\d.])/,
        dart: /textScaleFactor:\s*1(?:\.0+)?(?![\d.])|TextScaler\.noScaling|textScaler:\s*(?:const\s+)?TextScaler\.linear\(\s*1(?:\.0)?\s*\)/,
        xml: /android:textSize="\d+(?:\.\d+)?(?:dp|px|dip)"/,
      }[stack];
      return [...matches(re, code)].map((m) => m.index);
    },
  },
  {
    id: "back-gesture",
    family: "native-fit",
    severity: "noticeable",
    stacks: ["swift", "js", "kotlin", "dart", "xml"],
    message: "System back gesture disabled, hidden, or handled the deprecated way.",
    fix: "Keep edge-swipe back on iOS and predictive back on Android. Guard only real data loss (PopScope, OnBackPressedCallback, usePreventRemove) and say why.",
    find({ code, stack }) {
      const re = {
        swift: /interactivePopGestureRecognizer\??\.isEnabled\s*=\s*false|\.navigationBarBackButtonHidden\(\s*(?:true)?\s*\)/,
        js: /gestureEnabled\s*[:=]\s*\{?\s*false|fullScreenGestureEnabled\s*[:=]\s*\{?\s*false/,
        kotlin: /override\s+fun\s+onBackPressed\s*\(/,
        dart: /\bWillPopScope\s*\(/,
        xml: /android:enableOnBackInvokedCallback="false"/,
      }[stack];
      return [...matches(re, code)].map((m) => m.index);
    },
  },
  {
    id: "drawer-nav",
    family: "native-fit",
    severity: "noticeable",
    stacks: null,
    platforms: ["mobile", "universal"],
    message: "Hamburger menu or navigation drawer. It hides the top destinations behind a tap.",
    fix: "Ask first. Use tabs for three to five peer destinations; keep a drawer only for many destinations or a large-screen rail.",
    find({ code }) {
      const re = /["']line\.(?:3\.horizontal|horizontal\.3)["']|\bIcons\.(?:Default\.|Filled\.|Outlined\.|Rounded\.|Sharp\.)?Menu\b|\bIcons\.menu(?:_rounded|_outlined|_sharp)?\b|\bCupertinoIcons\.(?:bars|line_horizontal_3)\b|\b(?:name|icon)=["'](?:menu(?:-outline|-sharp)?|bars)["']|\bcreateDrawerNavigator\b|from\s+["']expo-router\/drawer["']|\b(?:(?:Modal|Dismissible)NavigationDrawer|ModalDrawer)\s*\(|\b(?:drawer|endDrawer):\s*(?:const\s+)?\w*Drawer\b|<ion-menu\b|<IonMenu(?:Button|Toggle)?\b|<(?:q-drawer|QDrawer)(?![\w-])|<(?:mat-sidenav|mat-drawer)(?![\w-])|<(?:v-navigation-drawer|VNavigationDrawer)(?![\w-])|\bBars3(?:BottomLeft|BottomRight|CenterLeft)?Icon\b|\bIconMenu2\b|<(?:androidx\.drawerlayout\.widget|android\.support\.v4\.widget)\.DrawerLayout\b/;
      const formField = /^(?:input|select|textarea|option|form|button|fieldset|output|meta|iframe|object|param|map|slot|details)$/i;
      for (const m of matches(re, code)) {
        if (/^(?:name|icon)=/.test(m[0]) && formField.test(ownerTagName(code, m.index) ?? "")) continue;
        return [m.index];
      }
      return [];
    },
  },
  {
    id: "hover-only",
    family: "native-fit",
    severity: "minor",
    stacks: ["js", "web", "css"],
    platforms: ["mobile"],
    message: "Hover behavior in a touch app. Nobody hovers on a phone.",
    fix: "Make the information or control visible without hover, or guard it with @media (hover: hover) for pointer devices only.",
    find({ code }) {
      if (/hover:\s*hover/.test(code)) return [];
      return [...matches(/\bonHoverIn\b|\bonMouseEnter\b|\bonMouseOver\b|:hover\b/, code)].map((m) => m.index);
    },
  },
  {
    id: "keyboard-cover",
    family: "interaction",
    severity: "minor",
    stacks: ["js"],
    platforms: ["mobile", "universal"],
    message: "Screen with a text input and no keyboard handling. The keyboard may cover the field.",
    fix: "Use KeyboardAvoidingView, automaticallyAdjustKeyboardInsets, or the project's keyboard library, and set keyboardShouldPersistTaps on the scroll view. Check it on a small phone.",
    find({ code, file }) {
      const input = /<TextInput\b/.exec(code);
      if (!input) return [];
      const where = projectRelative(file).replace(/\\/g, "/");
      const name = path.basename(where).replace(/\.[^.]+$/, "");
      const screenPath = /(?:^|\/)screens\//.test(where) || /Screen$/.test(name) || (/(?:^|\/)app\//.test(where) && !name.startsWith("_"));
      if (!screenPath && !/<(?:ScrollView|FlatList|FlashList|SafeAreaView|KeyboardAwareScrollView)\b/.test(code)) return [];
      if (/KeyboardAvoidingView|KeyboardAware|KeyboardProvider|KeyboardStickyView|KeyboardController|automaticallyAdjustKeyboardInsets|keyboardShouldPersistTaps/.test(code)) return [];
      // A screen can also move itself with the keyboard through a hook: Reanimated's
      // useAnimatedKeyboard, or useKeyboardHandler / useReanimatedKeyboardAnimation from
      // react-native-keyboard-controller (#286). The hook has to be called, not just imported.
      if (/\b(?:useAnimatedKeyboard|useKeyboardHandler|useReanimatedKeyboardAnimation)\s*\(/.test(code)) return [];
      // react-native-avoid-softinput (#306): an opening <AvoidSoftInputView> tag or an app-wide
      // AvoidSoftInput.setEnabled(true) call handles the keyboard. A bare import does not count.
      if (/<AvoidSoftInputView\b/.test(code) || /\bAvoidSoftInput\.setEnabled\s*\(\s*true\s*,?\s*\)/.test(code)) return [];
      return [input.index];
    },
  },
  {
    id: "safe-area-off",
    family: "native-fit",
    severity: "minor",
    stacks: ["swift"],
    message: "Safe area ignored. Content may sit under the notch or home indicator.",
    fix: "Ignore the safe area for backgrounds only, e.g. .background(Color.surface.ignoresSafeArea()).",
    find({ code }) {
      const hits = [];
      for (const m of matches(/\.ignoresSafeArea\(\s*(?:\.(?:all|container)\s*)?(?:,?\s*edges:\s*\.all\s*)?\)|\.edgesIgnoringSafeArea\(\s*\.all\s*\)/, code)) {
        if (isBackgroundSafeArea(code, m.index)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "tracked-caps-label",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "css", "swift", "kotlin", "xml", "dart"],
    message: "Small label in tracked capitals, the eyebrow above every section.",
    fix: "Use sentence case in the body face, one step smaller, without letter spacing. Or delete the label and let the heading carry the section.",
    find({ code, stack }) {
      const hits = [];
      for (const m of matches(/["'`][^"'`\n]*\buppercase\b[^"'`\n]*["'`]/, code)) {
        if (/\btracking-(?:wide|wider|widest|\[(?:\d|\.\d))/.test(m[0])) hits.push(m.index);
      }
      if (stack === "js") {
        for (const m of matches(/textTransform:\s*["']uppercase["']/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          const ls = /letterSpacing:\s*(\d+(?:\.\d+)?)/.exec(around);
          if (ls && +ls[1] >= 0.8) hits.push(m.index);
        }
      }
      if (stack === "css" || stack === "web") {
        for (const m of matches(/text-transform:\s*uppercase/, code)) {
          const open = code.lastIndexOf("{", m.index);
          const close = code.indexOf("}", m.index);
          const block = code.slice(open, close === -1 ? undefined : close);
          if (/letter-spacing:\s*(?:(?:0?\.(?:0[5-9]|[1-9])\d*|[1-9][\d.]*)r?em|[1-9][\d.]*px)/.test(block)) hits.push(m.index);
        }
      }
      if (stack === "swift") {
        for (const m of matches(/\.textCase\(\s*\.uppercase\s*\)/, code)) {
          const around = code.slice(Math.max(0, m.index - 160), m.index + 160);
          if (/\.(?:tracking|kerning)\(\s*[1-9]/.test(around)) hits.push(m.index);
        }
      }
      const capsText = (m) => {
        const open = code.lastIndexOf("Text(", m.index);
        if (open === -1 || m.index - open > 300) return false;
        const window = code.slice(open, m.index + 400);
        const close = closeIndex(window, 4);
        if (close !== -1 && close < m.index - open) return false;
        const lit = /^Text\(\s*(?:text\s*=\s*)?(["'])([^"'\n]*)\1\s*(\.(?:toUpperCase|uppercase)\s*\()?/.exec(window.slice(0, close === -1 ? undefined : close));
        return !!lit && (!!lit[3] || (!/[a-z]/.test(lit[2]) && (lit[2].match(/[A-Z]/g) || []).length >= 3));
      };
      if (stack === "dart") {
        for (const m of matches(/\bletterSpacing:\s*(\d+(?:\.\d+)?)/, code)) {
          if (+m[1] >= 1 && capsText(m)) hits.push(m.index);
        }
      }
      if (stack === "kotlin") {
        for (const m of matches(/letterSpacing\s*=\s*(\d+(?:\.\d+)?)\.sp\b/, code)) {
          if (+m[1] >= 1 && capsText(m)) hits.push(m.index);
        }
      }
      if (stack === "xml") {
        for (const m of matches(/android:textAllCaps\s*=\s*["']true["']/, code)) {
          const open = code.lastIndexOf("<", m.index);
          const close = code.indexOf(">", m.index);
          const block = code.slice(open === -1 ? Math.max(0, m.index - 200) : open, close === -1 ? m.index + 200 : close);
          const ls = /android:letterSpacing\s*=\s*["'](\d+(?:\.\d+)?)["']/.exec(block);
          if (ls && +ls[1] >= 0.05) hits.push(m.index);
        }
      }
      return hits;
    },
  },
  {
    id: "icon-tile",
    family: "looks-generated",
    severity: "minor",
    stacks: ["js", "web", "swift", "kotlin", "dart"],
    message: "Icon in a tinted rounded square, the generated default for every row and feature card.",
    fix: "Put the icon inline in the text color, or drop it. Keep a tile only where the shape carries meaning, like an app icon.",
    find({ code, stack }) {
      const hits = [];
      if (stack === "dart") {
        const flat = (s) => {
          let depth = 0;
          let out = "";
          for (const ch of s) {
            if ("([{".includes(ch)) depth++;
            out += depth > 1 ? " " : ch;
            if (")]}".includes(ch)) depth--;
          }
          return out;
        };
        const inRange = (n, lo, hi) => n >= lo && n <= hi;
        for (const m of matches(/\bContainer\s*\(/, code)) {
          const open = m.index + m[0].length - 1;
          const window = code.slice(open, open + 1500);
          const close = closeIndex(window, 0);
          if (close === -1) continue;
          const args = window.slice(0, close);
          const top = flat(args);
          const width = /(?<![\w.])width:\s*(\d+(?:\.\d+)?)/.exec(top);
          const height = /(?<![\w.])height:\s*(\d+(?:\.\d+)?)/.exec(top);
          if (!width || !height || !inRange(+width[1], 28, 56) || !inRange(+height[1], 28, 56)) continue;
          const child = /(?<![\w.])child:/.exec(top);
          if (!child || !/^child:\s*(?:const\s+)?(?:Center\s*\(\s*child:\s*(?:const\s+)?)?Icon\s*\(/.test(args.slice(child.index))) continue;
          const deco = /(?<![\w.])decoration:\s*(?:const\s+)?BoxDecoration\b/.exec(top);
          const dOpen = deco ? args.indexOf("(", deco.index) : -1;
          if (dOpen === -1) continue;
          const d = args.slice(dOpen, closeIndex(args, dOpen));
          const dTop = flat(d);
          if (/\bshape:\s*BoxShape\.circle/.test(dTop) || !/(?<![\w.])borderRadius:/.test(dTop)) continue;
          const color = /(?<![\w.])color:/.exec(dTop);
          if (!color) continue;
          const comma = dTop.indexOf(",", color.index);
          const c = d.slice(color.index, comma === -1 ? undefined : comma);
          const opacity = /\.withOpacity\(\s*(\d*\.?\d+)\s*\)/.exec(c);
          const values = /\.withValues\([^)]*?\balpha:\s*(\d*\.?\d+)/.exec(c);
          const alpha = /\.withAlpha\(\s*(\d+)\s*\)/.exec(c);
          if ((opacity && inRange(+opacity[1], 0.05, 0.2)) || (values && inRange(+values[1], 0.05, 0.2)) || (alpha && inRange(+alpha[1], 13, 51))) hits.push(m.index);
        }
        return hits;
      }
      if (stack === "kotlin") {
        for (const m of matches(/\b(?:Box|Surface)\s*\(/, code)) {
          const window = code.slice(m.index + m[0].length - 1, m.index + 800);
          const close = closeIndex(window, 0);
          if (close === -1 || !/^\s*\{\s*Icon\s*\(/.test(window.slice(close))) continue;
          const around = window.slice(0, close);
          if (!/\.size\s*\(\s*(?:2[89]|[34]\d|5[0-6])(?:\.\d+)?\.dp\s*\)/.test(around)) continue;
          if (!/(?:\.copy\s*\(\s*(?:alpha\s*=\s*)?0?\.(?:0[5-9]|1\d?|20?)f?\s*\)|\b(?:primary|secondary|tertiary)Container\b)/.test(around)) continue;
          if (!/\bRoundedCornerShape\s*\(/.test(around)) continue;
          hits.push(m.index);
        }
        return hits;
      }
      if (stack === "swift") {
        for (const m of matches(/\bImage\s*\(\s*systemName:/, code)) {
          const lineEnd = code.indexOf("\n", m.index) === -1 ? code.length : code.indexOf("\n", m.index);
          const around = code.slice(m.index, lineEnd) + /^(?:\n[ \t]*\.[^\n]*){0,12}/.exec(code.slice(lineEnd))[0];
          if (!/\.frame\s*\(\s*width:\s*(?:2[89]|[34]\d|5[0-6])(?:\.\d+)?\s*,\s*height:\s*(?:2[89]|[34]\d|5[0-6])(?:\.\d+)?\s*\)/.test(around)) continue;
          if (!/\.background\s*\([^)\n]*(?:\.opacity\s*\(\s*0?\.(?:0[5-9]|1\d?|20?)\s*\)|\.(?:tertiary|quaternary)\b)/.test(around)) continue;
          if (!/(?:(?:\.clipShape\s*\(|\bin:)\s*(?:RoundedRectangle\s*\(|\.rect\s*\(\s*cornerRadius:)|\.cornerRadius\s*\()/.test(around)) continue;
          hits.push(m.index);
        }
        return hits;
      }
      for (const m of matches(/["'`][^"'`\n]{0,300}["'`]/, code)) {
        const c = m[0];
        if (!/\brounded-(?:md|lg|xl|2xl|3xl|full)\b/.test(c)) continue;
        if (!/\bbg-(?:[a-z]+-(?:50|100)|[a-z]+(?:-\d{3})?\/(?:5|10|15|20)|primary\/\d+|accent)\b/.test(c)) continue;
        if (!/\b(?:size|h|w)-(?:8|9|10|11|12|14)\b/.test(c)) continue;
        if (!/\b(?:items-center|place-items-center|justify-center)\b/.test(c)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "transition-all",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Transition on every property (first use in this file).",
    fix: "Name the properties: transition-colors, or transition-[transform,opacity]. Never animate width, height, top, or left.",
    find({ code }) {
      // Reported once per file: it is usually a habit, not a one-off.
      // `all` may sit anywhere in the list, not just first:
      // `transition: color .2s, all .3s` counts, but a property name that
      // merely starts with `all` (e.g. `all-sorts`) does not.
      // In a CSS-in-JS value the scan stops at the closing quote, so
      // `pointerEvents: "all"` later in the same style object is not read
      // as part of `transition: "opacity .2s"`.
      // A shorthand whose first layer names no property (`transition: .3s
      // ease`, `transition: ease-in 200ms`) defaults to `all` as well; the
      // whole layer must be timing values, so `.2s opacity` stays quiet.
      const first = matches(/\btransition-all\b|transition(?:-property|Property)?:(?:\s*["'`])?[^;{}"'`<>]{0,1000}?(?<![\w-])all(?![\w-])|(?<![\w-])transition:\s*["'`]?\s*(?:(?:ease(?:-in-out|-in|-out)?|linear(?:\([^)]*\))?|step-start|step-end|(?:cubic-bezier|steps)\([^)]*\)|allow-discrete|normal)\s+)*\d*\.?\d+m?s\b(?:\s+(?:(?:ease(?:-in-out|-in|-out)?|linear(?:\([^)]*\))?|step-start|step-end|(?:cubic-bezier|steps)\([^)]*\)|allow-discrete|normal)|\d*\.?\d+m?s\b))*\s*(?=[,;}"'`\n]|$)/, code).next();
      return first.done ? [] : [first.value.index];
    },
  },
  {
    id: "hover-scale",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Cards that grow on hover.",
    fix: "Show hover with a quick color or surface change. Keep scale for a small press-down on buttons.",
    find({ code }) {
      // `group-hover/card:` is a Tailwind named group (3.2 and later, #287).
      // `-translate-y-0` moves by zero, so only `0.5` and up count as a lift (#322).
      return [...matches(/\b(?:group-hover(?:\/[\w-]+)?|hover):(?:-translate-y-(?:0\.\d*[1-9]|[1-9]|px|\[[^\]]+\])|translate-y-\[-[^\]]+\]|scale-1(?:0[2-9]|[1-9]\d)\b|scale-\[(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)\])|(?:&?:hover\s*|["']&?:hover["']\s*:\s*)\{[^}]{0,1500}?transform:[^;}]{0,200}?\b(?:scale(?:3d)?\(\s*(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)\b|translateY\(\s*-\s*(?:\d*\.)?\d+|translate(?:3d)?\((?:[^,;()]|\([^()]*\))+,\s*-\s*(?:\d*\.)?\d+)|:hover\s*\{[^}]{0,1500}?(?<![\w-])scale\s*:\s*(?:1\.0[2-9]\d*|1\.[1-9]\d*)\b|:hover\s*\{[^}]{0,1500}?(?<![\w-])translate\s*:\s*(?:[^\s;}()]|\([^()]*\))+\s+-\s*(?:\d*\.)?\d+|\bwhileHover=\{\s*\{[^}]{0,1000}?\b(?:scale\s*:\s*(?:1\.(?:0[2-9]\d*|[1-9]\d*)|[2-9]\d*(?:\.\d+)?)|y\s*:\s*-\s*(?:\d*\.)?\d+)\b/, code)].map((m) => m.index);
    },
  },
  {
    id: "decorative-pulse",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Pulsing or pinging element that is not a loading skeleton.",
    fix: "Animate only what is live or loading. Remove looping motion from badges, dots, and buttons.",
    find({ code, stack }) {
      const hits = [];
      if (stack !== "css") for (const m of matches(/["'`][^"'`\n]*\banimate-(?:pulse|ping|bounce)\b[^"'`\n]*["'`]/, code)) {
        if (/\banimate-pulse\b/.test(m[0]) && /\bbg-(?:gray|slate|zinc|neutral|stone|muted)\b|skeleton/i.test(m[0])) continue;
        hits.push(m.index);
      }
      // Plain CSS (#383): a rule whose animation loops forever on a decorative
      // keyframe name. Spinners and loaders are left alone. Guards do not matter here.
      for (const sheet of stylesheets(code, stack)) {
        for (const m of matches(/[^{};]*\{([^{}]*)\}/, sheet.text)) {
          const body = m[1];
          const selector = m[0].slice(0, m[0].indexOf("{"));
          if (!hasDecorativeLoop(selector, body)) continue;
          hits.push(sheet.offset + m.index + m[0].length - m[0].trimStart().length);
        }
      }
      return hits;
    },
  },
  {
    id: "reduced-motion",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web", "css"],
    message: "Animation with no prefers-reduced-motion fallback (first use in this file).",
    fix: "Add a @media (prefers-reduced-motion: reduce) fallback, guard the class with a motion-reduce: variant, or check useReducedMotion() / AccessibilityInfo in JS.",
    find({ code, stack }) {
      // Reported once per file, like transition-all: a missing fallback
      // is usually a habit, not a one-off. A fallback anywhere in the
      // file covers it, so the check is file-wide.
      if (/prefers-reduced-motion|\breduceMotionChanged\b/.test(code)) return [];
      const unquoted = blankLiterals(code, stack, true);
      if (/\buseReducedMotion(?:Config)?\s*\(|\bAccessibilityInfo\.isReduceMotionEnabled\b|\bReduceMotion\./.test(unquoted)) return [];
      const hits = [];
      // Plain CSS: the first @keyframes block or animation: declaration.
      const css = matches(/@keyframes\b|\banimation\s*:\s*["'`]?(?!none\b)[^;"'`\n]{0,500}?\d*\.?\d+m?s\b/, code).next();
      if (!css.done) hits.push(css.value.index);
      // Tailwind: an animate-* class with no motion-safe: or
      // motion-reduce: variant in the same class string. animate-spin is
      // a spinner and animate-none turns motion off, so neither counts;
      // skeleton pulses are loading states, like decorative-pulse.
      for (const m of matches(/["'`][^"'`\n]*\banimate-(?:(?!spin\b)(?!none\b)[\w-]+|\[[^\s"'`\]]+\])[^"'`\n]*["'`]/, code)) {
        if (/\bmotion-(?:safe|reduce):/.test(m[0])) continue;
        if (/\banimate-pulse\b/.test(m[0]) && /\bbg-(?:gray|slate|zinc|neutral|stone|muted)\b|skeleton/i.test(m[0])) continue;
        hits.push(m.index);
        break;
      }
      return hits.length ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "entrance-everywhere",
    family: "motion",
    severity: "minor",
    stacks: ["js", "web"],
    message: "Every section fades and slides in on mount (first one in this file).",
    fix: "Let content be there when the page loads. Keep an entrance for what really appears: a dialog, a toast, a menu, or one hero.",
    find({ code }) {
      // Reported once per file, like glass-everywhere: one entrance is a
      // choice, the same one on three or more blocks is a habit. Hits are
      // keyed by element, so one element counts once however it animates.
      const hits = new Set();
      // Children of <AnimatePresence> really appear and leave, so they do not
      // count. Nested scopes are paired by depth so the outer one covers all.
      const presence = [];
      let depth = 0;
      let open = -1;
      for (const m of matches(/<(\/?)AnimatePresence\b/, code)) {
        const end = tagEnd(code, m.index + m[0].length);
        if (m[1]) {
          if (depth > 0 && --depth === 0) presence.push([open, end === -1 ? code.length : end]);
        } else if (end === -1 || !/\/\s*$/.test(code.slice(m.index, end))) {
          if (depth++ === 0) open = m.index;
        }
      }
      if (depth > 0) presence.push([open, code.length]);
      const inPresence = (i) => presence.some(([a, b]) => i > a && i < b);
      // The element a hit belongs to: the start of the tag it sits in, or the
      // hit itself when it is not inside a tag (a class string in cn() or CSS).
      // Tags are read front to back and each one is skipped whole, so a `<`
      // inside an attribute expression (a <b ? ...) never starts a tag.
      // JSX passed in an expression (content={<><motion.section ... /></>})
      // is read the same way, inside that expression only. There a tag must
      // follow an operator, a bracket or `return`, never a value, so a
      // comparison stays a comparison.
      const tags = [];
      const collect = (lo, to, inExpression) => {
        let from = lo;
        const t = /<[A-Za-z][\w:.-]*(?=[\s/>])/g;
        while (from < to) {
          t.lastIndex = from;
          const m = t.exec(code);
          if (!m || m.index >= to) break;
          if (inExpression && !/(?:^|[({[,?:=&|>!]|\breturn)\s*$/.test(code.slice(lo, m.index))) {
            from = m.index + 1;
            continue;
          }
          const expressions = [];
          const end = tagEnd(code, m.index + m[0].length, (a, b) => expressions.push([a, b]));
          if (inExpression && (end === -1 || end >= to)) {
            from = m.index + 1;
            continue;
          }
          tags.push([m.index, end === -1 ? code.length : end]);
          for (const [a, b] of expressions) collect(a, b, true);
          if (end === -1) break;
          from = end + 1;
        }
      };
      collect(0, code.length, false);
      // The innermost tag wins, so a section passed in a prop is its own element.
      const element = (i) => {
        let start = -1;
        for (const [a, b] of tags) if (i >= a && i <= b && a > start) start = a;
        return start === -1 ? i : start;
      };
      const add = (i) => {
        if (!inPresence(i)) hits.add(element(i));
      };
      // Framer Motion / Motion: <motion.div> or <m.div> whose initial={{ ... }}
      // has top-level opacity: 0 and a non-zero x or y. initial={false} and
      // variant names do not match.
      const zero = (v) => /^["'`]?-?(?:0+(?:\.0*)?|\.0+)(?:px|%|r?em|vh|vw)?["'`]?$/.test(v);
      const offset = (v) => v !== undefined && v !== "" && !zero(v);
      for (const m of matches(/<(?:motion|m)\.\w+\b/, code)) {
        const expressions = [];
        tagEnd(code, m.index + m[0].length, (a, b) => expressions.push([a, b]));
        const initial = expressions.find(([a]) => /(?:^|\s)initial\s*=\s*$/.test(code.slice(m.index, a - 1)));
        if (!initial || expressions.some(([a]) => /(?:^|\s)exit\s*=\s*$/.test(code.slice(m.index, a - 1)))) continue;
        const object = code.slice(initial[0], initial[1]).trim();
        if (!object.startsWith("{") || !object.endsWith("}")) continue;
        // Split on top-level commas only, so a nested transition: { y: 0 }
        // neither hides the entrance nor supplies its values.
        const props = {};
        const pairs = [];
        let level = 0;
        let quote = null;
        let from = 1;
        for (let i = 1; i < object.length - 1; i++) {
          const c = object[i];
          if (quote) {
            if (c === "\\") i++;
            else if (c === quote) quote = null;
          } else if (c === '"' || c === "'" || c === "`") quote = c;
          else if ("{[(".includes(c)) level++;
          else if ("}])".includes(c)) level--;
          else if (c === "," && level === 0) {
            pairs.push(object.slice(from, i));
            from = i + 1;
          }
        }
        pairs.push(object.slice(from, object.length - 1));
        for (const pair of pairs) {
          const colon = pair.indexOf(":");
          if (colon > 0) props[pair.slice(0, colon).trim().replace(/^["'`]|["'`]$/g, "")] = pair.slice(colon + 1).trim();
        }
        if (props.opacity !== undefined && zero(props.opacity) && (offset(props.x) || offset(props.y))) add(m.index);
      }
      // AOS: data-aos="fade-*" or data-aos="slide-*", quoted, in braces, or
      // unquoted as HTML allows (data-aos=fade-up). Only a real attribute of
      // its tag counts, not the same text inside another value like title.
      const aos = /(?<![\w-])data-aos\s*=\s*(?:\{\s*(["'`])(?:fade|slide)-[\w-]*\1|(["'`])(?:fade|slide)-[\w-]*\2|(?:fade|slide)-[\w-]*(?=[\s/>]))/;
      for (const m of matches(aos, code)) {
        const start = element(m.index);
        if (start !== m.index && isOwnTagAttribute(code, start + 1, m.index)) add(m.index);
      }
      // tailwindcss-animate / tw-animate-css: animate-in with fade-in and
      // slide-in-from-* in one class string. Only unprefixed classes count,
      // so data-[state=open]:animate-in on dialog and menu parts stays quiet.
      // The class string runs between the nearest quote before animate-in and
      // the same quote after it, across lines, as long as it holds only
      // classes. Otherwise (an apostrophe in JSX text, @apply in CSS) it is
      // the run of text between any quote marks or line ends around it.
      for (const m of matches(/(?<![^\s"'`])animate-in(?![^\s"'`])/, code)) {
        const q = Math.max(...["\"", "'", "`"].map((c) => code.lastIndexOf(c, m.index)));
        const close = q === -1 ? -1 : code.indexOf(code[q], m.index);
        let start = q;
        let str = close === -1 ? null : code.slice(q + 1, close);
        if (str === null || /[<>{};]/.test(str)) {
          start = Math.max(...["\"", "'", "`", "\n"].map((c) => code.lastIndexOf(c, m.index)));
          const ends = ["\"", "'", "`", "\n"].map((c) => code.indexOf(c, m.index)).filter((i) => i >= 0);
          str = code.slice(start + 1, ends.length ? Math.min(...ends) : code.length);
        }
        const cls = (name) => new RegExp(`(?<![^\\s])${name}(?![^\\s])`).test(str);
        if (cls("fade-in(?:-\\d+)?") && cls("slide-in-from-(?:top|bottom|left|right|start|end)(?:-[\\w.]+|-\\[[^\\]\\s]+\\])?")) add(start + 1);
      }
      return hits.size >= 3 ? [Math.min(...hits)] : [];
    },
  },
  {
    id: "unverified-claim",
    family: "truthfulness",
    severity: "noticeable",
    stacks: null,
    message: "Social proof or speed claim that the page does not back up.",
    fix: "Use a real, sourced number with what it compares to, or remove it. Never ship invented customer counts, logo walls, or testimonials.",
    find({ code }) {
      // A star may carry an emoji variation selector (U+FE0F), so a run of
      // five "⭐️" counts as five stars. The numeric forms take an integer
      // numerator and any number of decimal digits.
      const re = /\b(?:trusted|loved|used) by (?:over |more than )?[\d,.]+\s*[kKM]?\+?\s*(?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses)|\bjoin (?:over |more than )?[\d,.]+\s*[kKM]?\+?\s+(?:[A-Za-z]+\s+)?(?:teams|companies|developers|users|customers|people|businesses|others|creators)|\b\d+x (?:faster|better|more productive|cheaper)\b|\brated\s+\d+(?:\.\d+)?\s*\/\s*5\b|\b\d\.\d+\s+out of 5\b|\b[1-5]\s+out of 5 stars\b|(?<![★⭐]\uFE0F?)(?:[★⭐]\uFE0F?){4,5}(?![★⭐])/i;
      const hits = [];
      for (const m of matches(re, code)) {
        // Only the star branch has carve-outs; the numeric claims always count.
        if (/^[★⭐]/.test(m[0])) {
          // A star-rating input (a button whose handler sets the rating) is
          // an input, not a claim (#403). Any enclosing element may be the
          // input, e.g. a button wrapping the stars in a span.
          if (enclosingElementTags(code, m.index).some(isRatingInputTag)) continue;
          // A star string sliced or indexed by the rating renders a
          // data-driven rating; it is not itself a claim.
          if (isStarTemplate(code, m)) continue;
        }
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "clickable-div",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Click handler on a non-interactive element such as a div, span or article. Keyboard and screen reader users cannot reach it.",
    fix: "Use a <button> for actions and an <a href> for navigation. They come with focus, Enter and Space, and the right role.",
    find({ code }) {
      const hits = [];
      // Each opening tag is read to its real end first, so an arrow function in an earlier
      // attribute (`onKeyDown={(e) => ...}`) does not hide the click handler after it.
      // An icon written as <i> (Font Awesome, Bootstrap Icons) or an inline <svg> with a click
      // handler is just as unreachable by keyboard (#358); <input>, <iframe> and <svgIcon> are other tags.
      const budget = { spent: 0 };
      for (const m of matches(/<(?:div|span|li|td|th|tr|img|a|article|section|h[1-6]|p|header|footer|figure|i|svg)(?=[\s/>])/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index + m[0].length, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        // Only this element's own attributes: a nested element inside {...} is checked on its own.
        let top = m[0];
        walkTag(code, m.index + m[0].length, (i) => { top += code[i]; });
        // onClick/onclick (React, HTML), onClick$ (Qwik), @click/v-on:click (Vue, Alpine),
        // x-on:click (Alpine), on:click (Svelte) and (click) (Angular).
        if (!/\s(?:(?:on[cC]lick\$?|@click|v-on:click|x-on:click|on:click)(?:\.[\w-]+|\|\w+)*|\(click\))\s*=/.test(top)) continue;
        if (/^<a\b/.test(tag) && /(?:^|[\s{:[])href\]?\s*=/.test(tag)) continue;
        // A non-semantic clickable element (or href-less anchor) is only
        // keyboard- and screen-reader-accessible when it has both an
        // interactive ARIA role and a tabIndex.
        // `data-role` and `data-tabindex` are neither, so a hyphen before the name does not count (#323).
        if (
          /(?<![\w-])role\s*=\s*["'{`]*\s*(?:button|link|checkbox|menuitem(?:checkbox|radio)?|option|radio|switch|tab|textbox|combobox|gridcell|searchbox|slider|spinbutton|treeitem)\b/.test(tag) &&
          /(?<![\w-])tab[iI]ndex\s*=/.test(tag)
        ) {
          continue;
        }
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "focus-removed",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web", "css"],
    message: "Focus outline removed with nothing in its place.",
    fix: "Keep a visible :focus-visible style in the palette: a 2px outline or ring with an offset.",
    find({ code, stack }) {
      const hits = [];
      // Tailwind's `outline-0` sets `outline-width: 0px`, which hides the ring
      // like `outline-none` does (#283).
      for (const m of matches(/["'`][^"'`\n]*\b(?:focus:)?outline-(?:none|hidden|0)\b[^"'`\n]*["'`]/, code)) {
        // Focus styles often sit in another string of the same cn(...) call,
        // but a replacement on a different element is not one (#398).
        let around = m[0];
        // No distance cap: a long cn(...) call may start far before the
        // matched string. A call closed before the match is a separate call,
        // so the close check below still keeps its classes out.
        for (const c of matches(/\b(?:cn|cx|clsx|classnames|classNames|twMerge|twJoin)\s*\(/, code.slice(0, m.index))) {
          const open = c.index + c[0].length - 1;
          const close = callEnd(code, open);
          // The outermost call that holds the string: a nested clsx(...) keeps the outer scope.
          if (close > m.index) {
            around = code.slice(open, close);
            break;
          }
        }
        if (around === m[0]) {
          const lt = code.lastIndexOf("<", m.index);
          const name = lt === -1 ? null : /^<[A-Za-z][\w:.-]*/.exec(code.slice(lt, lt + 80));
          const close = name ? tagEnd(code, lt + name[0].length) : -1;
          around = close > m.index
            ? code.slice(lt, close + 1)
            : code.slice(Math.max(0, m.index - 400), m.index + m[0].length + 400);
        }
        // The removal token itself, with any variants (`focus:outline-none`,
        // Tailwind v4's `focus-visible:outline-hidden`), must not count as the
        // replacement focus style it is missing.
        const withoutMatch = around.replace(/(?<![\w:-])(?:[\w-]+:)*outline-(?:none|hidden|0)\b/g, "");
        // `focus:ring-0`, `focus:shadow-none` and friends remove the focus
        // indicator just like `outline-none` does, so they are not the
        // replacement focus style either (#398). Variants may stack before
        // the focus variant (`sm:focus:ring-0`), so those are stripped too.
        const withoutRemovals = withoutMatch.replace(/(?<![\w:-])(?:[\w-]+:)*(?:focus|focus-visible):(?:ring-(?:0|transparent)|shadow-none|border-(?:transparent|0)|outline-0)\b/g, "");
        if (/\b(?:focus|focus-visible|focus-within|group-focus-visible|peer-focus-visible):|data-\[(?:highlighted|selected|focus|focused)|aria-selected:|data-\[state=/.test(withoutRemovals)) continue;
        hits.push(m.index);
      }
      if (!/focus-visible/.test(code)) {
        // `0\b` alone also matches the 0 of a decimal width (`outline: 0.125rem solid`,
        // a visible ring), so the width must be zero to its end (`0`, `0px`, `0.0rem`, `.0em`),
        // in any unit, with no dot, digit or letter after it (#359).
        for (const m of matches(/outline:\s*(?:["']?none["']?|(?:0+(?:\.0*)?|\.0+)(?:[a-z]+)?(?![\w.]))/i, code)) hits.push(m.index);
        // The longhand: `outline-style: none` in CSS and `outlineStyle: "none"`
        // in a JS style object (#250) remove the focus outline just the same.
        for (const m of matches(/outline-style\s*:\s*["']?none\b["']?|outlineStyle\s*:\s*["']?none\b["']?/, code)) hits.push(m.index);
        // Setting the width to zero (`outline-width: 0` in CSS, `outlineWidth: 0`
        // in a JS style object, #263) hides the focus ring just the same.
        for (const m of matches(/(?:outline-width|outlineWidth)\s*:\s*["']?0(?:px)?(?![.\d])\b["']?/, code)) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "img-no-alt",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Image without alt text.",
    fix: "Describe what the image shows, or use alt=\"\" for pure decoration.",
    find({ code, stack }) {
      const hits = [];
      // Nuxt Image renders <NuxtImg> / <NuxtPicture>, also written kebab-case (#203).
      // Vuetify renders <v-img> / <VImg> as an <img> too (#229).
      // Ionic renders <ion-img> / <IonImg> as an <img> too (#235).
      // Quasar renders <q-img> / <QImg> and Element Plus <el-image> / <ElImage> as <img> too (#249).
      // Astro renders <Picture> as an <img> too (#268).
      // So do Gatsby's <StaticImage> and <GatsbyImage> from gatsby-plugin-image (#285).
      // SvelteKit's <enhanced:img> from @sveltejs/enhanced-img renders an <img> too (#304).
      // Naive UI's <n-image> / <NImage> and Ant Design Vue's <a-image> / <AImage> render an <img> too (#325).
      // TDesign's <t-image> / <TImage> (#341) and Vant's <van-image> / <VanImage> (#340) render an
      // <img> too. shadcn/ui and Radix <AvatarImage> / <AvatarPrimitive.Image> / <Avatar.Image> (#400)
      // render a plain <img> too.
      const budget = { spent: 0 };
      for (const m of matches(/<(?:img|enhanced:img|Image|Picture|NuxtImg|NuxtPicture|nuxt-img|nuxt-picture|v-img|VImg|ion-img|IonImg|q-img|QImg|el-image|ElImage|StaticImage|GatsbyImage|p-image|n-image|NImage|a-image|AImage|t-image|TImage|van-image|VanImage|AvatarImage|AvatarPrimitive\.Image|Avatar\.Image)(?=[\s/>])/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        if ((tag.startsWith("<Image") || tag.startsWith("<Picture")) && !/\ssrc\s*=/.test(tag)) continue;
        const stripped = tag.replace(/=\s*(?:"[^"]*"|'[^']*')/g, '=""');
        let hasAltShorthand = false;
        let hasSpread = false;
        walkTag(tag, m[0].length, undefined, (open, close) => {
          const expression = tag.slice(open, close).trim();
          const before = tag.slice(0, open - 1).trimEnd();
          if (expression === "alt" && !before.endsWith("=")) hasAltShorthand = true;
          if (expression.startsWith("...")) hasSpread = true;
        });
        const hasAlt = /[\s:\[.]alt\]?\s*=/.test(stripped)
          || hasAltShorthand
          || hasSpread
          || (stack === "web" && /\bv-bind\s*=\s*(?:"[^"]*\{\s*[^"]*\balt\s*(?::|[,}])[^"]*"|'[^']*\{\s*[^']*\balt\s*(?::|[,}])[^']*')/.test(tag))
          || (stack === "web" && /\s:?alt(?=[\s/>]|$)/.test(stripped));
        // role="presentation" or role="none" is explicitly decorative. The
        // leading whitespace keeps data-role and role inside another attribute
        // value from counting; the value must be a static string (#399).
        const roleAttr = /(?<=\s)role\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\})/i.exec(tag);
        const decorative =
          roleAttr &&
          /^\s*(?:"\s*(?:presentation|none)\s*"|'\s*(?:presentation|none)\s*'|\{\s*["']\s*(?:presentation|none)\s*["']\s*\})\s*$/i.test(
            roleAttr[1],
          );
        if (!hasAlt && !decorative) hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "placeholder-label",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Input uses a placeholder as its only label.",
    fix: "Give the field a real label: wrap it in <label>, point a <label htmlFor> at its id, or add aria-label. Placeholders disappear while typing and are not read as labels.",
    find({ code }) {
      // Ids a <label for/htmlFor> in this file points to (static strings only).
      const labelledBy = new Set();
      const attrValue = (v) => v.replace(/^[{"'\s]+|[}"'\s]+$/g, "");
      for (const m of matches(/<label\b[^<>]*?\s:?(?:htmlFor|for)\s*=\s*("[^"]+"|'[^']+'|\{[^{}]+\})/, code)) {
        labelledBy.add(attrValue(m[1]));
      }
      // Ranges wrapped in a <label>...</label> pair.
      const wrapped = [];
      for (const m of matches(/<label\b[^<>]*>/, code)) {
        const tag = m[0];
        if (/\/\s*>$/.test(tag)) continue;
        const close = code.indexOf("</label>", m.index + tag.length);
        if (close !== -1) wrapped.push([m.index, close]);
      }
      const hits = [];
      const budget = { spent: 0 };
      for (const m of matches(/<(?:input|textarea)(?=[\s/>])/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index, budget);
        const tag = code.slice(m.index, end === -1 ? undefined : end);
        if (!/[\s:]placeholder\s*=/.test(tag)) continue;
        if (/[\s:]aria-label\s*=|[\s:]aria-labelledby\s*=/.test(tag)) continue;
        const type = /[\s:]type\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*"([^"]*)"\s*\}|\{\s*'([^']*)'\s*\})/.exec(tag);
        const typeVal = (type?.[1] ?? type?.[2] ?? type?.[3] ?? type?.[4] ?? "").toLowerCase();
        // Hidden and submit inputs need no label; a search input with
        // aria-label is already exempt above.
        if (typeVal === "hidden" || typeVal === "submit") continue;
        if (/\{\s*\.\.\./.test(tag)) continue;
        const id = /[\s:]id\s*=\s*("[^"]+"|'[^']+'|\{[^{}]+\})/.exec(tag);
        if (id && labelledBy.has(attrValue(id[1]))) continue;
        if (wrapped.some(([start, close]) => m.index > start && m.index < close)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "zoom-disabled",
    family: "accessibility",
    severity: "noticeable",
    stacks: ["js", "web"],
    message: "Pinch zoom disabled in the viewport settings.",
    fix: "Remove maximum-scale and user-scalable from the viewport. If inputs zoom on focus in iOS, give them a 16px font size instead.",
    find({ code }) {
      return [...matches(/user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0+)?(?![\d.])|userScalable:\s*false|maximumScale:\s*1(?:\.0+)?(?![\d.])/, code)].map((m) => m.index);
    },
  },
  {
    id: "oops-error",
    family: "copy",
    severity: "noticeable",
    stacks: null,
    message: "\"Oops\" or \"Something went wrong\": no cause, no next step.",
    fix: "Say what failed in the product's words and what the user can do: retry, check the connection, contact support.",
    find({ code }) {
      const hits = [];
      for (const m of matches(/\b(?:wh)?oops\b|something went wrong|\boh no\b|\buh[- ]?oh\b|\ban (?:unexpected |unknown )?error (?:has )?occurred\b/i, code)) {
        // Log calls and thrown errors never reach the user, so skip a match
        // inside one: console.*, logger.*, Log.*, print, debugPrint, NSLog,
        // or `throw new Error(...)`. Only the call itself hides the match —
        // visible copy after the call closed on the same line still flags.
        if (insideLogCall(code, m.index)) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "buzzword-copy",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "Marketing filler in the interface.",
    fix: "Say what the screen does in plain words, or delete the line.",
    find({ code }) {
      const re = /unlock (?:your|the) (?:full )?potential|\bseamless(?:ly)?\b|\beffortless(?:ly)?\b|\bsupercharg\w*|all in one place|\bnext[- ]level\b|\belevate your\b|\bgame[- ]?changer\b|\brevolutioni[sz]\w*|\bunleash\b|\bempower(?:s|ing)? you|\bstreamline your\b|\bcutting[- ]edge\b|\bharness the power\b|\bfast[- ]paced world\b|\bsay goodbye to\b|\ball[- ]in[- ]one\b|\bboost your productivity\b|\btransform the way you\b/i;
      const hits = [];
      for (const m of matches(re, code)) {
        // The line up to the match, at most 300 characters back.
        const back = code.slice(Math.max(0, m.index - 300), m.index);
        const before = back.slice(back.lastIndexOf("\n") + 1);
        const after = code.slice(m.index + m[0].length, m.index + m[0].length + 3);
        // A package name in a module string (`from "@unleash/..."`, `require("unleash-client")`, also
        // with the string on the next line), a name on an import line, or a name inside a multi-line
        // `import { ... }` clause is not copy.
        if (/\b(?:import|export)\b[^;"'`]*\bfrom\s*["'`][^"'`\n]*$/.test(back)) continue;
        if (/\b(?:import|require)\s*\(\s*["'`][^"'`\n]*$/.test(back)) continue;
        // a side-effect import: `import "unleash-client";`
        if (/(?:^|[\n;])\s*import\s+["'`][^"'`\n]*$/.test(back)) continue;
        if (/^\s*import\b[^"'`;]*$/.test(before)) continue;
        if (/(?:^|[\n;])\s*(?:import|export)\s+(?:type\s+)?(?:\w+\s*,\s*)?\{[^};`]*$/.test(code.slice(Math.max(0, m.index - 2000), m.index))) continue;
        // Nor is unleash used as code: `const unleash = ...`, `new Unleash(...)`,
        // `unleash.isEnabled(...)`, `{ unleash }`, `{ unleash: cfg }`.
        if (/^unleash$/i.test(m[0]) && /\b(?:const|let|var|new)\s+$/.test(before)) continue;
        // An object key or destructured name needs a brace or a key colon, so `Dream, unleash, create.` is copy.
        if (m[0] === "unleash" && (/^\.[A-Za-z_$]/.test(after) || (/\{[^{}]*$/.test(before) && /[{,]\s*$/.test(before) && /^\s*[:,}]/.test(after)))) continue;
        hits.push(m.index);
      }
      return hits;
    },
  },
  {
    id: "welcome-back",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "A greeting spending prime screen space.",
    fix: "Use that space for what a returning user came to do.",
    find({ code }) {
      // Flag the greeting with or without "!": "Welcome back", "Welcome back,
      // Sarah", "Welcome back, {name}", "Welcome back!". Time-of-day greetings
      // ("Good morning", "Good afternoon", "Good evening", "Good ${timeOfDay}")
      // and "Hello", "Hi", "Hey" count too, but only with a name after the
      // comma, so a bare "Good morning" or "Hello world" stays quiet. The
      // comma branch only accepts a name (one or two words, or a {expression},
      // ${expression}, Swift \(expression), Kotlin or Dart $name, or an
      // Android %1$s placeholder), so prose after the comma ("Welcome back, we have
      // updated the team page.") stays quiet. The greeting must start at a
      // word boundary, so "hi" inside "Sushi" or "Delhi" ("Sushi, Sam",
      // "Delhi, Sarah") stays quiet. The lookahead is the guard
      // against prose: the greeting must end at punctuation, a string/JSX
      // boundary (including a closing backtick), or the end of the line, so
      // "Welcome back to the team page" stays quiet. A trailing emoji
      // ("Hello, {name} 👋"), including a skin-tone modifier ("👋🏽"), is
      // allowed before that boundary.
      return [...matches(/\b(?:welcome back\s*(?:,\s*(?:\$?\{[^}\n]*\}|\\\((?:[^()\n]|\([^()\n]*\))*\)|\$[A-Za-z_]\w*|%(?:\d+\$)?[sd@]|[A-Za-z][A-Za-z'’\-]*(?:\s+[A-Za-z][A-Za-z'’\-]*)?))?|(?:good (?:morning|afternoon|evening)|good \$\{\w+\}|hello|hi|hey)\s*,\s*(?:\$?\{[^}\n]*\}|\\\((?:[^()\n]|\([^()\n]*\))*\)|\$[A-Za-z_]\w*|%(?:\d+\$)?[sd@]|[A-Za-z][A-Za-z'’\-]*(?:\s+[A-Za-z][A-Za-z'’\-]*)?))(?=(?:\s*[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+)?\s*(?:[!?.]|["'`}]|<|$))/iu, code)].map((m) => m.index);
    },
  },
  {
    id: "vague-button",
    family: "copy",
    severity: "minor",
    stacks: null,
    message: "Button label that does not say what happens.",
    fix: "Use a verb and an object: \"Save address\", \"Send invoice\", \"Book table\".",
    find({ code }) {
      const hits = [...matches(/(?:title|label|text)\s*[=:]\s*\{?\s*["'](?:Submit|Click here|Tap here)["']|>\s*(?:Submit|Click here|Tap here)\s*</i, code)].map((m) => m.index);
      // An <input type="submit|button"> carries its label in value=. The tag is read to
      // its real end, so `onClick={() => go()}` or `disabled={n > 0}` does not cut it, and
      // other attributes' quoted values (`title="type=submit"`) are left out.
      const budget = { spent: 0 };
      for (const m of matches(/<input\b/i, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const end = budgetedTagEnd(code, m.index + m[0].length, budget);
        const tag = code
          .slice(m.index, end === -1 ? undefined : end)
          .replace(/(?<![\w-])(?!type\b|value\b)[\w:@.-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
        if (
          /(?<![\w-])type\s*=\s*\{?\s*(["']?)(?:submit|button)\1(?![\w-])/i.test(tag) &&
          /(?<![\w-])value\s*=\s*(?:\{\s*(["'`])(?:Submit|Click here|Tap here)\1\s*\}|(["'])(?:Submit|Click here|Tap here)\2|Submit(?=\s|\/?$))/i.test(tag)
        ) {
          hits.push(m.index);
        }
      }
      // Native buttons: the label only counts inside a button call, so a
      // bare Text("Submit") used as a heading or field label stays quiet.
      // Button("Submit") { save() } or Button { save() } label: { Text("Submit") } (Swift),
      // Button(onClick = {}) { Text("Submit") } (Compose trailing lambda), ElevatedButton(...,
      // child: Text("Submit")) (Flutter). Only the first argument or a
      // Text(...)/Label(...) label counts, so a vague string in the action code does not.
      const isVagueText = (s) => /^(?:submit|click here|tap here)$/i.test(s);
      const hasVagueLabel = (slice) => {
        const first = /^\(\s*["']([^"']+)["']/.exec(slice);
        if (first && isVagueText(first[1])) return true;
        for (const t of matches(/\b(?:Text|Label)\(\s*["']([^"']+)["']/, slice)) {
          if (isVagueText(t[1])) return true;
        }
        return false;
      };
      for (const m of matches(/\b(?:ElevatedButton|TextButton|OutlinedButton|FilledButton|Button)\s*\(/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const open = m.index + m[0].length - 1;
        let end = closeOf(code, open);
        const lambda = /^\s*\{/.exec(code.slice(end));
        if (lambda) end = closeOf(code, end + lambda[0].length - 1);
        budget.spent += end - m.index;
        const trailingLabel = /^\s*label\s*:\s*\{/.exec(code.slice(end));
        if (trailingLabel) {
          const labelOpen = end + trailingLabel[0].length - 1;
          const labelEnd = closeOf(code, labelOpen);
          if (hasVagueLabel(code.slice(labelOpen, labelEnd))) hits.push(m.index);
        } else if (hasVagueLabel(code.slice(open, end))) {
          hits.push(m.index);
        }
      }
      // SwiftUI multiple-trailing-closure form: Button { save() } label: { Text("Submit") }.
      for (const m of matches(/\bButton\s*\{/, code)) {
        if (budget.spent > SCAN_BUDGET) break;
        const actionOpen = m.index + m[0].length - 1;
        const actionEnd = closeOf(code, actionOpen);
        budget.spent += actionEnd - m.index;
        const trailingLabel = /^\s*label\s*:\s*\{/.exec(code.slice(actionEnd));
        if (!trailingLabel) continue;
        const labelOpen = actionEnd + trailingLabel[0].length - 1;
        const labelEnd = closeOf(code, labelOpen);
        if (hasVagueLabel(code.slice(labelOpen, labelEnd))) hits.push(m.index);
      }
      // Repeated vague link labels (issue #407): a row of "Learn more" /
      // "Read more" links says nothing about where each one goes (WCAG 2.4.4,
      // Link Purpose). One on its own under a clear heading is fine, so the
      // whole family is counted per file and every occurrence is flagged only
      // when the family appears 2 or more times. A link whose
      // aria-label/aria-labelledby gives the real purpose, or whose label is
      // followed by visually hidden text (Learn more<span className="sr-only">
      // about sync</span>), does not count and is never flagged.
      const vagueLabels = [];
      for (const m of matches(/>\s*(Learn more|Read more|See more|Details|More)\s*</gi, code)) {
        // The nearest enclosing <a> or <button> opening tag: either the tag
        // whose closing ">" this match starts at, or an outer link/button
        // when the label sits in a nested element.
        let enclosing = null;
        for (const t of matches(/<(a|button|Link|NavLink|RouterLink|router-link)(?=[\s/>])/gi, code.slice(0, m.index + 1))) enclosing = t;
        if (enclosing) {
          const tagClose = tagEnd(code, enclosing.index + enclosing[0].length);
          const tag = code.slice(enclosing.index, tagClose === -1 ? undefined : tagClose + 1);
          // A </a> or </button> between the tag and the label means it is
          // not the enclosing element after all.
          if (/<\/(?:a|button|Link|NavLink|RouterLink|router-link)\b/i.test(code.slice(tagClose === -1 ? m.index : tagClose, m.index))) continue;
          else if (/[\s:]aria-label\s*=|[\s:]aria-labelledby\s*=/.test(tag)) continue;
        }
        if (!enclosing) continue;
        // Visually hidden text after the label gives the link its purpose.
        // Read up to the enclosing link/button's close tag (or the next
        // close tag when there is none), so hidden text in a following
        // sibling element does not exempt the link.
        const labelEnd = m.index + m[0].length - 1;
        const tailEnd = enclosing
          ? code.slice(labelEnd).search(/<\/(?:a|button|Link|NavLink|RouterLink|router-link)\s*>/i)
          : code.slice(labelEnd).search(/<\//);
        const tail = tailEnd === -1 ? code.slice(labelEnd, labelEnd + 200) : code.slice(labelEnd, labelEnd + tailEnd);
        if (/(?:class|className)\s*=\s*(?:"[^"]*|'[^']*|\{[^}]*)?(?:sr-only|visually-hidden)/.test(tail)) continue;
        vagueLabels.push(m.index);
      }
      if (vagueLabels.length >= 2) hits.push(...vagueLabels);
      return hits;
    },
  },
  {
    id: "invented-stat",
    family: "truthfulness",
    severity: "minor",
    stacks: ["swift", "kotlin", "dart", "js", "web"],
    message: "Hard-coded statistic in the interface.",
    fix: "Compute it from real data, or mark it as placeholder content. Stat tiles with invented numbers mislead users.",
    find({ code }) {
      // A number with %, k, M or + shown as text: JSX text, Text("..."), or a
      // value/stat field in a data literal. Widths and other style values are not text.
      const stat = String.raw`[+↑↓]?\d{1,3}(?:[.,]\d{1,3})*\s*(?:%|[kKM]\+?|\+)`;
      const re = new RegExp(
        String.raw`>\s*${stat}\s*<|\bText\(\s*(?:text\s*=\s*)?["']${stat}["']|\b(?:value|stat|metric|count|total|number|figure)\s*:\s*["']${stat}["']`,
        "g",
      );
      return [...matches(re, code)].map((m) => m.index);
    },
  },
];

// ---------- scanning ----------

function unknownRuleIds(ids) {
  const known = new Set(rules.map((r) => r.id));
  return ids.filter((id) => !known.has(id));
}

const MAX_FILE_CHARS = 1_000_000;
const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function relativeWithin(dir, file) {
  const rel = path.relative(dir, file);
  return rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel) ? null : rel;
}

function compileIgnorePath(entry, base) {
  const segments = entry.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".");
  if (path.isAbsolute(entry) || segments.includes("..")) return { anchor: path.resolve(base, entry) };
  if (!segments.length) return null;
  return { segments: segments.map((s) => (s === "**" ? s : /[*?]/.test(s) ? new RegExp(`^${s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`) : s)) };
}

function segmentsMatch(pattern, segments, p, s) {
  if (p === pattern.length) return true;
  if (pattern[p] === "**") {
    for (let k = s; k <= segments.length; k++) if (segmentsMatch(pattern, segments, p + 1, k)) return true;
    return false;
  }
  if (s === segments.length) return false;
  const want = pattern[p];
  const ok = typeof want === "string" ? segments[s] === want : want.test(segments[s]);
  return ok && segmentsMatch(pattern, segments, p + 1, s + 1);
}

function ignoredPath(file, config) {
  const rel = relativeWithin(config.dir, file);
  const segments = (rel === null ? file : rel).split(/[\\/]/).filter(Boolean);
  return config.ignorePaths.some((p) => {
    if (p.anchor) return relativeWithin(p.anchor, file) !== null;
    for (let i = 0; i < segments.length; i++) {
      if (segmentsMatch(p.segments, segments, 0, i)) return true;
    }
    return false;
  });
}

function loadConfig(root) {
  // The nearest project config above the scan target wins; the current
  // directory's config is the last fallback.
  const candidates = [];
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    candidates.push(path.join(dir, ".unslop-anything", "config.json"), path.join(dir, ".unslopovich", "config.json"));
    if (path.dirname(dir) === dir) break;
  }
  candidates.push(path.join(process.cwd(), ".unslop-anything", "config.json"), path.join(process.cwd(), ".unslopovich", "config.json"));
  for (const file of candidates) {
    let source;
    try {
      source = fs.readFileSync(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "ENOTDIR") continue;
      throw new Error(`Could not read config ${file}: ${err.message}`);
    }
    let raw;
    try {
      raw = JSON.parse(stripBom(source));
    } catch (err) {
      throw new Error(`Could not parse config ${file}: ${err.message}`);
    }
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Config ${file}: expected a JSON object with ignoreRules and ignorePaths.`);
    }
    const ignoreRules = raw.ignoreRules == null ? [] : raw.ignoreRules;
    const ignorePaths = raw.ignorePaths == null ? [] : raw.ignorePaths;
    if (!Array.isArray(ignoreRules) || !ignoreRules.every((id) => typeof id === "string")) {
      throw new Error(`Config ${file}: ignoreRules must be a list of rule ids.`);
    }
    if (!Array.isArray(ignorePaths) || !ignorePaths.every((p) => typeof p === "string")) {
      throw new Error(`Config ${file}: ignorePaths must be a list of paths.`);
    }
    const unknown = unknownRuleIds(ignoreRules);
    if (unknown.length) {
      throw new Error(`Config ${file}: Unknown rule: ${unknown.join(", ")}. See --list-rules.`);
    }
    const dir = path.dirname(path.dirname(file));
    const compiled = ignorePaths.map((p) => compileIgnorePath(p, dir));
    const bad = compiled.indexOf(null);
    if (bad !== -1) {
      throw new Error(`Config ${file}: ignorePaths entry ${JSON.stringify(ignorePaths[bad])} does not name a path.`);
    }
    return { ignoreRules, ignorePaths: compiled, dir };
  }
  return { ignoreRules: [], ignorePaths: [], dir: process.cwd() };
}

// What the nearest package.json says the code ships to: "mobile", "universal"
// (mobile and web), "web", or "unknown". Some rules only apply to one of them.
function projectKind(dir, kindCache) {
  if (kindCache.has(dir)) return kindCache.get(dir);
  let kind = "unknown";
  let pkg = null;
  try {
    pkg = fs.readFileSync(path.join(dir, "package.json"), "utf8");
  } catch {
    // No package.json here.
  }
  if (pkg !== null) {
    const deps = (() => {
      try {
        const j = JSON.parse(stripBom(pkg));
        return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies });
      } catch {
        return [];
      }
    })();
    const has = (re) => deps.some((d) => re.test(d));
    const mobile = has(/^(?:react-native|expo|@capacitor\/|@ionic\/|nativescript|@nativescript\/)/);
    const universal = has(/^(?:react-native-web|@expo\/metro-runtime)$/);
    const web = has(/^(?:react-dom|next|vue|nuxt|svelte|@sveltejs\/kit|astro|@angular\/core|solid-js|@remix-run\/.+|vite|preact|gatsby)$/);
    kind = mobile ? (universal ? "universal" : "mobile") : web ? "web" : "unknown";
  }
  // A package.json that names no platform (a tooling or workspace package)
  // says nothing, so keep looking upward.
  if (kind === "unknown" && path.dirname(dir) !== dir) kind = projectKind(path.dirname(dir), kindCache);
  kindCache.set(dir, kind);
  return kind;
}

function walk(target, opts, out = [], unreadableDirs = []) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new Error(`Cannot read ${target}`);
  }
  if (stat.isFile()) {
    if (stackForFile(target)) out.push(target);
    return out;
  }
  let entries;
  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    unreadableDirs.push(target);
    return out;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      if (!opts.includeTests && TEST_DIR.test(entry.name)) continue;
      walk(full, opts, out, unreadableDirs);
    } else if (entry.isFile()) {
      if (!stackForFile(entry.name)) continue;
      if (!opts.includeTests && (TEST_FILE.test(entry.name) || TEST_FILE_NATIVE.test(entry.name))) continue;
      if (/\.(?:min|d)\.[cm]?[jt]s$/.test(entry.name)) continue; // .d.mts, .min.cjs, ... too (issue #416)
      out.push(full);
    }
  }
  return out;
}

const IGNORE_DIRECTIVE_RE = /(?:unslop-anything|unslopovich)-ignore(?:\s+([A-Za-z](?:[\w-]*\w)?(?:(?:\s*,\s*|\s+)[A-Za-z](?:[\w-]*\w)?)*))?/;
const OWN_COMMENT_LINE_RE = /^\s*(?:\/\/|\/\*|\{\s*\/\*|\*|<!--|#)/;
const OPENING_TAG_LINE_RE = /^\s*<([A-Za-z][\w:.-]*)(?=[\s/<>]|$)/;

function lineMatchesIgnoreDirective(lineText, ruleId) {
  if (!lineText) return false;
  const m = IGNORE_DIRECTIVE_RE.exec(lineText);
  if (!m) return false;
  return m[1] ? m[1].split(/\s*,\s*|\s+/).includes(ruleId) : /^\s*(?:$|-->|\*\/|--?(?=\s|$)|:)/.test(lineText.slice(m.index + m[0].length));
}

function skipTypeArguments(text, at) {
  if (text[at] !== "<") return at;
  let depth = 0;
  let quote = null;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === "`") {
      quote = c;
    } else if (c === "=" && text[i + 1] === ">") {
      i++;
    } else if (c === "<") {
      depth++;
    } else if (c === ">") {
      if (--depth === 0) return i + 1;
    }
  }
  return -1;
}

// Record [start, end) offsets of opening tags whose immediately preceding
// line is a comment-only ignore directive, using `skipTypeArguments` and
// `tagEnd` so generic TSX components and arrow functions (`=>`) work and child
// text matches anchored at the closing `>` remain reportable.
function collectIgnoredTagRanges(code, lines, starts) {
  const ranges = [];
  for (let i = 1; i < lines.length; i++) {
    const commentLine = lines[i - 1];
    if (!OWN_COMMENT_LINE_RE.test(commentLine) || !IGNORE_DIRECTIVE_RE.test(commentLine)) continue;
    const codeLine = code.slice(starts[i], starts[i] + lines[i].length);
    const tagMatch = OPENING_TAG_LINE_RE.exec(codeLine);
    if (!tagMatch) continue;
    const openIdx = starts[i] + tagMatch[0].indexOf("<");
    const afterName = starts[i] + tagMatch[0].length;
    const afterTypeArgs = skipTypeArguments(code, afterName);
    if (afterTypeArgs === -1 || (afterTypeArgs > afterName && !/^[\s/>]/.test(code.slice(afterTypeArgs)))) {
      continue;
    }
    const expressions = [];
    const closeIdx = tagEnd(code, afterTypeArgs, (open, close) => expressions.push([open, close]));
    if (closeIdx !== -1 && !hasUnexpectedOpenAngle(code, afterTypeArgs, closeIdx, expressions)) {
      ranges.push({ start: openIdx, end: closeIdx, commentLine });
    }
  }
  return ranges;
}

// A trailing comment silences its own line; a comment on a line of its own
// silences the next line, or an opening tag starting on the next line.
function ignoredByComment(lines, line, ruleId, index = -1, tagRanges = null) {
  if (lineMatchesIgnoreDirective(lines[line - 1], ruleId)) return true;
  const previous = lines[line - 2];
  if (OWN_COMMENT_LINE_RE.test(previous || "") && lineMatchesIgnoreDirective(previous, ruleId)) {
    return true;
  }
  if (index >= 0 && tagRanges) {
    for (const range of tagRanges) {
      if (index >= range.start && index < range.end && lineMatchesIgnoreDirective(range.commentLine, ruleId)) {
        return true;
      }
    }
  }
  return false;
}

function clipSnippet(text) {
  const head = text.slice(0, 120);
  return text.length > 120 && /[\ud800-\udbff]$/.test(head) ? head.slice(0, -1) : head;
}

function scanSource(text, file, options = {}) {
  const stack = options.stack || stackForFile(file);
  if (!stack) return [];
  if (stack === "xml" && !/<(?:LinearLayout|ConstraintLayout|TextView|FrameLayout|RelativeLayout|manifest|application|shape|gradient|resources|androidx\.|android\.support\.)/.test(text)) return [];
  const code = blankComments(text, stack);
  const starts = lineStarts(text);
  const lines = text.split("\n");
  const ignoreRules = new Set(options.ignoreRules || []);
  const kind = options.kind || "unknown";
  let tagRanges;
  const getTagRanges = () => {
    if (tagRanges === undefined) {
      tagRanges = IGNORE_DIRECTIVE_RE.test(text) ? collectIgnoredTagRanges(code, lines, starts) : null;
    }
    return tagRanges;
  };
  const findings = [];
  for (const rule of rules) {
    if (ignoreRules.has(rule.id)) continue;
    if (rule.stacks && !rule.stacks.includes(stack)) continue;
    if (rule.platforms && kind !== "unknown" && !rule.platforms.includes(kind)) continue;
    const seen = new Set();
    for (const index of rule.find({ code, stack, file })) {
      const line = lineAt(starts, index);
      if (seen.has(line) || ignoredByComment(lines, line, rule.id, index, getTagRanges())) continue;
      seen.add(line);
      findings.push({
        rule: rule.id,
        family: rule.family,
        severity: rule.severity,
        file,
        line,
        snippet: clipSnippet(lines[line - 1].trim()),
        message: rule.message,
        fix: rule.fix,
      });
    }
  }
  return findings;
}

function scan(targets, opts = {}) {
  const findings = [];
  const unreadable = [];
  const skipped = [];
  const kindCache = new Map();
  const counted = new Set();
  const reported = new Set();
  const display = (file) => path.relative(process.cwd(), file) || file;
  let filesScanned = 0;
  for (const target of targets) {
    const root = path.resolve(target);
    let isDirectory;
    try {
      isDirectory = fs.statSync(root).isDirectory();
    } catch {
      throw new Error(`Cannot read ${target}`);
    }
    const config = loadConfig(isDirectory ? root : path.dirname(root));
    const ignoreRules = [...config.ignoreRules, ...(opts.ignoreRules || [])];
    const unreadableDirs = [];
    for (const file of walk(root, opts, [], unreadableDirs)) {
      if (ignoredPath(file, config)) continue;
      const rel = display(file);
      let text;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        if (!unreadable.includes(rel)) unreadable.push(rel);
        continue;
      }
      if (text.length > MAX_FILE_CHARS) {
        if (!skipped.includes(rel)) skipped.push(rel);
        continue;
      }
      if (!counted.has(file)) {
        counted.add(file);
        filesScanned++;
      }
      const kind = opts.platform || projectKind(path.dirname(file), kindCache);
      for (const finding of scanSource(text, rel, { ignoreRules, kind })) {
        const key = JSON.stringify([finding.file, finding.rule, finding.line, finding.message]);
        if (reported.has(key)) continue;
        reported.add(key);
        findings.push(finding);
      }
    }
    for (const dir of unreadableDirs) {
      if (!unreadable.includes(display(dir))) unreadable.push(display(dir));
    }
  }
  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || byCode(a.file, b.file) || a.line - b.line);
  // A scan that read zero files is not a clean scan: a typo'd folder, an
  // Objective-C/Java-only folder, or the wrong subdirectory would otherwise
  // print a clean result and exit 0, reading as a pass in CI when nothing
  // was checked. Flag it the same way unreadable files make a scan incomplete.
  const where = targets.length ? targets.join(", ") : ".";
  const message = filesScanned === 0
    ? skipped.length
      ? `No source files under ${where} could be scanned: ${skippedText(skipped)}. The scan checked nothing.`
      : `No supported source files under ${where} (${[...Object.keys(STACK_BY_EXT), ...Object.keys(STACK_BY_SUFFIX)].join(", ")}). The scan checked nothing.`
    : undefined;
  return { version: VERSION, filesScanned, unreadable, skipped, findings, ...(message ? { message } : {}) };
}

function skippedText(skipped) {
  const limit = MAX_FILE_CHARS.toLocaleString("en-US");
  return skipped.length === 1
    ? `1 file over ${limit} characters was skipped (${skipped[0]})`
    : `${skipped.length} files over ${limit} characters were skipped (${skipped.join(", ")})`;
}

// ---------- output ----------

function formatText(result) {
  const { findings, filesScanned } = result;
  const out = [];
  if (findings.length === 0) {
    out.push(filesScanned === 0 && result.message
      ? result.message
      : `Dr. Unslopovich found nothing in ${filesScanned} files. Suspicious, but fine.`);
  } else {
    const count = (s) => findings.filter((f) => f.severity === s).length;
    const files = new Set(findings.map((f) => f.file)).size;
    const parts = ["critical", "noticeable", "minor"].filter((s) => count(s)).map((s) => `${count(s)} ${s}`);
    out.push(`${findings.length} findings in ${files} of ${filesScanned} files (${parts.join(", ")})`);
    const sorted = findings.slice().sort((a, b) => byCode(a.file, b.file) || a.line - b.line);
    const longestLine = new Map();
    for (const f of sorted) longestLine.set(f.file, Math.max(longestLine.get(f.file) || 0, String(f.line).length));
    let current = null;
    for (const f of sorted) {
      if (f.file !== current) {
        current = f.file;
        out.push("");
      }
      const where = `${f.file}:${f.line}`.padEnd(f.file.length + 1 + longestLine.get(f.file));
      out.push(`${where}  ${f.severity.padEnd(10)}  ${f.rule.padEnd(18)}  ${f.message}`);
    }
    out.push("", "Fixes: npx unslop-anything detect --list-rules");
  }
  if (result.skipped.length && filesScanned > 0) {
    const n = result.skipped.length;
    out.push(`Skipped ${n} ${n === 1 ? "file" : "files"} over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters: ${result.skipped.join(", ")}`);
  }
  out.push("Static checks only. Nothing was run, profiled, or tapped. A clean scan is not a clean bill of health.");
  return out.join("\n");
}

function listRules() {
  // A rule with no stacks or platforms restriction applies everywhere;
  // --list-rules shows that as "all" instead of hiding the field.
  const show = (v) => (v ? v.join(", ") : "all");
  return rules
    .map((r) => `${r.id.padEnd(18)}  ${r.severity.padEnd(10)}  ${r.family.padEnd(15)}  ${r.message}\n${" ".repeat(20)}Fix: ${r.fix}\n${" ".repeat(20)}Stacks: ${show(r.stacks)} | Platforms: ${show(r.platforms)}`)
    .join("\n");
}

function listRulesJson() {
  return JSON.stringify(rules.map((r) => ({
    id: r.id,
    severity: r.severity,
    family: r.family,
    message: r.message,
    fix: r.fix,
    stacks: r.stacks ? [...r.stacks] : "all",
    platforms: r.platforms ? [...r.platforms] : "all",
  })), null, 2);
}

// SARIF 2.1.0 for GitHub code scanning (github/codeql-action/upload-sarif): one rule per detector
// rule and one result per finding. Plain JSON, so it needs no SDK. A relative path stays a relative
// URI (GitHub resolves it against the repository root), each segment percent-encoded so a space or
// a "#" in a folder name stays part of the path; an absolute path becomes a file: URL.
const SARIF_LEVEL = { critical: "error", noticeable: "warning", minor: "note" };

function sarifUri(file) {
  if (path.isAbsolute(file)) return require("url").pathToFileURL(file).href;
  return file.split(path.sep).map(encodeURIComponent).join("/");
}

function toSarif(result) {
  const index = new Map(rules.map((r, i) => [r.id, i]));
  const notifications = result.unreadable.map((file) => ({
    level: "error",
    message: { text: "Could not read this file. The scan is incomplete." },
    locations: [{ physicalLocation: { artifactLocation: { uri: sarifUri(file) } } }],
  }));
  if (result.filesScanned === 0 && !result.unreadable.length) {
    notifications.push({ level: "error", message: { text: result.message } });
  }
  const invocation = { executionSuccessful: !notifications.length };
  const skippedNotes = result.skipped.map((file) => ({
    level: "warning",
    message: { text: `Skipped: over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters.` },
    locations: [{ physicalLocation: { artifactLocation: { uri: sarifUri(file) } } }],
  }));
  if (notifications.length || skippedNotes.length) invocation.toolExecutionNotifications = [...notifications, ...skippedNotes];
  return JSON.stringify({
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [{
      tool: {
        driver: {
          name: "unslop-anything",
          informationUri: "https://github.com/erkamyaman/unslop-anything",
          rules: rules.map((r) => ({
            id: r.id,
            shortDescription: { text: r.message },
            fullDescription: { text: `${r.message} ${r.fix}` },
            help: { text: r.fix },
            defaultConfiguration: { level: SARIF_LEVEL[r.severity] },
            properties: { family: r.family, severity: r.severity },
          })),
        },
      },
      invocations: [invocation],
      results: result.findings.map((f) => ({
        ruleId: f.rule,
        ruleIndex: index.get(f.rule),
        level: SARIF_LEVEL[f.severity],
        message: { text: f.message },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: sarifUri(f.file) },
            region: { startLine: f.line, snippet: { text: f.snippet } },
          },
        }],
      })),
    }],
  }, null, 2);
}

const USAGE = `Usage: unslop-anything detect [paths...] [--json | --sarif [file.sarif]] [--platform mobile|web|universal] [--fail-on critical|noticeable|minor] [--ignore rule,rule] [--include-tests] [--list-rules] [--version]

Scans mobile and web source for generated-looking UI, website-in-a-phone patterns,
and accessibility and motion defaults. The platform comes from the nearest
package.json; --platform overrides it.
--sarif prints SARIF 2.1.0 for GitHub code scanning, or writes it to the .sarif or .json file named after it.
Exit code: 0 clean, 2 findings at or above --fail-on (default minor), 1 error.
Silence one line with a comment: unslop-anything-ignore <rule-id>
Project config: .unslop-anything/config.json  { "ignoreRules": [], "ignorePaths": [] }`;

function main(argv) {
  const args = argv.slice();
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (args.includes("--version")) {
    console.log(PACKAGE_VERSION);
    return 0;
  }
  if (args.includes("--list-rules")) {
    console.log(args.includes("--json") ? listRulesJson() : listRules());
    return 0;
  }
  const json = args.includes("--json");
  const sarif = args.includes("--sarif");
  let sarifFile = null;
  let sarifSeen = false;
  if (json && sarif) {
    console.error("Choose one of --json and --sarif.");
    return 1;
  }
  const includeTests = args.includes("--include-tests");
  let platform = null;
  let failOn = "minor";
  const ignoreRules = [];
  const targets = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--platform") {
      platform = args[++i];
      if (platform === undefined) {
        console.error("Missing value for --platform. Choose from mobile, web, universal.");
        return 1;
      }
      if (!["mobile", "web", "universal"].includes(platform)) {
        console.error(`Unknown platform: ${platform}. Choose from mobile, web, universal.`);
        return 1;
      }
    } else if (a === "--fail-on") {
      failOn = args[++i];
      if (failOn === undefined) {
        console.error("Missing value for --fail-on. Choose from critical, noticeable, minor.");
        return 1;
      }
      if (!Object.prototype.hasOwnProperty.call(SEVERITY_RANK, failOn)) {
        console.error(`Unknown severity: ${failOn}. Choose from critical, noticeable, minor.`);
        return 1;
      }
    } else if (a === "--ignore") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) {
        console.error(
          "Missing value for --ignore. Pass rule ids separated by commas; see --list-rules."
        );
        return 1;
      }
      i++;
      const ids = value.split(",").filter(Boolean);
      if (!ids.length) {
        console.error("Missing value for --ignore. Pass rule ids separated by commas; see --list-rules.");
        return 1;
      }
      ignoreRules.push(...ids);
    } else if (a === "--sarif") {
      // The value is a file only when it looks like one, so `--sarif src/` still scans src/.
      if (sarifSeen) {
        console.error("--sarif takes at most one file and can be given only once.");
        return 1;
      }
      sarifSeen = true;
      const value = args[i + 1];
      if (value && !value.startsWith("--") && /\.(sarif|json)$/i.test(value)) sarifFile = args[++i];
    } else if (!a.startsWith("-")) targets.push(a);
    else if (!["--json", "--include-tests"].includes(a)) {
      console.error(`Unknown option ${a}\n\n${USAGE}`);
      return 1;
    }
  }
  const unknown = unknownRuleIds(ignoreRules);
  if (unknown.length) {
    console.error(`Unknown rule: ${unknown.join(", ")}. See --list-rules.`);
    return 1;
  }
  let result;
  try {
    result = scan(targets.length ? targets : ["."], { includeTests, ignoreRules, platform });
  } catch (err) {
    console.error(err.message);
    return 1;
  }
  if (result.filesScanned === 0 && !json && !sarif && !result.unreadable.length) {
    console.error(result.message);
    return 1;
  }
  if (sarif) {
    const text = toSarif(result);
    if (sarifFile) {
      const temp = `${sarifFile}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(temp, text + "\n");
        fs.renameSync(temp, sarifFile);
      } catch (err) {
        try {
          fs.rmSync(temp, { force: true });
        } catch {}
        console.error(`Could not write ${sarifFile}: ${err.message.split(temp).join(sarifFile)}`);
        return 1;
      }
    } else console.log(text);
  } else console.log(json ? JSON.stringify(result, null, 2) : formatText(result));
  if (result.unreadable.length) {
    console.error(`Could not read ${result.unreadable.length} file(s): ${result.unreadable.join(", ")}. The scan is incomplete.`);
    return 1;
  }
  if (result.filesScanned === 0) {
    console.error(result.message);
    return 1;
  }
  // Findings below --fail-on are still printed; only findings at or above
  // the threshold fail the scan. SEVERITY_RANK orders critical (0) above
  // noticeable (1) above minor (2), so a finding fails when its rank is
  // at most the threshold's rank. Default minor keeps today's behavior.
  const failing = result.findings.some((f) => SEVERITY_RANK[f.severity] <= SEVERITY_RANK[failOn]);
  return failing ? 2 : 0;
}

module.exports = { rules, scan, scanSource, blankComments, isSlopHue, main, STACK_BY_EXT };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
