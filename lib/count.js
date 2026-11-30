"use strict";

// 中日韓字元：漢字、平假名、片假名、諺文，加上長音符號 ー（U+30FC、U+FF70）
const CJK_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30FC\uFF70]/gu;
// 英文（及其他拼音文字）單字：連字號、撇號連起來的算一個字
const WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const PUNCT_RE = /\p{P}/gu;

const NAMED_ENTITIES = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  copy: "©",
};

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === "#") {
      const isHex = e[1] === "x" || e[1] === "X";
      const code = isHex ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return m;
      }
    }
    const v = NAMED_ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const BLOCK_TAGS =
  "address|article|aside|blockquote|br|dd|details|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul";

/** 取出 HTML 的可見文字：移除 head、script、style 等，區塊標籤換成空白。 */
function stripHtml(html) {
  const s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, "gi"), " ")
    .replace(/<[^>]*>/g, "");
  return decodeEntities(s);
}

/** 移除 Markdown 語法：front matter、程式碼區塊、圖片、連結網址、標記符號。 */
function stripMarkdown(md) {
  let s = md.replace(/\r\n?/g, "\n");
  s = s.replace(/^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/, " ");
  s = s.replace(
    /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm,
    " "
  );
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<\/?[A-Za-z][^>]*>/g, " ");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  s = s.replace(/!\[[^\]]*\]\[[^\]]*\]/g, " ");
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  s = s.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  s = s.replace(/^[ \t]*\[[^\]]+\]:[ \t]+\S+.*$/gm, " ");
  s = s.replace(/\[\^[^\]]+\]/g, "");
  s = s.replace(/`+([^`]*)`+/g, "$1");
  s = s.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");
  s = s.replace(/^[ \t]*([-*_=])(?:[ \t]*\1){2,}[ \t]*$/gm, " ");
  s = s.replace(/^[ \t]*(?:>[ \t]?)+/gm, "");
  s = s.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, "");
  s = s.replace(/\*+/g, "").replace(/~~/g, "");
  return decodeEntities(s);
}

function normalizeFormat(f) {
  if (!f) return null;
  switch (String(f).toLowerCase()) {
    case "html":
    case "htm":
      return "html";
    case "md":
    case "markdown":
      return "markdown";
    case "text":
    case "txt":
    case "plain":
      return "text";
    default:
      return null;
  }
}

function detectFormat(filename) {
  const m = /\.([^./\\]+)$/.exec(filename || "");
  const ext = m ? m[1].toLowerCase() : "";
  if (["html", "htm", "xhtml"].includes(ext)) return "html";
  if (["md", "markdown", "mdx"].includes(ext)) return "markdown";
  return "text";
}

function prepareText(text, format) {
  const t = String(text).replace(/^\uFEFF/, "");
  if (format === "html") return stripHtml(t);
  if (format === "markdown") return stripMarkdown(t);
  return t;
}

/**
 * 計算字數。
 * - cjk：每個中日韓字元算 1
 * - words：英文等拼音文字，每個單字算 1
 * - total：cjk + words（includePunct 為 true 時再加上標點數）
 */
function countText(text, opts = {}) {
  const s = String(text).normalize("NFC");
  const cjk = (s.match(CJK_RE) || []).length;
  const words = (s.replace(CJK_RE, " ").match(WORD_RE) || []).length;
  const punctuation = (s.match(PUNCT_RE) || []).length;
  const characters = [...s.replace(/\s/gu, "")].length;
  const total = cjk + words + (opts.includePunct ? punctuation : 0);
  return { cjk, words, punctuation, characters, total };
}

module.exports = {
  countText,
  prepareText,
  stripHtml,
  stripMarkdown,
  decodeEntities,
  detectFormat,
  normalizeFormat,
};
