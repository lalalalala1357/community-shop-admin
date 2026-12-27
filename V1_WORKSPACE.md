# v1.0 管理後台隔離開發

2026-10-13 rc.2：正式採線上預訂、到店付現。取貨管理新增現金/找零/實收確認與原子完成取貨；訂單詳細有全額現金退款確認。獨立收款/取貨保留，已收款紀錄不可覆寫；Dashboard 分開呈現新增訂單、實收、未付、待退、已退。沿用 adminUpdateOrder 與 orders.version，新增唯讀 adminCashReport；Rules/集合不變。

本輪72項自動測試與Browser/28組尺寸通過，只用隔離Emulator，沒有push/部署/正式資料存取。最新檔案與欄位、Staging影響和未决政策見客人工作目錄 `docs/V1_RC2_CASH_PAYMENT.md`、`docs/V1_RC2_TEST_PLAN.md`、`docs/V1_GO_NO_GO.md`。正式營業仍NO-GO，待雲端/真機/營運資料及明確發布授權。

本工作目錄從管理後台 `origin/main` 的 `f20265b` 建立。
與客人網站共用安全 Callable API，尚未部署、推送或修改正式資料。

管理授權改用 `adminAuthorize`；訂單數量、取消、取貨與逾期更新改用 `adminUpdateOrder`，不再直接修改 Firestore 訂單。許願採納／取消採納、`sourceWishId` 草稿、商品關聯及通知文案功能保留。

新增人工付款狀態／方式／時間、版本衝突提示、客人查詢碼發放及摘要修復。Dashboard 分開呈現訂單金額與已收款訂單的收款紀錄。店名依使用者確認為「社區團購站」。

Functions 與測試集中在客人工作目錄 `/Users/chenlilun/Documents/buy` 的 `functions/`、`tests/`。完整影響與切換說明見該目錄 `docs/V1_IMPLEMENTATION.md` 及 `docs/V1_ROLLOUT.md`。

此工作目錄尚未提交，不能直接推到正式管理後台。兩個 repo 的 `firestore.rules`、`js/firebase.js`、`commerce-config.js` 與 `js/services/` 必須同步，正式啟用前需完成管理員名單、App Check 與 Functions 設定。
