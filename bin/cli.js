#!/usr/bin/env node
"use strict";

const fs = require("fs");
const {
  countText,
  prepareText,
  detectFormat,
  normalizeFormat,
} = require("../lib/count");
const pkg = require("../package.json");

const HELP = `cjk-wordcount — 計算中日韓字數與英文單字數（中英混合也準確）

用法：
  cjk-wordcount <檔案...> [選項]
  cat draft.md | cjk-wordcount [選項]

選項：
  --min <數字>        字數下限，低於則以 exit code 1 結束
  --max <數字>        字數上限，超過則以 exit code 1 結束
  --format <格式>     html | markdown | text
                      （預設依副檔名判斷，stdin 預設 text）
  --include-punct     合計中納入標點符號
  --json              以 JSON 輸出
  -h, --help          顯示說明
  -v, --version       顯示版本

計算規則：
  合計 = 中日韓字元數 + 英文單字數（標點、空白預設不算）

Exit code：
  0 通過　1 不在 min/max 範圍內　2 參數或檔案錯誤
`;

class UsageError extends Error {}

function toCount(name, value) {
  if (value === undefined || !/^\d+$/.test(String(value))) {
    throw new UsageError(`--${name} 需要一個非負整數`);
  }
  return Number(value);
}

function parseArgs(argv) {
  const o = {
    files: [],
    json: false,
    includePunct: false,
    format: null,
    min: null,
    max: null,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      o.files.push(...argv.slice(i + 1));
      break;
    }
    if (a === "-") {
      o.files.push("-");
      continue;
    }
    if (a === "-h") {
      o.help = true;
      continue;
    }
    if (a === "-v") {
      o.version = true;
      continue;
    }
    if (!a.startsWith("--")) {
      o.files.push(a);
      continue;
    }

    const [key, inlineValue] = a.slice(2).split(/=(.*)/s);
    const takeValue = () => (inlineValue !== undefined ? inlineValue : argv[++i]);

    switch (key) {
      case "help":
        o.help = true;
        break;
      case "version":
        o.version = true;
        break;
      case "json":
        o.json = true;
        break;
      case "include-punct":
        o.includePunct = true;
        break;
      case "min":
        o.min = toCount("min", takeValue());
        break;
      case "max":
        o.max = toCount("max", takeValue());
        break;
      case "format": {
        const f = normalizeFormat(takeValue());
        if (!f) throw new UsageError("--format 只能是 html、markdown 或 text");
        o.format = f;
        break;
      }
      default:
        throw new UsageError(`未知的選項：--${key}`);
    }
  }

  if (o.min !== null && o.max !== null && o.min > o.max) {
    throw new UsageError("--min 不能大於 --max");
  }
  return o;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function evaluate(total, min, max) {
  if (max !== null && total > max) {
    return { status: "over", diff: total - max, ok: false };
  }
  if (min !== null && total < min) {
    return { status: "under", diff: min - total, ok: false };
  }
  return { status: "ok", diff: 0, ok: true };
}

function rangeLabel(min, max) {
  if (min !== null && max !== null) return `${min}–${max}`;
  if (min !== null) return `≥ ${min}`;
  return `≤ ${max}`;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    process.stderr.write(`錯誤：${err.message}\n\n${HELP}`);
    return 2;
  }

  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(`${pkg.version}\n`);
    return 0;
  }

  const inputs = opts.files.length ? opts.files : ["-"];
  if (inputs.length === 1 && inputs[0] === "-" && process.stdin.isTTY) {
    process.stderr.write(`錯誤：沒有指定檔案，也沒有從 stdin 收到內容\n\n${HELP}`);
    return 2;
  }

  const results = [];
  for (const file of inputs) {
    const isStdin = file === "-";
    let raw;
    try {
      raw = isStdin ? await readStdin() : fs.readFileSync(file, "utf8");
    } catch (err) {
      process.stderr.write(`錯誤：無法讀取 ${file}（${err.code || err.message}）\n`);
      return 2;
    }

    const format = opts.format || (isStdin ? "text" : detectFormat(file));
    const counts = countText(prepareText(raw, format), {
      includePunct: opts.includePunct,
    });
    results.push({
      file: isStdin ? "<stdin>" : file,
      format,
      ...counts,
      min: opts.min,
      max: opts.max,
      ...evaluate(counts.total, opts.min, opts.max),
    });
  }

  const allOk = results.every((r) => r.ok);

  if (opts.json) {
    const out =
      results.length === 1 ? results[0] : { ok: allOk, files: results };
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return allOk ? 0 : 1;
  }

  const multiple = results.length > 1;
  for (const r of results) {
    const prefix = multiple ? `${r.file}：` : "";
    process.stdout.write(
      `${prefix}中日韓 ${r.cjk} 字｜英文 ${r.words} 詞｜合計 ${r.total}｜字元 ${r.characters}\n`
    );

    if (r.status === "over") {
      process.stderr.write(
        `${prefix}❌ 超過上限 ${r.max}，需刪減約 ${r.diff}\n`
      );
    } else if (r.status === "under") {
      process.stderr.write(
        `${prefix}❌ 低於下限 ${r.min}，需補充約 ${r.diff}\n`
      );
    } else if (r.min !== null || r.max !== null) {
      process.stdout.write(`${prefix}✅ 在範圍內（${rangeLabel(r.min, r.max)}）\n`);
    }
  }
  return allOk ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`未預期的錯誤：${err && err.stack ? err.stack : err}\n`);
    process.exitCode = 2;
  }
);
