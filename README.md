# 苗栗大湖莓好生活｜採莓行前規劃

以 Flask、Jinja、原生 CSS 與 JavaScript 製作的響應式觀光指南提案。園區資料、天氣與價格均為展示用途，並非即時或官方資料。

## 專案結構

```text
app.py
requirements.txt
templates/       首頁與四個功能頁
static/css/      RWD 共用樣式
static/js/       導覽、天氣看板、試算、篩選與狀態模擬
data/farms.json  八筆園區示範資料
```

## 本機啟動

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

開啟 <http://127.0.0.1:5000>。健康檢查：`/health`；示範天氣 API：`/api/weather`；園區 JSON：`/api/farms`。

## GitHub 與 Render

將專案推送到 GitHub 後，在 Render 建立 **Web Service** 並連結該 repository：

| 設定 | 值 |
|---|---|
| Runtime | Python 3 |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app` |
| Environment Variable | Render 自動提供 `PORT`；不需手動設定 |

目前沒有串接中央氣象署或其他第三方 API，也不需要 API 金鑰。天氣看板使用本機模擬資料，園區資料讀取 `data/farms.json`。日後要提供即時服務時，再新增 API 串接與金鑰設定。

## 資訊核實提醒

八筆草莓園的名稱、標籤、狀態、參考價格及位置均屬示範提案；電話與官方粉專欄位留白，地圖按鈕只會以名稱搜尋。交通路線、站點、停車與景點資訊也需以營運單位／主管機關的最新公告核實。管理員狀態切換只改變目前瀏覽器頁面，重新載入即還原，沒有登入、資料庫或伺服器寫入功能。
