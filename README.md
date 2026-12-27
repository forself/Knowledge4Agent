# Knowledge4Agent

[開啟知識庫](https://forself.github.io/Knowledge4Agent/) · [下載 ZIP](downloads/Knowledge4Agent.zip) · [SHA-256](downloads/Knowledge4Agent.zip.sha256) · [Pdf4Agent](https://forself.github.io/Pdf4Agent/)

瀏覽器端的個人文件知識庫。解壓縮後用桌面瀏覽器開啟 `index.html`，預設斷網即可使用。離線模式不需要 Node.js、帳號、API 金鑰或模型下載。手機請用支援完整資料夾的瀏覽器，系統預覽器可能無法載入相鄰的 JavaScript。原始檔案留在使用者裝置。選用外部問答服務時，確認後才將問題與引用片段送出。

## 1.5.2 本機模型載入

本版引用 Model4Agent 1.7.2。兩款 Qwen、MiniLM 和 mMARCO 的線上加速檔都會在載入錯誤時等候 350 毫秒，以同一網址及相同的完整性指紋再試一次。無法啟動 WebGPU 或運算中斷就改用 CPU。直接開啟離線檔案時不會改向外站補抓。透過 Model4Agent.backend(kind) 可檢視 resourceRetried、reason 和可選的 detail 固定代碼。

向 Ollama 或 LM Studio 查詢模型清單時，暫時性連線失敗可再讀取一次。傳送問題與文件仍需先確認，任何推論請求都不會自動重送。敏感模式維持禁止外傳。

## 1.5.1 第一次載入 WebGPU

透過網站首次啟用 GPU 時，若加速資源載入失敗，Model4Agent 會向同一來源再讀取一次。兩次均要求相同的 SHA-256 完整性驗證。若仍無法使用、解壓或驗證失敗、初始化逾時，會改在 CPU 上運算。直接開啟 `index.html` 的離線版只讀取本機檔案，遇到錯誤不會發出網站請求。取消載入與模型 ZIP 校驗失敗皆不會重試。

## 1.5.0 本機運算裝置

「文件問答」沿用 Model4Agent 的 Bricks4Agent 下拉選單與進度提示。選擇運算裝置，再載入原版模型 ZIP。改變選擇只影響下次載入，同時使用的語言模型、向量模型與重排模型可以各自選擇裝置。已載入清單會顯示實際使用的裝置。

| 運算模式 | 何時使用 |
|---|---|
| 自動（預設） | Qwen 0.5B 與 1.5B 在硬體支援 WebGPU 與 shader-f16 時嘗試加速。MiniLM 向量及 mMARCO 重排使用 CPU，避免短文頻繁搬移資料。 |
| 優先使用 WebGPU | 可比較顯示卡與 CPU 的速度。部分算子仍由 CPU 執行。向量與排序分數可能略有差異。 |
| 只使用 CPU | 記憶體有限、希望避開顯示卡初始化，或使用不支援 WebGPU 的裝置時適用。 |

第一次啟動 GPU 可能較費時，連續問答較有機會受益。瀏覽器自行選擇顯示卡。離線 ZIP 已內含按需讀取的兩個加速檔，無需另行下載推論引擎。若硬體不支援、初始化失敗或運算中斷，會在本機以原模型重試 CPU。停止操作或遇到模型包驗證失敗時不會重試。切回 CPU 不會改用雲端服務。

## 1.4.1 首頁載入

首頁依 Bricks4Agent 按鈕與選單的尺寸預留空間。文件問答的模型面板及連線設定在首次開啟時才從本機套件載入，全部檔案皆包含在離線 ZIP。搜尋、分類、相似文件及原本的程式介面仍可直接使用。

## 1.4.0 由 Model4Agent 提供檢索與問答

[Model4Agent](https://github.com/forself/Model4Agent) 統一提供文字檢索、分類、相似度、向量計算、重排、提問組合與回答核對。這些功能以[固定版本的瀏覽器檔案](models/SNAPSHOT.json)隨附。直接解壓使用，原有模型 ZIP 可繼續載入，無須另行下載模型管理中心。

Knowledge4Agent 負責文件與頁面文字匯入、本機儲存、備份、套用已確認的 OCR 字詞替換規則、使用者選定的查詢範圍與引用定位。提供給本機檢索引擎的索引資料只有識別碼、標題與逐頁原文。引擎不接觸資料庫、備份或原始檔案。外部服務只接收經使用者確認的請求。敏感模式禁止對外連線。

## 問答服務與傳送確認

開啟「文件問答」，先選擇本次要使用的服務與模型。關閉視窗會重設連線與配對碼。模型的使用費、連線方式與資料留存方式依服務提供者及使用者設定而異。

| 模式 | 查找資料 | 產生回答 |
|---|---|---|
| 瀏覽器離線（預設） | 本機字詞檢索，可搭配語意向量及重排模型 | 瀏覽器載入的語言模型。未載入時顯示原文 |
| 本機伺服器 | 同上 | 本機的 Ollama 或 LM Studio |
| 雲端 API | 本機字詞檢索 | 透過本機轉接程式交給選定的雲端服務 |
| 混合模式 | 本機查找，可先用已載入的向量或重排模型篩選段落 | 透過本機轉接程式交給選定的雲端服務 |

1. 使用瀏覽器內的離線模式可直接提問。若選擇其他模式，先依[連線說明](models/CONNECT.md)啟動所需服務，再設定服務商、模型和配對碼。本機服務支援符合瀏覽器連線限制的直連路徑。雲端金鑰保留在轉接程式，請勿在知識庫輸入金鑰。
2. 先選單一文件或分類，再調整「隨問題送出的原文上限」。每次開啟問答預設只取 1 段，最多 4 段。送出的文字可能包含姓名、金額或其他敏感資料。
3. 查詢後核對完整請求，再確認或取消。確認只適用於這次請求。不會自動傳送整份文件、檔名、索引、備份或其他問答紀錄。若文件文字本身含有檔名等資訊，仍可能成為選取的片段。沒有相關段落時不會送出。送出後停止等候無法撤回已送出的內容。
4. 敏感文件請由 `index.html#private` 開啟。此模式只提供離線問答，隱藏下載與服務設定，關閉問答後卸載模型。

## 模型管理中心

在「文件問答」下方選擇模型，查看下載大小、適用條件及授權。從 [Model4Agent](https://github.com/forself/Model4Agent) 的清單手動下載需要的 ZIP，並直接載入原檔。三種用途可以各自選用，每種最多載入一個。先前下載的 Knowledge4Agent 1.1.0 Qwen 離線包仍可使用。

| 用途 | 作用 |
|---|---|
| 語言模型（LLM） | 將原文整理成回答，不載入時只顯示來源段落。 |
| 語意向量（Embedding） | 用問題與原文的向量相似度補充字詞檢索，尋找措辭不同的相關段落。 |
| 重新排序（Reranker） | 逐一評估問題與候選原文的關聯，調整引用的先後次序。 |

問答會先限定文件或分類，選用檢索模型時最多比較 11 段候選原文，優先比較字詞符合程度較高的頁面，再取最多 4 段作為來源。提問明確指定押金或稅額時，會核對引用段落是否提到對應欄位。模型可能漏掉候選範圍外的內容或給不相關的段落高分。可先選擇單一文件縮小範圍。一般搜尋、分類與相似文件維持原有方法。模型與向量均不寫入詞庫或備份。

## 文件分析與本地問答

| 功能 | 用法 | 是否需要模型 |
|---|---|---|
| 自動分類 | 加入文件後，在類別選單篩選，再輸入關鍵字。依中、英、日文詞彙分數選出主要類別，證據不足留在「未分類」。 | 否 |
| 相似文件 | 從某份文件開啟相似清單，查看共同詞、文字相同或相似度，再點選結果回到頁面。 | 否 |
| 原文檢索 | 點「文件問答」在目前類別或指定文件中提問。查看原文、檔名和頁碼。 | 否 |
| 本機生成回答 | 在同一個問答視窗載入已下載的完整模型 ZIP，提問後點選來源核對。 | 是 |

[下載 Qwen2.5 0.5B Instruct 模型包（478.5 MiB）](https://github.com/forself/Knowledge4Agent/releases/download/v1.1.0/Knowledge4Agent-Qwen.zip) · [SHA-256](https://github.com/forself/Knowledge4Agent/releases/download/v1.1.0/Knowledge4Agent-Qwen.zip.sha256) · [中英文授權及來源](models/model-notices/Qwen-original.md)

**先完整解壓主程式，保留模型 ZIP 原檔。** 兩個檔案可先複製到無網路的電腦。生成回答需要支援 WebAssembly SIMD 的新版瀏覽器、足夠記憶體及 CPU 時間，下載與推論可能需要較久，手機可能無法配置足夠記憶體。啟動時不會下載或執行模型。離線包的權重、程式與授權檔依發行版固定，修改過或不相容的 ZIP 會遭拒絕。一般模式中，模型保留在目前分頁，按「卸載」、停止問答或離開頁面即可釋放。敏感模式隱藏下載連結，可手動載入事先準備的檔案，關閉問答視窗時會卸載模型。

文字相同以正規化後的內容判斷。外觀、檔案位元組或圖像可能不同，請自行比對，程式不會自動刪除。相似分數表示詞彙向量的接近程度。分類、索引與比較依據文件文字建立，掃描件請先 OCR。問答使用混合檢索，挑選最多四段原文送入本機模型。沒有符合條件的段落時只顯示查無證據。小模型可能漏答、誤解指示或生成原文沒有的結論。金額、日期及條款請點開來源逐項核實。

## 第一次使用

1. 預設為「暫存區」。若希望下次還能搜尋，**先開啟本機知識庫，再加入文件**。本機資料會以明文寫入 IndexedDB。切換區域會清空暫存內容，不會複製它。使用 `index.html#private` 可鎖定暫存模式。
2. 加入 PDF、UTF-8 TXT 或 Markdown。搜尋結果會顯示來源，點選即可查看頁碼、原始 PDF 與命中文字。只有影像的掃描文件請先在 Pdf4Agent 執行 OCR，再選「將 OCR 存入知識庫」。文字定位依 PDF 文字層而定，部分字型與掃描頁可能只能標示下方文字。
3. 開啟「OCR 校正詞庫」，填入原字與正字，確認後用範例文字檢查效果。只有明確確認的替換規則才會記住，不會自動改寫已收錄的原文。要在 Pdf4Agent 使用，請在手寫 OCR 的個人詞庫中確認匯入相容的規則。
4. 使用「備份與還原」下載 `.p4adb`。備份含原檔、逐頁文字及校正規則。留空密碼匯出明文，設定密碼使用 Web Crypto 的 PBKDF2-SHA-256 和 AES-256-GCM。密碼無法找回。還原會取代目前區域，請先備份。格式、密碼或容量檢查失敗時會保留原資料。

## 搜尋與範圍

| 模式 | 使用時機 | 做法 |
|---|---|---|
| 全文檢索 | 型號、關鍵字、原句 | 以倒排索引找出候選段落，再以正規化文字核對並還原原文位置 |
| 向量搜尋 | 字面不同但意思接近，例如「賠償」和「違約金」 | 以字詞與內建多語近義詞建立稀疏 TF-IDF 向量，計算餘弦相似度 |
| 混合搜尋 | 同時看重原文和近義詞 | 以倒數排名融合（RRF）合併兩組結果 |

索引會在首次查詢時由已儲存的頁面文字建立，記憶體中的索引可重用，資料異動會使其失效。近義詞有涵蓋範圍。檢索不依賴生成式模型。大量文字首次檢索可能需要等候。單一知識庫上限為 2,000 份文件、50,000 頁、原檔合計 128 MiB、文字 8,388,608 個 UTF-16 單位、2,000 條規則。裝置儲存和記憶體可能會先到上限。

## 資料邊界

預設使用瀏覽器本機模式。一般模式若選擇外部服務，請在送出前逐一檢視內容及接收端。儲存區以瀏覽器設定檔與來源隔離，同一來源的網頁可能讀到同一份資料。相同來源的兩個專案使用同名資料庫。`file://` 的儲存範圍由瀏覽器決定，換瀏覽器、重設網站資料、無痕模式、配額不足或不同來源都可能導致資料不可見。請定期將加密備份存放在其他位置。瀏覽器拒絕儲存時可在暫存區工作。敏感文件請使用可信裝置上的離線版本，不要在共用裝置啟用持久儲存。備份密碼僅保護匯出檔。

## Local WebGPU inference

On a web origin, Model4Agent retries an acceleration script once after a script loading error. The retry uses the same local site and requires the same integrity digest. Direct-file mode never makes this network retry. Failed decompression, hash mismatch after decoding, initialization timeout or device failure select the local CPU path. A successful second load exposes `resourceRetried: true` in `Model4Agent.backend(kind)`.

Choose an execution mode before loading each original model ZIP. The default tries hardware WebGPU with shader-f16 for the two Qwen models and uses the CPU for the quantized MiniLM and mMARCO short-text workloads. Choose GPU preference to try mixed execution or CPU only to avoid GPU initialization. A new choice applies on the next load. The shared Model4Agent panel shows the active device for each role.

The app ZIP includes local acceleration scripts loaded on demand. On incompatible browsers or failed GPU runs, the worker retries the same verified model on CPU. No request is forwarded to a remote service. Cancellation and model verification failures do not start another worker. GPU initialization has a cost, and device choice can affect latency, memory and numerical scores.

## Service modes and consent

The default runs entirely in the browser and still supports direct offline opening of `index.html`. For optional Ollama, LM Studio, hosted API and hybrid generation, see [connection setup](models/CONNECT.md). The cloud mode uses local lexical retrieval. Hybrid mode can also use locally loaded embedding and ranking models. Only approve a request after reviewing the destination, selected model, prompt and excerpts. A new session defaults to one excerpt with a maximum of four. The original files and database stay in the browser. The selected passages may still contain private data. Cancelling after transmission cannot recall a request. Private sessions (`#private`) disable external connections and downloads. No provider API key belongs in the web interface.

## Browser API

Load the classic script locally. A default session is transient. Pass `{persistent:true}` only after consent, check `db.persistent`, and use a dedicated origin when you need isolation. No runtime package manager or network service is required.

```html
<script src="models/retrieval.js"></script>
<script src="knowledge.js"></script>
<script>
(async () => {
  const db = await Knowledge4Agent.open()
  try {
    const id = await db.add({title:'Terms', type:'text/plain', pages:['提前終止契約時應支付違約金。']})
    console.log(await db.search('賠償', {mode:'hybrid', limit:10}))
    await db.learn('辦工', '辦公')
    console.log(await db.correct('辦工室'), await db.get(id))
    const bytes = await db.backup()
    const copy = await Knowledge4Agent.open()
    await copy.restore(bytes)
    console.log(await copy.list())
    copy.close()
  } finally { db.close() }
})()
</script>
```

The API accepts an optional original `bytes: Uint8Array`. Search results include the document id, one-based page number, snippet, original text ranges and score. Other operations include `remove(id)`, `corrections()`, `forget(from)`, `clear()`, `backup(password)` and `restore(bytes,password)`. Restore replaces the active collection. A password protects the backup file only. Local IndexedDB content is plaintext. Retrieval uses lexical matching, sparse vectors and reciprocal rank fusion. Classification and similarity use local term weights. Q&A retrieves up to four source passages before optional generation. Keep the model ZIP intact and select it explicitly after extracting the app. It runs in a disposable CPU worker without contacting any server. Check the answer against the source pages.

Load `models/retrieval.js`, `knowledge.js`, `models/catalog.js`, and `models/manager.js` as classic scripts. The optional `model.js` adapter supports the previous KnowledgeModel generation API when the manager is loaded. Pass files selected by the user, up to one ZIP per role. Preserve citations in the interface even if generation fails.

```js
async function analyze(db, id, question, files) {
  const models = Model4Agent
  try {
    for (const file of files) await models.load(file, {onProgress:console.log})
    const result = await Model4AgentRetrieval.answer(question, {
      retrieve:db.retrieve, scope:{id,limit:4}, models,
      onSources:sources=>console.log('Review original pages',sources.map(s=>s.page))
    })
    return result
  } finally {
    models.unload()
  }
}
```

With the Model4Agent 1.7.2 snapshot, pass `{backend:'auto'}`, `{backend:'gpu'}` or `{backend:'cpu'}` to `Model4Agent.load`. Read `Model4Agent.backend(kind)` for `llm`, `embedding` or `reranker`. The legacy `KnowledgeModel.load` forwards the same options and `KnowledgeModel.backend` reports the LLM state. Only model metadata is returned.

Only optional Q&A retrieval uses the neural encoders. The lexically strongest scoped pages enter an eleven-excerpt pool first. Additional pages can enter when slots are available. A passage with weak lexical coverage must pass thresholds for each loaded model. With the current packs, the minimum cosine is 0.48 and the minimum ranking logit is 0 alone or −2 when supported by the embedding. The final score averages the lexical score and any available cosine and sigmoid-scaled logit scores. The first four distinct pages are returned at most. These thresholds are heuristic and may miss relevant passages or surface irrelevant ones.

Remove the id restriction to ask across the library. Use `npm run test:pack` with the verified ZIP in dist/ for full model tests. Model4Agent now owns model packaging and inference. The shared retrieval index reads only identifiers, titles and page text. Knowledge4Agent retains data storage, scope, privacy checks and page navigation. A same-origin classic script using knowledge.js alone can load the sibling retrieval runtime when first requested. To refresh [the model manager snapshot](models/SNAPSHOT.json), use `npm run vendor:models` with a clean, committed Model4Agent checkout next to this repository. Run `npm run test:models` with the extra ZIPs in its dist/ directory.

## Development

Development and the optional loopback relay use Node 22+. The offline app runs without it. Run `npm ci`, `npm test`, `node tests/ui.mjs --edge --mobile` and `npm run build`. The tests use temporary browser profiles and synthetic files. `npm run test:providers` intercepts the local service requests with a test fixture and checks consent and privacy without provider accounts. The build verifies local files and license texts, assembles the ZIP, reads it back and checks every digest. To exercise the extracted version run `node tests/ui.mjs --root output/extracted-<hash>`. To test a hosted installation use `--url https://forself.github.io/Knowledge4Agent/`.

Run `npm run test:startup -- --root output/extracted-<hash>` for local HTTP, a 350 ms delay on the application script and disconnected file loading. The test records first paint, readiness and layout shifts on desktop, tablet and phone viewports. It verifies that the Q&A controls load on first use and that the search form and footer stay in place during startup.

Run `npm run test:gpu -- --root output/extracted-<hash>` with the four original ZIPs in the sibling Model4Agent dist directory (or use `--packs <directory>`). This exercises the Bricks controls, lazy loading and CPU fallback against verified local models. For a real hardware run, add `--hardware` on a computer whose browser supports WebGPU.

To repeat cold MiniLM loads with hardware WebGPU, run `npm run test:minilm -- --root output/extracted-<hash>`. Use an original MiniLM ZIP in the sibling Model4Agent dist directory or supply `--packs <directory>`. The test opens a fresh browser context for each trial. It checks both disconnected file loading and local HTTP three times per viewport at 1366, 768 and 390 CSS pixels. It validates the output vector, ranking, queue submissions and actual GPU dispatches. A CPU retry is recorded separately and does not count as GPU acceleration. Add `--url https://your-host/Knowledge4Agent/` to exercise a specific HTTPS deployment or `--prime-qwen` to perform a local Qwen 0.5B inference first.

To refresh components, check out the pinned Bricks4Agent and Pdf4Agent next to this repository, then run `npm run vendor:ui`. The exact source commit and asset digests are recorded in [vendor/sources.json](vendor/sources.json). Bricks4Agent supplies the interactive controls, including dialogs and file pickers. PDF.js is loaded when a PDF needs to be processed.

[MIT license](LICENSE) for original code. [第三方聲明與授權 / Third-party notices](THIRD_PARTY_NOTICES.md).
