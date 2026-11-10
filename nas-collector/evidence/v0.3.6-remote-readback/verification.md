# v0.3.6 同腳本遠端讀回驗證

比較基準1bb8933f5a33e8a90b2155301bc9c1afeee7306c。NAS安裝／預覽成功是Owner回報，見platform-evidence.json；本輪未連NAS／私人R2，尚無真實remoteVerified收據。

|驗收|命令／結果|
|---|---|
|Python|`/workspace/scratch/nas-v035-venv/bin/python -m unittest discover -s nas-collector/tests`：214/214 PASS|
|Container|`docker run --rm --network none --read-only --memory 384m --cpus 1 --tmpfs /tmp:rw,exec,size=32m,mode=1777 --mount type=bind,source=/workspace/scratch/nas-v036-offline-tests,target=/app/tests,readonly --entrypoint python stock-lens-nas-collector:0.3.6 -m unittest discover -s /app/tests -v`：214/214 PASS，USER1026:100|
|Build|`docker build --secret id=proxy_ca,src=/etc/ssl/certs/ca-certificates.crt -f /workspace/scratch/nas036-ca.Dockerfile -t stock-lens-nas-collector:0.3.6 nas-collector`：PASS|
|Shell／Python syntax|`sh -n nas-collector/daily-publisher/daily_publish_v036.sh`；`python -m py_compile nas-collector/main.py`：PASS|
|Compose／diff|`docker compose -f nas-collector/docker-compose.yml config --quiet`；`git diff --check`：PASS|
|NAS／R2真實發布|NOT_VERIFIED；Owner確認未具唯讀憑證，沒有私有Bucket讀回|
|TPEx10/23公告|PRIMARY_EVIDENCE_NOT_RETAINED；官方頁403，日曆／59日狀態不強改|

Image sha256:e54e0c78897c966590c3e5a36b4af98b12532aba5e8b208311abecc157cb84cb。
main.py SHA256 e14bc959194bd76875b5ebb785dbe2298dcf47f506232fe6ee0dc82a939b7982。

Build沿用受管環境既有CA secret，交付Dockerfile沒有環境CA，沒有停用TLS。tmpfs exec只供既有合成主機腳本fixture；交付Compose未改。

新增GET-only測試涵蓋：全部generation及manifest之bytes/hash、亂序／404有限等待、舊指標延遲到達、已驗證物件不重複下載、403及Hash錯誤不升指標、較新遠端版本防倒退、指標SHA不符不能誤報回退／成功、缺讀取設定不交付、同批續驗不重收集及不重計配額、真實boto3 Stubber只有GET請求（非實際R2），所有fixtures明確合成。

沒有新腳本版本、沒有SDK上傳／刪除、沒有R2或Cloud Sync設定修改、沒有NAS資料庫重建／刪資料，沒有Source／Locked異動或排程啟用。

正式驗收入口與唯一日常指令、唯讀設定均見daily-publisher/ACCEPTANCE.md。讀回收據只證明核對當下的整批一致性；不可將離線Mock、雲端同步圖示或LOCAL_PREVIEW_PASS當作真實遠端發布完成。
