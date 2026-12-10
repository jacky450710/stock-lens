# NAS 收集器 v0.3.6 盤後分 K 更新

## 採集與發布

既有 `run.sh run` 和 `daily-publisher/daily_publish_v036.sh` 都會在日行情入庫後執行 `minutes-batch`。採集股池涵蓋最新已收盤交易日中，上市與上櫃可發布日行情內有成交的普通股。既有自選股優先，其餘優先更新快取最舊的個股。任一市場缺少當期行情時，`data/minute_batch_status.json` 會顯示缺少的市場。原 SQLite 歷史透過既有 `save_minutes` 保留，原始行情回應繼續做 SHA-256 驗證。

每批預設最多 3,600 秒，逐股請求相隔至少 1 秒，HTTP 429 會結束當批。若首輪部分完成，下一輪會依同交易日的進度接續。原設定如有 `minute_active_limit` 正整數，移除此設定或設為 `0` 即可採用完整股池。可用 `minute_batch_max_seconds` 與 `minute_request_gap_seconds` 調整單批時間和間隔。

- `data/minutes_latest.json` 是索引。分片位於 `data/minutes/{market}/{prefix}.json`，各股保留最近最多 180 根實際 15 分 K。SQLite 保留原有歷史。
- 60 分 K 從台北時間 09:00 起聚合。一般時段需四根 15 分 K，13:00–13:30 需兩根。有缺棒的 60 分區間不輸出。
- 雙層漢堡沿用網站條件。兩個週期各需 13 根完成棒，且最新訊號須同一交易日。最新 15 分收盤價須大於或等於兩個週期的 MA5 和 MA10，四條均線的三棒斜率須各自大於或等於 −0.5%。
- 既有每日發布把分鐘索引及分片納入 Generation、Manifest、Cloud Sync 逐檔雜湊核對和 R2 指標切換。可依序核對 `minute_batch_status.json` 的 `remaining` 和 `missingQuoteMarkets`、分鐘索引的 `count`、分片的 `dataDate`，以及正式發布後的 `publication_report.json` 遠端驗證結果。

既有 DSM 任務命令可沿用。建議在採集與發布任務之間留足執行時間，採集執行期間使用既有 SQLite 鎖。若當天需要續跑，確認日行情已入庫後可用 `sh /volume1/docker/nas-collector/run.sh --cutoff 15:30 minutes-batch`，接著用原發布任務匯出並發布。若原排程使用其他截止時間，沿用該時間。

## DSM 一鍵更新

GitHub 儲存庫為私人。先在 NAS 將一枚僅對 `jacky450710/stock-lens` 有 `Contents: Read` 權限的 fine-grained PAT 存成 `/root/.stock-lens-github-token`，檔案權限設為 `600`。在舊採集或發布工作結束後，於 DSM 任務排程器新增「使用者自訂指令碼」，以 `root` 執行下列指令一次。需要現有 v0.3.6 安裝、Python 3.8 以上以及 Docker Compose。

```sh
set -eu
PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:/var/packages/ContainerManager/target/usr/bin:/var/packages/Python3/target/bin:$PATH"
export PATH
cd /volume1/docker/nas-collector
sh -n run.sh
if [ -f daily-publisher/daily_publish_v036.sh ]; then
  sh -n daily-publisher/daily_publish_v036.sh
fi
docker compose config -q
stage=$(mktemp -d)
trap 'rm -rf "$stage"' 0
python3 - "$stage" <<'PY'
import json, pathlib, re, sys, urllib.request

dest = pathlib.Path(sys.argv[1])
token = pathlib.Path('/root/.stock-lens-github-token').read_text().strip()
base = 'https://api.github.com/repos/jacky450710/stock-lens/'

def get(path, accept='application/vnd.github+json'):
    headers = {'Authorization': 'Bearer ' + token, 'Accept': accept,
               'X-GitHub-Api-Version': '2022-11-28'}
    with urllib.request.urlopen(urllib.request.Request(base + path, headers=headers), timeout=60) as response:
        return response.read()

sha = json.loads(get('git/ref/heads/deploy/pages'))['object']['sha']
if not re.fullmatch(r'[0-9a-f]{40}', sha):
    raise SystemExit('Invalid GitHub commit SHA')
for name in ('install-minute-batch.py', 'minute_batch.py', 'news_briefing.py', 'earnings_calls.py',
             'youtube_analysis.py', 'youtube_market.py', 'youtube_sources.py', 'youtube_channels.json', 'MINUTES-UPDATE.md'):
    (dest / name).write_bytes(get('contents/nas-collector/' + name + '?ref=' + sha,
                                 'application/vnd.github.raw+json'))
print('Downloaded deploy/pages ' + sha, flush=True)
PY
python3 "$stage/install-minute-batch.py" "$PWD"
docker compose build collector
module_sha=$(sha256sum minute_batch.py)
docker compose run --rm --no-deps --entrypoint python collector -c \
  'import hashlib, minute_batch, pathlib, sys; sys.exit(hashlib.sha256(pathlib.Path(minute_batch.__file__).read_bytes()).hexdigest() != sys.argv[1])' "${module_sha%% *}"
sh run.sh minutes-batch --help
sh run.sh news-briefing --help
sh run.sh earnings-calls --help
sh run.sh youtube-analysis --help
sh run.sh daily-publish --help
source_sha=$(sha256sum main.py)
sh run.sh installation-check --expected-source-sha "${source_sha%% *}"
cp "$stage/install-minute-batch.py" "$stage/MINUTES-UPDATE.md" .
echo "INSTALLATION_CHECK_PASS"
```

安裝器會備份 `main.py` 與 `Dockerfile`，更新後沿用本機設定、掛載、原排程和 Cloud Sync。更新任務只驗證程式入口、映像和現有資料庫，正式採集與 R2 發布由原排程執行。若更新失敗，可查看 DSM 任務輸出及 `data/collector.log`，修正後重跑同一指令。

## 漢堡單請求摘要

新 `minutes_latest.json` 包含 `hamburgerSummaryVersion: 1`、`hamburgerSummary[]` 與 `summaryCount`；逐檔列出實際日期、名稱、市場、收盤、15m/60m MA5/MA10 與3棒斜率。未滿期為 `complete:false`、`hamburgerMatched:null`，不冒充不符合。原始分片及雜湊／Generation 發布流程保留。

已安裝分K擴充的NAS，只需更新 `minute_batch.py` 後在原目錄執行 `docker compose build collector`、`sh run.sh export`，再執行原發布流程；無需重收分鐘資料、重建SQLite或新增排程。網站對舊索引自動使用12路併發相容讀取；摘要快速路徑需NAS完成本次匯出及既有遠端發布驗證後才會啟用。

## 全市場日線預計算摘要

更新本目錄 `minute_batch.py` 與 `install-minute-batch.py` 後，在既有NAS目錄依序執行：

```sh
python3 install-minute-batch.py .
docker compose build collector
sh run.sh export
```

再沿用原有發布命令完成 Cloud Sync 與遠端雜湊驗證。不必重收分K、重新回補全市場、重建SQLite或新增排程。安裝器會在既有 export 中加入冪等日線摘要掛接；原 market_latest.json 的 Generation／Manifest／SHA 發布流程保留。

`market_latest.json.dailyTechnicals` 包含每檔MA5/10/20、前5/20日均量與量比、前20日最高（排除當日）、KD(9,3,3)、MACD(12,26,9)、RSI(6,12)及實際價量歷史天數。所有資料只由既有 `quotes` 與 `publishable quote_reports` SELECT 得到，每股最多60筆實際日行情，沒有SQLite寫入或外部請求。SMA含當日、均量基準不含當日；KD以50/50起始、MACD的EMA以首筆收盤起始、OSC=2×(DIF−DEM)、RSI使用Wilder平滑，與現有一般日K計算口徑一致。

未滿N日的MA、未滿N個先前交易日的均量均為null；KD交叉至少10筆、鈍化至少11筆、MACD至少35筆、RSI6/12至少7/13筆。`availablePriceDays`、`historyFrom`與全市場最小／最大歷史天數如實呈現。法人已滿60天不代表SQLite同樣有60天日行情；若實際只有少量價量日期，匯出會明確標示，不能憑法人股數製造歷史K線。

兩站優先讀取此單一日線摘要，依 Generation＋generatedAt＋指標版本共用既有 IndexedDB 選股快取。摘要存在時不再跑瀏覽器逐股日K掃描或300檔候選限制；沒有摘要時才查R2歷史，只有仍欠所選條件的真實資料才保留舊備援。

## 平日07:00盤前摘要

更新 `minute_batch.py`、`install-minute-batch.py` 後，沿用原目錄執行 `python3 install-minute-batch.py .`、`docker compose build collector`。安裝器只為現有run.sh的premarket命令增加主機端Cloud Sync交接；不改Docker掛載、SQLite、會員或同步設定。

DSM原生工作排程器設為週一至週五、Asia/Taipei 07:00，指令唯一為：

```sh
cd /volume1/docker/nas-collector && sh run.sh premarket
```

本次未存取NAS或啟用排程。新命令不開SQLite、不跑全市場回補，只讀取五項美股／ADR日收盤及期交所公開日報（必須明列盤後時段、TX月契約；若未公告不冒用日盤）。美股與夜盤日期皆保留實際來源日期；來源不足標PARTIAL、全失敗保留前一版。

輸出 `data/premarket_latest.json`，由既有主機run.sh核對SHA後原子交接到既有 `r2-sync/premarket_latest.json`，讓Cloud Sync照原設定上傳私人R2。容器只寫既有data掛載，不增加r2-sync掛載或S3上傳。交接狀態 `remoteVerified:false`，不把本機完成誤稱遠端已同步。網站讀不到該檔時略過盤前區塊，不遮住今日其他內容。

## 盤前報告v2與晚上重新整理

NAS更新 `minute_batch.py` 並重建原 collector 映像即可，保留既有 `run.sh premarket` 與平日07:00排程。新輸出含四大指數、TSM／UMC／ASX／NVDA／TSLA、USD/TWD、^TNX十年殖利率、官方夜盤高低點與同契約日盤比較；並內嵌 `conclusion`、`nightTable`、`nightLevels`、`focus`（3點）及 `watch`（7項）四大區塊。

兩站預設讀私人R2，卡片重新整理呼叫共用 Pages 後端代理（30秒內單次請求共用、固定來源、有限並行、429停止新Yahoo請求），不寫R2、不扣會員分析額度。夜盤優先嘗試期交所公開盤後報價；如不可用，明示官方日報或保留資料的日期，未收盤不稱收盤。

Yahoo／期交所端點實際可用性尚需上線環境驗證；此任務依要求沒有沙盒對外測試。外資現貨以可驗證BFI82U日期為準；外資期貨淨部位目前尚無已接通的可核對來源，明確留缺，不把價格或零值冒作部位。摘要只用已取得價量事實，不捏造新聞事件、支撐壓力或保證開盤預測。

## 一次性 Yahoo 日 K 回補

在原 NAS 目錄更新 `install-minute-batch.py` 與 `minute_batch.py` 後執行：

```sh
cd /volume1/docker/nas-collector
python3 install-minute-batch.py .
docker compose build collector
sh run.sh quotes-backfill
sh run.sh export
```

每檔上市／上櫃普通股依各自的交易日曆補最近 60 個已完成交易日。Yahoo 使用日線三個月區間，保留原始回應雜湊。既有同股同日 SQLite 列全數保留，後續正式官方行情可取代先前的 Yahoo 回補列。Yahoo 供應商的歷史價格可能已反映拆股，不當作交易所原始報價。

預設執行完整名冊，單一請求、至少相隔 3 秒。數千檔可能需要數小時，宜避開每日收集時段。可用 `sh run.sh quotes-backfill --max-symbols 200` 限制每趟嘗試檔數。遇到 Yahoo 429 立即停止，依 `Retry-After` 或至少 15 分鐘暫停，重跑同一指令會續接原視窗。可用 `--through YYYY-MM-DD` 固定目標，`--retry-incomplete` 重試已查過但仍缺資料的股票。

`data/quotes_backfill_status.json` 記錄兩市場滿 60 日檔數、逐檔缺少日期及來源錯誤。新上市、停牌、無成交、供應商缺漏或官方既有空值可能少於 60 筆，指標仍依實際可用資料計算。覆蓋不滿時查看 `COVERAGE_PARTIAL`；人工停止後可重跑。

重新匯出會把已標記的 Yahoo 日 K 納入 `market_latest.json.dailyTechnicals`，不新增 Yahoo 的 `quote_reports`，也不把 Yahoo 列納入當日官方報價與對帳。要讓網站取得新版，沿用原 Cloud Sync 發布與遠端驗證流程。

### 上櫃續補與結算日夜盤

從 `deploy/pages` 更新 `install-minute-batch.py` 和 `minute_batch.py`，執行 `python3 install-minute-batch.py .` 和 `docker compose build collector`。然後重跑 `sh run.sh quotes-backfill`，舊進度中標為 `SOURCE_ERROR` 的股票會自動再排入，已滿 60 日或已完成的股票保留進度。Yahoo 日 K 回補使用單一 IPv4 HTTPS 連線，成功回應讀完後重用連線，每次請求至少間隔 3 秒。若 NAS 回報 Errno 99，會額外暫停 15 秒後處理下一檔，429 仍會依原有規則停止整批。回補後執行 `sh run.sh export` 並沿用既有發布流程。

`premarket` 預設保留期交所官方盤後日報，資料尚未到齊時也會查詢官方公開報價。月契約在台北時間第三個週三 13:30 起排除，後續夜盤使用可取得的次月契約。缺少新契約時顯示待更新，日報與公開報價保留來源交易日和時段。特殊假日調整仍須對照期交所公告。

### 美股盤前收盤日對齊

從 `deploy/pages` 更新 `install-minute-batch.py` 和 `minute_batch.py`，執行 `python3 install-minute-batch.py .`、`docker compose build collector`，再執行 `sh run.sh premarket`。日 K 的 UTC 午夜日期標籤保留該日期，正常開盤時間戳轉成紐約交易日。缺最後一根日 K 時，可用同日已到收盤時間的例行盤報價，比較上一交易日的日 K 收盤。

`usTradeDate` 是本次美股摘要使用的紐約交易日。若供應商個別代號較慢，會沿用先前已取得的同日收盤，或標示該交易日待更新。例如指數是 11/18 而個股只回 11/17 時，個股的舊漲跌不會混入 11/18 摘要。

### 台指期 MIS 夜盤時間與日報比對

從 `deploy/pages` 更新 `minute_batch.py` 與 `install-minute-batch.py`，執行 `python3 install-minute-batch.py .`、`docker compose build collector` 和 `sh run.sh premarket`。既有同步流程會發布新版 `premarket_latest.json`。

期交所 MIS 的 `MarketType=1` 回傳夜盤開盤日 `CDate`。`CTime` 早於 06:00 時，實際成交日為開盤日加一日。交易日為開盤日之後的第一個台股交易日，依收集器保存的官方行事曆跳過已知休市日。輸出 `quoteAt` 為台北實際成交時間，`date`／`tradeDate` 為歸屬交易日。

例如 `TXFL6-M` 的 `CDate=20261120`、`CTime=045959`，成交時間為 `2026-11-21 04:59:59`，歸屬 `2026-11-23`。月契約依代碼辨識，現貨和價差單會排除。`Status=TC` 或該夜盤已過 05:00 時標為收盤。MIS 的有效近月交易日與日報相同或更新時採用 MIS 報價。

### 全市場季報與三率三升

更新本目錄的 `minute_batch.py` 和 `install-minute-batch.py` 後，在既有收集器目錄執行：

```sh
python3 install-minute-batch.py .
docker compose build collector
sh run.sh fundamentals
```

首次執行以表單 POST 依市場與季別讀取 MOPS 綜合損益表。每次請求間隔 0.75 秒，保存最近 12 季與用於換算最早單季的比較基期。新表 `financial_mops_reports` 位於既有 SQLite，保留已完成的歷史與最近一次取得的報表。重跑會跳過已存的舊季，最近兩季每 24 小時可重新讀取。若個別季別回傳空表或暫不可用，已取得的資料仍會匯出，缺欄位保留空值。執行紀錄在 `data/collector.log`。

`sh run.sh fundamentals` 會直接從 SQLite 匯出季報，`sh run.sh export` 也會一併匯出。主機端 `run.sh` 將檔案交接到既有 `r2-sync/` 目錄，由原同步工作上傳私人 R2。財報使用自己的內容版本號，不需等待行情生成新版本。若要自動更新，可在原 DSM 排程機制安排 `sh run.sh fundamentals`，避免與其他使用同一資料庫的收集工作同時執行。

`fundamentals` 也會讀取兩個交易所的公司基本資料批次表，將最近一次有效快照留在 SQLite 的 `financial_company_profiles`。上市取 TWSE `t187ap03_L`，上櫃取 TPEx `mopsfin_t187ap03_O`。同一市場 24 小時內續用已保存批次，來源暫時失敗時保留快照。分片新增公司全名、官方產業代碼、實收資本額（元）與發行普通股數（股）。網站以最近有效收盤價乘股數算市值。

安裝更新後首次執行 `sh run.sh fundamentals` 會重讀尚未含稅前淨利欄位的既有季報。依年度累計營收及稅前淨利算累計比率，單季先將兩項金額分別扣除前季累計再計算，保留來源沒有的比率為空值。稅前淨利率及公司資料均隨既有分片交接至 R2。僅執行 `export` 時使用 SQLite 已保存資料。

### 每股自由現金流與現金噴泉

`sh run.sh fundamentals` 會用 MOPS `ajax_t163sb20` 收集上市與上櫃的最近三個完整年度、今年最新已公布累計季及去年同期，依市場與期別續存至 `financial_mops_cash_flow`。已有的歷史報表可續用，最新累計季每 24 小時刷新，未取得的期別在後續執行補抓。若 TTM 基期尚缺，只顯示已取得的年度數據，並在最近三年度齊全時使用年度資料判定策略。

自由現金流為營業與投資活動淨現金流的合計。TTM 對兩項金額各自使用「去年全年＋今年累計－去年同期累計」。報表以千元保存，每股數值用合計乘 1,000 再除以公司基本資料的已發行普通股數（股）。缺發行股數時，仍顯示兩項現金流金額，每股數值與策略判定留空。

現金噴泉以 TTM 與前兩個年度比較，或使用最近三個完整年度。三期齊全時才判定，最新一期必須為正。連年成長門檻為增加至少 1 元，或在基期為正時至少成長 30%。跳升創高則比較前兩期平均，平均為正需高出至少 30%，平均為零或負則最新一期至少 1 元。摘要與前綴分片隨既有基本面世代交接，附上各期金額、每股數值、變化與策略結果。

### 近 15 個月營收與基本面分片

`sh run.sh fundamentals` 同時抓取 MOPS 上市／上櫃的國內（`_0`）及國外（`_1`）Big5 月報，依市場、月份、來源記錄於 SQLite。完成的來源可續用，缺報會在下次執行補抓。

`fundamentals` 和 `export` 產生 `data/fundamentals_summary.json` 與 `data/fundamentals/{TWSE|TPEx}/{前兩碼}.json`。既有 Cloud Sync 需包含這個檔案及子目錄。選股讀摘要，個股只讀對應前綴分片。舊 `fundamentals_latest.json` 可留作相容備援。同期成長或新高只依已公布且連續的月份計算，未公告月份不補零。

## 17:30 收盤發布加收 ETF 與日 K 分片

更新本目錄的 `install-minute-batch.py` 和 `minute_batch.py`，沿用原 NAS 的來源目錄執行安裝及建置。既有 17:30 DSM 發布工作可沿用，請以發布驗證回報的交易日確認該次更新。

```sh
python3 install-minute-batch.py .
docker compose build collector
```

收盤匯出重用 SQLite 已入庫的普通股日 K，以及原採集工作留存、以 SHA-256 核對的 TWSE／TPEx 收盤和法人原始回應。符合 ETF 代號的有效資料進入獨立的 `etf_quotes`、`etf_institutions`，原普通股資料、覆蓋率及智能選股名冊沿用原口徑。缺少 ETF 法人列時保留缺值。若需要 ETF 歷史回補，先確認原收盤工作已收到 ETF 報表，再依原斷點與 429 節流執行 `sh run.sh quotes-backfill --etfs popular`（各市場成交值前 50）或 `sh run.sh quotes-backfill --etfs all`。Yahoo 回補只填缺日，正式收盤列優先。

`sh run.sh export` 會在 `data/` 產生 `etfs_latest.json` 與 `daily/{TWSE|TPEx}/{prefix}.json`。ETF 使用 `00.json`。檔案含匯出世代、目標交易日、最多 60 個交易日的原始 OHLCV，以及每根 K 棒的成交量來源。若前一交易日有已驗證的官方收盤且與交易所公布的漲跌口徑一致，摘要也會附上前收價格及日期。分片大小依代號群組股數而異。網站較長的區間會使用現有的 Yahoo 一年日 K 備援補早期資料。

沿用既有 Cloud Sync 發布流程，將這些檔案隨同正式世代交接至 `r2-sync/nas-v036/generations/{generationId}/`。原發布者會根據 `transfer.tsv` 複製 ETF 摘要與 `daily/`，並校驗遠端檔案大小與雜湊後才切換 `nas-v036/latest.json`。若使用既有手動交接，也應複製世代目錄內的摘要與分片，依原流程驗證後再切換指標檔。NAS 資料驗收以新世代實際出現在 R2 為準。更正世代亦同：驗收以含更正值的新世代實際出現在 R2 為準，舊世代保留供歷史追溯。

鎖版的有字母 ETF（如 `00981A`）使用同一套會員權限及同股同日扣次。正式 Gateway 必須先採用現有 `public.locked_v2_gateway` 定義中的 ETF 代號驗證更新。資料表、角色與扣次函式維持原樣。

### 17:30 大盤與台指期籌碼

將本版 `minute_batch.py` 與 `install-minute-batch.py` 放回原收集器目錄，執行 `python3 install-minute-batch.py .` 和 `docker compose build collector` 一次。原 17:30 工作的 `export` 會產生 `data/market_chips_latest.json`，沿用既有 manifest、雜湊驗證與 Cloud Sync 交接至 `r2-sync/nas-v036/generations/{generationId}/market_chips_latest.json`。執行主機端的 `sh run.sh export` 或 `sh run.sh run` 時亦會交接至 `r2-sync/market_chips_latest.json`。

BFI82U 與 MI_MARGN 的金額統一存為元，融券變動為張。指數成交金額來自 FMTQIK 與 FinMind 櫃買日成交資料；亦保留前一交易日普通股成交金額合計供相同口徑回退。融資維持率依同日收盤與融資明細計算。NAS 的 `data/market_chips_history.json` 留存最近 30 筆現貨資料。

台指期籌碼改用期交所官方 CSV 下載端點，以表單 POST 查詢並以 CP950 解碼。

- `futContractsDateDown` 查最近十日到目標交易日，取最新兩個有效資料日計算淨未平倉變動。外資台指取「外資及陸資」；小台（MTX）及微台（TMF）的散戶淨口數為三大法人淨口數合計取負號。
- `futDataDown` 以最新部位日期查一般時段的 MTX、TMF 未沖銷契約量。排除價差單與無結算價的契約，將有效到期月份或週別加總後作為散戶多空比的分母。
- `pcRatioDown` 取最近有效的「買賣權未平倉量比率%」。新欄位 `values.putCallOpenInterest` 與舊的成交量比欄位獨立，兩站只以新欄位顯示 Put/Call Ratio。

匯出分別附上 `futuresTradeDate` 與 `putCallTradeDate`。前期或分母缺報時，單日變動或多空比保持空白。原 17:30 排程會隨下一次匯出交接新版資料。

### 櫃買指數歷史

`export` 將 FinMind 的 `TaiwanStockPrice`（`data_id=TPEx`，往前 18 個月）寫入 `market_chips_latest.json` 的 `indexDaily.TPEx` 與 `indices.TPEx`。同日期以櫃買中心 `tpex_index` 的開高低收為準，並保留 FinMind 公布的成交股數與金額。TWSE MIS 的 `otc_o00.tw` 補最新交易日與昨收。若來源暫時失敗，匯出使用本地已保存的有效日線，保留各筆實際交易日。沿用既有安裝器與同步路徑。

網站可即時讀取同三個來源，並用 R2 的日線備援。日 K 合成週 K 和月 K。漲跌與漲跌停家數由 R2 同日上櫃普通股行情計算；同日快照尚未到齊時，顯示最近可用的上櫃家數與其交易日。

### 加權與櫃買當日分時

`market_chips_latest.json` 的 `indexTape` 依各市場最新交易日匯出，走勢使用 09:00 至 13:30 的官方指數，取每分鐘最後一筆。上市使用 `MI_5MINS_INDEX` 和 `MI_5MINS`，成交金額以分鐘末累積金額相減，百萬元除以 100 轉為億元。上櫃使用 `indexInfo/miIndex` 的表單 POST。取每分鐘最後一筆累積成交金額，使用 `99:99:99` 的官定收盤指數和累積金額更新 `13:30`，再將分鐘差額除以 10,000 換算為億元。每次匯出都會重新查詢官方報表；SQLite 只留存最新有效的櫃買分時快取，舊版、成交金額加總低於 10 億元或收盤價不符的快取不作備援。

上櫃官方分時報表沒有可用成交金額時，使用 SQLite 同日的既有分鐘 K 按原時間桶估算成交金額，以官方日總成交額校準。網站標明估算與時間桶長度，例如 15 分鐘，並在估算資料不足時只畫官方指數走勢。更新兩支 Python 檔後，依既有安裝與建置流程套用，下一次匯出沿用既有 R2 路徑同步。

### 指數詳情的法人與資券歷史

更新 `minute_batch.py` 與 `install-minute-batch.py` 後，在既有收集器目錄執行 `python3 install-minute-batch.py .`、`docker compose build collector`。下一次 `sh run.sh export` 會依各市場交易日曆回補最近 30 個交易日，沿用 SQLite 的 `market_chip_sessions`。完整的日期直接續用；暫時缺報的資料來源於下次匯出續抓。

上市沿用 BFI82U 和 MI_MARGN。上櫃使用櫃買中心的 `/www/zh-tw/insti/summary` 與 `/www/zh-tw/margin/balance`，以表單 POST 查指定日期，請求起始間隔至少 0.45 秒。法人優先採官方外資及陸資合計，若該列缺漏才加總兩筆外資分項。資券採報表摘要或合計列。融資金額換算為元，融券餘額維持張數，單日變動依當日餘額減前日餘額。

融資維持率以同日市場融資餘額為分母，分子為有收盤價的各證券融資張數乘 1,000 股及收盤價後加總，涵蓋 ETF。上市使用 MI_INDEX 全市場行情與 MI_MARGN `selectType=ALL`，上櫃以 POST 讀取 `/www/zh-tw/afterTrading/dailyQuotes` 及 `/www/zh-tw/margin/balance`。百分比四捨五入至小數兩位，以 `maintenance` 保存並匯出。只有缺值的日期會補抓行情，分母或行情暫缺時保留空白並於下次續抓。

`market_chips_latest.json` 分別輸出 `historyByMarket.TWSE` 與 `historyByMarket.TPEx`。兩站共用同一份資料欄位，圖表可拖曳檢視 30 日並連動查價，表格列出近十日。未取得的欄位留空，沿用既有 R2 同步目錄與排程。

### 個股融資成本與維持率推估

更新 `minute_batch.py` 與 `install-minute-batch.py`，沿用既有安裝與建置流程。下一次 `sh run.sh export` 會按市場各自檢查最近 60 個交易日，使用 TWSE `MI_MARGN` 與 TPEx `margin/balance` 優先回補缺漏明細，再處理市場維持率。已保存的日期可續用；若當次匯出仍缺資料，`data/collector.log` 中的 `Stock margin TWSE`／`Stock margin TPEx` 會列出日期，後續匯出續抓。

推估依同日個股日 K 及近 60 個交易日融資進出計算，融資成數為上市 60%、上櫃 50%。融資餘額歸零時重置成本。缺少可用資料的日期留空。最新數值與近 30 個交易日序列存於同一世代的 `institutional/{market}/{prefix}.json`，沿用既有分片雜湊與同步流程。

### 法人全市場核對與 Cloud Sync 同世代交接

更新 `minute_batch.py`、`install-minute-batch.py` 後重跑安裝器並重建既有 collector 映像。正常的 `sh run.sh export`／`run` 先從 SQLite 核對所有個股的逐日原始股數與 1、3、5、10、20、30、60 日區間；遇到代號、日期、股數或區間不符時以非零碼結束，錯誤包含市場、代號及比對值，詳情見 `data/collector.log`。

通過後，既有 `r2-sync/` 同步目錄接收該世代的核心檔與完整分片。有可用基本面快照時也納入同一世代，並保留基本面原發布識別與資料時間。交接驗證每個檔案的雜湊，最後更新 `r2-sync/latest.json`。使用 `--local-only-export` 時，仍只在 `data/` 產出，供原本的品質驗證排程使用。交接成功只代表本機同步目錄已就緒，R2 收到檔案的順序由既有 Cloud Sync 決定，網站依發布清單與雜湊驗證。

#### 官方更正重發世代

T86 官方更正（例如 2330／2026-11-25 投信 4,724,962 → 4,791,400 股）以新世代重發，不得改寫舊世代檔案。每次匯出前，`detect_twse_t86_corrections` 僅比對最新交易日全市場 T86（先正規化為 NAS 外資含自營商口徑、驗算總計後再比對）；已驗證的更正以獨立 origin（`TWSE-T86-correction`）寫入 `institutional_corrections`，含來源 URL、抓取時間與原始雜湊，`institutions` 原始列不動。官方讀取失敗（401／403／429／逾時）時匯出停止並標示「未完成更正比對」。

更正世代與原世代的 `targetTradeDate` 相同，`generationId` 時間戳更新；受影響分片（如 `institutional/TWSE/23.json`）與 `institutional_latest.json`（`reportProofs` 該日 `rawHash` 更新為更正後官方報表雜湊）以新 `generationId` 寫入 `r2-sync/nas-v036/generations/{新generationId}/`，其他分片內容不變但仍隨新世代完整交接。`audit_institutional_export` 以台帳含更正 origin 為基準，1／3／5／10／20／30／60 日區間合計以更正後數值重算（2330 含 2026-11-25 的窗口投信與總計各 +66,438 股）。`handoff_export` 的不可變檢查與單調性檢查即為安全網：舊世代檔案保留、不刪除、不改寫，指標切換後新世代生效。

NAS 資料驗收以新世代實際出現在 R2 為準，與一般世代相同；上線後再於 Source 與 Locked 雙站以當前世代讀取驗證更正值（2330／2026-11-25 投信 4,791,400 股；TPEx 對照 6488 數值不變）。60 日窗口內所有已確認的更正一併納入同一次重發世代。

### 官方歷史日 K 回補

從 `deploy/pages` 更新 `minute_batch.py` 與 `install-minute-batch.py`，執行 `python3 install-minute-batch.py .`、`docker compose build collector`。例如執行 `sh run.sh backfill --max-days 8`，會按各市場最近 8 個交易日檢查官方報價報表與實際列數，並沿用原法人回補。也可指定單日，例如 `sh run.sh quotes --date 2026-11-19`。

上市用帶日期的 TWSE `MI_INDEX`；上櫃的歷史日期用 TPEx `afterTrading/dailyQuotes`，最新日 OpenAPI 回傳錯日或讀取失敗時也可走同一備援。既有官方歷史遇到內容衝突會保留並記錄原因。查看 `data/backfill_status.json` 的 `quotes.remaining` 確認尚缺日期，補齊後執行 `sh run.sh export`。

## 消息查證與每日簡報

按上方一鍵更新流程下載並安裝 `news_briefing.py`、重建收集器映像。安裝器會在既有 Compose 的 collector 環境加入 `GEMINI_API_KEY: ${GEMINI_API_KEY:-}`，並保留 512 MB 的 /tmp、1,024 MB 記憶體上限及 SQLite 暫存位置。要啟用 Gemini，將自有金鑰設定於 NAS 安裝目錄的 `.env`，並限制該檔權限為 `600`。金鑰缺少、模型未提供或呼叫失敗時，簡報自動使用規則摘要。

在既有 NAS 目錄執行 `sh run.sh news-briefing`。可用 DSM 任務排程器每日執行，例如台北時間 19:00。這個任務不開啟或鎖定行情 SQLite，也不加入原行情、分 K 或盤後任務。來源保留最近七日；Gemini 先列出金鑰可用的 Flash／Lite／Hydrogen 模型，按 `gemini-3.5-flash-lite`、`gemini-3.8-flash`、`gemini-4-hydrogen` 的順序優先選用，再分批處理最多 96 件新事件並整理當日簡報。每次生成逾時為 45 秒，遇到 HTTP 503 或 429 會等 2.5 秒重試一次。仍失敗就換下一個候選，候選用盡時以規則摘要補齊。模型及各次錯誤可在 `data/collector.log` 查到。新聞入口含鉅亨台股、頭條與美股／國際，同篇跨分類只算一次。查證區分官方引述、不同原始媒體或權威財經來源、一般單一報導，以及含臆測字眼的待查證消息。當日資料不足時會補入近期有來源的同類新聞並保留各則日期。

輸出 `data/news_latest.json` 及 `data/briefing_latest.json`，獨立任務執行完畢會原子複製各檔至既有 `r2-sync/`。之後的 `sh run.sh export` 也會補交接已完成的檔案，不會重新抓取新聞。確認既有 Cloud Sync 工作已將兩份檔案同步至 R2 根目錄後，兩站即可讀取。無需調整行情 manifest 或原始歷史資料。


## 個股法說會重點摘要

依上方更新流程套用安裝器並重建收集器映像。執行 `sh run.sh earnings-calls`，也可設定為台北時間每日盤後獨立排程。任務重用 `.env` 的 `GEMINI_API_KEY` 與新聞簡報的模型探索、503／429 重試設定。它不需要行情 SQLite，也不會從行情或分鐘 K 任務觸發外部資料請求。

任務讀取證交所／櫃買中心官方重訊與鉅亨台股、頭條和國際新聞。可取得內文時依報導內容分組整理並列出引用來源。若 Gemini 暫不可用，顯示有來源的報導摘錄。未取得公開內容時保留官方公告和可確認的召開日期。較新的公告可獨立顯示，前一場有內容的摘要仍保留。僅有報導日期的場次會標為報導日。

輸出 `data/earnings_calls_latest.json`，任務完成後原子交接至 `r2-sync/earnings_calls_latest.json`。確認現行 Cloud Sync 涵蓋該檔即可供兩站讀取。請保留 `data/` 中的累計摘要與來源快取，以便排程續用。

離線驗證：在儲存庫根目錄執行 `python3 -m unittest discover -s nas-collector -p test_earnings_calls.py`。


## YouTube 影音分析

沿用本文件的一鍵更新流程安裝並重建 collector。此儲存庫保存的是既有 v0.3.6 NAS 安裝器，`main.py`、`run.sh`、`Dockerfile` 與 Compose 在 NAS 上由安裝器改寫並備份。映像使用 Python 3.11 以上、固定版 yt-dlp／EJS，glibc NAS 映像另安裝 Deno。公眾字幕受 YouTube 上架、字幕授權與可用性限制，未能取得的影片會列入缺漏。

在原 NAS 工作目錄的 `.env` 新增以下欄位，機密使用檔案權限 600。

```dotenv
YOUTUBE_DATA_API_KEY=
OPENAI_API_KEY=
GEMINI_API_KEY=
# 選用，留空沿用預設
YOUTUBE_OPENAI_EXTRACT_MODEL=gpt-4.1-mini
YOUTUBE_OPENAI_SUMMARY_MODEL=gpt-4.1
```

`YOUTUBE_DATA_API_KEY` 啟用 YouTube Data API v3。OpenAI 用於逐片抽取與晚間整合，失敗時使用既有 Gemini 模型探索與 503／429 重試。無可用模型時，可閱讀已取得的字幕節錄，但缺少經抽取的推薦與整合結果。任務不傳送 Email。

### 指定頻道歸屬

預設 `youtube_channels.json` 提供浦惠／老王、非凡、錢線百分百、摩爾、運達、理周、理財達人秀及鉅亨的查詢名稱。登入 YouTube 不是任務依賴。每組先查有官方網站連結佐證的頻道或已核對的固定頻道 ID。只靠搜尋名稱無法核對歸屬時，報告會標為待核實。缺少可機器查核的官方連結或須加入旗下分析師時，在 NAS 建立 `data/youtube_channels.override.json`，使用預設 JSON 中的 `key`，例如下面的結構。

```json
{"channels":{"puhui":{"channelIds":[],"verificationUrl":"","officialPages":[],"analysts":{}}}}
```

`officialPages` 填投顧／電視台官方網站上列有相應 YouTube 連結的頁面。`channelIds` 填已人工在官方網站或節目頁核對的 `UC...`，`verificationUrl` 填查核依據的 HTTPS 頁。也可以用 `analysts` 將逐字稿中能核對的稱呼對應至本名。尚未查證的頻道 ID、姓名、口頭稱呼請留空。代號與名稱取自 NAS 股池名冊。

### DSM 任務排程

在 DSM「工作排程器」建立三個使用者定義的指令碼，依 NAS 時區 Asia/Taipei 選擇 17:00、19:00、23:00 每日執行。工作目錄請換成既有 NAS 安裝路徑。17:00 版只取盤後至 17:00，19:00 版僅補 17:00 後至 19:00，23:00 版以 23:00 為上限。重跑指定日期使用 `--date YYYY-MM-DD`，23:00 於次日凌晨 05:00 前延遲啟動時預設沿用前一日。補跑跨日或其他時段時請明確指定交易日。

```sh
cd /volume1/docker/nas-collector && sh run.sh youtube-analysis --slot 1700
cd /volume1/docker/nas-collector && sh run.sh youtube-analysis --slot 1900
cd /volume1/docker/nas-collector && sh run.sh youtube-analysis --slot 2300
```

任務先核實既有官方開休市日曆，並要求兩市同日收盤證據。若 17:00 官方證據尚未備妥，當次略過，可重跑同日期同時段。缺 17:00 或 19:00 暫存時，晚間工作依各時段截止重建並明示。獨立工作重用 `data/.youtube-analysis/` 內的單日影片與時段進度。`r2-sync/youtube_analysis_latest.json` 由主機原子交接至原 Cloud Sync 範圍。舊日補跑不覆蓋較新的正式報告。

### 23:00 行情證據

OHLCV 與三大法人讀取 NAS 正式世代並核對日期及 SHA-256。均線與條件推估使用現有 Source Reader 已驗證的還原歷史。每次最多查 18 檔有明確推薦的個股，其餘照常顯示當日官方報價和法人，沒有已驗證還原窗的欄位顯示缺值。公司資料出表日不是股本生效日。若經 MOPS 或交易所公告核對股本生效日，可在 `data/youtube_share_capital.json` 提供如下結構（下方為欄位格式，未包含真實資料）。

```json
{"bySymbol":{"<代號>":[{"market":"TWSE","shares":0,"effectiveDate":"YYYY-MM-DD","source":"<官方公告 HTTPS 連結>","verified":true}]}}
```

投本比的分子是投信淨買超股數，分母是生效且經核實的股數；分母缺件時不計。投信占成交量以同日官方成交股數為分母。還原窗或風報比不合格時，條件式價位留空。離線回歸指令為 `python3 -m unittest discover -s nas-collector -p test_youtube_analysis.py`。
