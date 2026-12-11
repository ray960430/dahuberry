# 苗栗大湖莓好生活｜採莓行前規劃

以 Flask、Jinja、原生 CSS 與 JavaScript 製作的響應式觀光指南。網站不串接外部 API；天氣由中央氣象署官方頁面提供查詢連結，園區與品種資料放在本機 JSON 檔。

## 專案結構

```text
app.py
requirements.txt
templates/       首頁與四個功能頁
static/css/      RWD 共用樣式
static/js/       導覽、採果試算、園區篩選、交通分頁、莓姐互動
static/images/   9 張品種圖、16 張指南圖與 4 張莓姐圖像
data/farms.json       八座草莓園資料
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

品種與 16 張圖解卡可各自展開，也提供分區全部展開／收合；首頁 FAQ 可逐題查看莓姐的詳細回答。

## GitHub 與 Render

將專案推送到 GitHub 後，在 Render 建立 **Web Service** 並連結該 repository：

| 設定 | 值 |
|---|---|
| Runtime | Python 3 |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app` |
| Environment Variable | Render 自動提供 `PORT`；不需手動設定 |

日後若要提供即時天氣或交通資訊，再新增外部 API 串接與必要的金鑰管理。
