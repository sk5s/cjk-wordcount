"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  countText,
  prepareText,
  stripHtml,
  stripMarkdown,
  detectFormat,
} = require("../lib/count");

const CLI = path.join(__dirname, "..", "bin", "cli.js");
const run = (args, input) =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8" });

test("純中文：每個字元算 1", () => {
  const r = countText("你好，世界！");
  assert.equal(r.cjk, 4);
  assert.equal(r.words, 0);
  assert.equal(r.total, 4);
});

test("純英文：以單字計算", () => {
  assert.equal(countText("Hello world, this is a test.").words, 6);
});

test("中英混合分開計算", () => {
  const r = countText("我愛 JavaScript 和 Node.js 123");
  assert.equal(r.cjk, 3);
  assert.equal(r.words, 4); // JavaScript, Node, js, 123
});

test("連字號與撇號連起來的算一個字", () => {
  assert.equal(countText("state-of-the-art don't it’s").words, 3);
});

test("日文與韓文", () => {
  assert.equal(countText("コーヒーを飲む").cjk, 7);
  assert.equal(countText("안녕하세요").cjk, 5);
});

test("includePunct 會把標點算進合計", () => {
  const r = countText("你好，世界！", { includePunct: true });
  assert.equal(r.punctuation, 2);
  assert.equal(r.total, 6);
});

test("HTML：移除 head、script、style 與標籤，並解碼實體", () => {
  const html = `<!doctype html><html><head><title>標題不算</title><style>p{}</style></head>
    <body><header>頁首</header><p>你好<b>世界</b></p><script>var a = "ignore me";</script>
    <p>Tom &amp; Jerry&nbsp;&#x4F60;</p><!-- 註解 --></body></html>`;
  const r = countText(stripHtml(html));
  // 頁首(2) + 你好世界(4) + 你(1) = 7；Tom, Jerry = 2
  assert.equal(r.cjk, 7);
  assert.equal(r.words, 2);
});

test("HTML：行內標籤不會把單字切開", () => {
  assert.equal(countText(stripHtml("<p>Hel<b>lo</b> world</p>")).words, 2);
});

test("Markdown：移除 front matter、程式碼區塊、圖片與連結網址", () => {
  const md = [
    "---",
    "title: 不算",
    "---",
    "# 標題",
    "",
    "這是 **粗體** 與 [連結文字](https://example.com/very/long/url)。",
    "![圖片說明](a.png)",
    "",
    "```js",
    "const ignored = 1;",
    "```",
    "",
    "- 清單項目 one",
    "> 引用 two",
  ].join("\n");
  const r = countText(stripMarkdown(md));
  // 標題(2) 這是(2) 粗體(2) 與(1) 連結文字(4) 清單項目(4) 引用(2) = 17；one, two = 2
  assert.equal(r.cjk, 17);
  assert.equal(r.words, 2);
});

test("Markdown：未關閉的程式碼區塊會吃到結尾", () => {
  const r = countText(stripMarkdown("正文\n```\n程式碼\n更多程式碼"));
  assert.equal(r.cjk, 2);
});

test("依副檔名判斷格式", () => {
  assert.equal(detectFormat("a.html"), "html");
  assert.equal(detectFormat("A.MD"), "markdown");
  assert.equal(detectFormat("a.txt"), "text");
  assert.equal(detectFormat("noext"), "text");
});

test("prepareText 會去掉 BOM", () => {
  assert.equal(countText(prepareText("\uFEFF你好", "text")).cjk, 2);
});

test("CLI：stdin 輸入與預設輸出", () => {
  const r = run([], "你好 world");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /中日韓 2 字｜英文 1 詞｜合計 3/);
});

test("CLI：--json 輸出", () => {
  const r = run(["--json"], "你好 world");
  const j = JSON.parse(r.stdout);
  assert.equal(j.total, 3);
  assert.equal(j.cjk, 2);
  assert.equal(j.words, 1);
  assert.equal(j.ok, true);
});

test("CLI：超過上限回傳 exit code 1 並告知需刪減多少", () => {
  const r = run(["--max", "3"], "一二三四五六");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /超過上限 3，需刪減約 3/);
});

test("CLI：低於下限回傳 exit code 1 並告知需補充多少", () => {
  const r = run(["--min=10"], "一二三");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /低於下限 10，需補充約 7/);
});

test("CLI：範圍內回傳 0", () => {
  const r = run(["--min", "2", "--max", "5"], "一二三");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /✅ 在範圍內（2–5）/);
});

test("CLI：--format 可覆寫 stdin 格式", () => {
  const r = run(["--format", "html", "--json"], "<p>你好</p><script>x y z</script>");
  assert.equal(JSON.parse(r.stdout).total, 2);
});

test("CLI：未知選項與錯誤數值回傳 exit code 2", () => {
  assert.equal(run(["--nope"], "x").status, 2);
  assert.equal(run(["--max", "abc"], "x").status, 2);
  assert.equal(run(["--min", "5", "--max", "3"], "x").status, 2);
});

test("CLI：找不到檔案回傳 exit code 2", () => {
  const r = run(["/no/such/file.md"]);
  assert.equal(r.status, 2);
});

test("CLI：多個檔案", () => {
  const f = path.join(__dirname, "fixture.md");
  const r = run([f, f, "--json"]);
  const j = JSON.parse(r.stdout);
  assert.equal(j.files.length, 2);
  assert.equal(j.files[0].format, "markdown");
});
