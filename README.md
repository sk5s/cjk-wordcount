# cjk-wordcount

計算中日韓字數與英文單字數的命令列工具，中英混合內容也準確。

LLM 以 token 處理文字，本來就不擅長精準數字數。這個工具把「計數」交給程式：寫完文章後跑一次指令，用輸出的數字當依據，超標就會以非 0 的 exit code 結束，並告訴你需要刪減或補充多少。

- 零依賴，Node.js 18 以上
- 支援純文字、HTML、Markdown，會先去除標籤與語法再計算
- 支援 `--min` / `--max` 範圍檢查，可直接放進 CI 或 agent 流程
- 支援 `--json` 輸出，方便程式解析

## 使用方式

```bash
npx cjk-wordcount article.md
npx cjk-wordcount page.html --min 800 --max 1200
cat draft.txt | npx cjk-wordcount --json
npx cjk-wordcount a.md b.md          # 多個檔案
```

輸出範例：

```
中日韓 1032 字｜英文 87 詞｜合計 1119
✅ 在範圍內（800–1200）
```

超標時：

```
中日韓 1380 字｜英文 120 詞｜合計 1500
❌ 超過上限 1200，需刪減約 300
```

（數字行在 stdout，❌ 訊息在 stderr。）

## 選項

| 選項 | 說明 |
| --- | --- |
| `--min <數字>` | 字數下限，低於則 exit code 1 |
| `--max <數字>` | 字數上限，超過則 exit code 1 |
| `--format <格式>` | `html`、`markdown`、`text`。預設依副檔名判斷，stdin 預設 `text` |
| `--include-punct` | 合計中納入標點符號 |
| `--json` | 以 JSON 輸出 |
| `-h`, `--help` | 顯示說明 |
| `-v`, `--version` | 顯示版本 |

選項值可寫成 `--max 1200` 或 `--max=1200`。

## Exit code

| 代碼 | 意義 |
| --- | --- |
| 0 | 通過（沒設定範圍，或在範圍內） |
| 1 | 不在 `--min` / `--max` 範圍內 |
| 2 | 參數錯誤或讀不到檔案 |

多個檔案時，只要有任何一個不通過就回傳 1。

## 計算規則

**合計 = 中日韓字元數 + 英文單字數**

| 項目 | 規則 |
| --- | --- |
| 中日韓字元 | 漢字、平假名、片假名、諺文，每個字元算 1（含長音符號 ー） |
| 英文單字 | 連續的字母或數字算 1 個；`state-of-the-art`、`don't` 這類以連字號或撇號連接的算 1 個 |
| 標點、空白 | 預設不算；加 `--include-punct` 才會把標點加進合計 |
| 數字 | 連續數字算 1 個單字（`2026` 是 1） |
| `snake_case` | 底線不是單字的一部分，算 2 個 |

### 各格式會移除什麼

**HTML**：`<head>` 整段（包含 `<title>`、meta）、`<script>`、`<style>`、`<noscript>`、`<svg>`、註解、所有標籤。`&amp;`、`&nbsp;`、`&#x4F60;` 等實體會先解碼。區塊標籤（`<p>`、`<div>` 等）視為單字邊界，行內標籤（`<b>`、`<a>` 等）不會把單字切開。

**Markdown**：YAML front matter、程式碼區塊（` ``` ` 與 `~~~`，未關閉時算到檔尾）、圖片、連結網址（保留連結文字）、行內程式碼的反引號（保留內容）、標題 `#`、引用 `>`、清單符號、粗斜體標記、HTML 標籤與註解。

> 如果你的規則跟上面不同（例如要把 `<title>` 算進去，或程式碼區塊也要算），可以先用 `--format text` 自行處理過內容再傳入。

## JSON 輸出

單一檔案：

```json
{
  "file": "<stdin>",
  "format": "text",
  "cjk": 1032,
  "words": 87,
  "punctuation": 96,
  "characters": 1310,
  "total": 1119,
  "min": 800,
  "max": 1200,
  "status": "ok",
  "diff": 0,
  "ok": true
}
```

- `status`：`ok`、`over`（超過上限）、`under`（低於下限）
- `diff`：超標或不足的數量，通過時為 0
- `characters`：所有非空白字元數（含標點），僅供參考，不影響 `total`
- `min` / `max`：沒設定時為 `null`

多個檔案時輸出 `{ "ok": true, "files": [ ... ] }`，每個元素格式同上。

## 給 AI agent 用

在 agent 的指令（system prompt、`CLAUDE.md`、`AGENTS.md` 等）加入：

```
不要自行估算字數。
寫完後必須執行 `npx cjk-wordcount@latest <檔案> --min 800 --max 1200`，
以輸出的數字為準。若顯示超過上限或低於下限，依「需刪減／補充約 N」修改後重跑，
直到通過為止。
```

建議寫成區間（`--min` 與 `--max` 同時設定），避免 agent 刪過頭。

### Claude Code hook（選用）

想讓每次寫檔後自動檢查，可以用 PostToolUse hook。Claude Code 的 hook 在 exit code 為 2 時，才會把 stderr 回饋給模型，所以要包一層把 1 轉成 2。以下是範例，實際格式請依你使用的版本確認：

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "f=$(jq -r '.tool_input.file_path'); case \"$f\" in *.md|*.html) npx cjk-wordcount@latest \"$f\" --min 800 --max 1200 >&2 || exit 2;; esac"
          }
        ]
      }
    ]
  }
}
```

## 在程式中使用

```js
const { countText, prepareText } = require("cjk-wordcount");

const text = prepareText(htmlString, "html"); // "html" | "markdown" | "text"
const { cjk, words, total } = countText(text);
```

## 開發

```bash
npm test
node bin/cli.js --help
```

## 發佈到 npm

```bash
npm view cjk-wordcount     # 回傳 404 代表名字可用
npm login
npm publish --dry-run      # 預覽會包含哪些檔案
npm publish
```

發佈前建議在 `package.json` 補上 `author`、`repository`、`homepage`，並把 `LICENSE` 裡的版權人改成你自己的名字。版本號發佈後不能覆蓋，改內容要先升版（`npm version patch`）。

## 授權

MIT
