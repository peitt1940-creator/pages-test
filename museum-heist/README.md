# 博物館大盜（v1）

2～6 人的非對稱即時連線遊戲：大盜要把文物運出博物館，守衛要守住文物、把大盜關進警衛室。學生用 iPad 玩，老師開房並投影觀戰。

線上網址：https://museum-heist-ru7p.onrender.com （Render 免費方案，新加坡主機；閒置 15 分鐘會休眠，打開後約 1 分鐘醒來）

改版流程：推到 main 分支的 museum-heist 資料夾，Render 會自動重新部署。

## 架構（積木）

| 積木 | 內容 |
|---|---|
| 入口・展示 | `public/`：學生遊戲畫面（three.js 俯視 3D）、老師開房與觀戰畫面 |
| 守門・邏輯 | `src/game.js`：所有判定都在伺服器算（移動、抓人、偷竊、感應器、監視器） |
| 守門・身份 | 學生只填暱稱和房號；開房要老師密碼，密碼只放在 Render 的環境變數 `TEACHER_PASSWORD` |
| 地基・部署 | Render 免費網頁服務，設定在 repo 根目錄的 `render.yaml` |
| 工具箱・連線 | Node.js + Socket.IO（WebSocket），伺服器每秒算 20 次、送 10 次畫面 |
| 工具箱・記憶 | 房間資料只放在伺服器記憶體，房間結束就消失，不存任何學生資料 |
| 測試 | `npm test`（機器人打完一整場）、`test/mapgen-test.js`（300 張地圖連通檢查） |
| 錯誤記錄 | 伺服器錯誤印在 Render 的 Logs 頁面 |

## 本機執行

```
npm install
TEACHER_PASSWORD=自己設 node server.js
```

打開 http://localhost:10000

## 調整

角色數值、展品介紹、一局時間都在 `public/shared/data.js`。

## 裝置（v1.4）
- 手機、平板直拿橫拿都能玩，電腦用鍵盤：WASD／方向鍵移動（Shift 慢走）、E 或空白鍵互動（按住）、Q 技能、1／2 道具、M 地圖。
- 版面縮放規則在 `public/style.css` 最後的「v1.4 響應式」段落（`--k` 是按鈕縮放比例、`--mm` 是小地圖大小）。

## 單人挑戰（v1.3）
- 首頁按「單人挑戰」，不用老師密碼。選 1對1 或 2對2、大盜或守衛、角色，空位由電腦補上，打 1 局。
- 電腦難度每場隨機（簡單／普通／困難），結束畫面才公布。電腦只看得到真人在同位置看得到的東西。
- 免費主機運算力有限，同時最多 8 間單人房（`server.js` 的 `MAX_SOLO`）。
- 測試：`node test/bot-sim.js` 看各難度勝率，`node test/solo-load.js 8` 量伺服器負載。
