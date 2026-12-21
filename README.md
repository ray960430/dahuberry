# 苗栗大湖莓好生活｜採莓行前規劃

以 Flask、Jinja、原生 CSS 與 JavaScript 製作的響應式觀光指南。天氣頁透過伺服器讀取中央氣象署大湖鄉預報；園區與品種資料放在本機 JSON 檔。

## 專案結構

```text
app.py
requirements.txt
templates/       首頁與四個功能頁
static/css/      RWD 共用樣式
static/js/       導覽、採果試算、園區篩選、交通分頁、莓姐互動
static/images/   9 張品種圖、16 張指南圖與 4 張莓姐圖像
data/farms.json       20 家草莓園資料
data/varieties.json   九種草莓圖鑑
data/guide_cards.json 16 張單格指南的文案與排序
```

## 本機啟動

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

開啟 <http://127.0.0.1:5000>。健康檢查：`/health`；園區 JSON：`/api/farms`。

天氣資料 API：`/api/weather`。請將中央氣象署會員授權碼設為環境變數 `CWA_API_KEY`（不要放入程式碼或提交到 Git）：PowerShell 可執行 `$env:CWA_API_KEY="你的授權碼"`。未設定金鑰或氣象署暫時無法連線時，頁面會顯示備援情境與提示。成功回應會在伺服器記憶體快取 30 分鐘。

交通即時動態 API：`/api/transport/routes`。請將 TDX 應用程式憑證設為 `TDX_CLIENT_ID` 與 `TDX_CLIENT_SECRET` 環境變數；PowerShell 可分別執行 `$env:TDX_CLIENT_ID="你的 Client ID"`、`$env:TDX_CLIENT_SECRET="你的 Client Secret"`。Token 會依 TDX 回傳的 `expires_in` 快取，路線資料快取 60 秒；重新整理按鈕可強制更新。

品種與 16 張圖解卡可各自展開，也提供分區全部展開／收合；首頁 FAQ 可逐題查看莓姐的詳細回答。

## GitHub 與 Render

將專案推送到 GitHub 後，在 Render 建立 **Web Service** 並連結該 repository：

| 設定 | 值 |
|---|---|
| Runtime | Python 3 |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app` |
| Environment Variable | `CWA_API_KEY`、`TDX_CLIENT_ID`、`TDX_CLIENT_SECRET`；Render 自動提供 `PORT` |

天氣預報使用中央氣象署 F-D0047-013 鄉鎮預報資料集。畫面會顯示預報更新時間，資料為近期預報而非即時觀測。
