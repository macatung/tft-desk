# Tactician Desk — In-Game Realtime TFT Coach & AI Analytics (Cloudflare Workers + D1)

Ứng dụng Web Đấu Trường Chân Lý (TFT — Set 19) xây dựng trên **Cloudflare Workers + Hono + D1 + React/Vite**, thiết kế theo kiến trúc **Hybrid 2 chế độ** tuân thủ nghiêm ngặt chính sách **Riot Games Developer Policy** (sẵn sàng đăng ký **Riot Production API Key**, gắn quảng cáo Web cho gói Miễn phí và thu phí gói Pro).

- **Bản Live Production:** https://tactician-desk.trungnhqse.workers.dev

## Tính năng nổi bật
1. **Live Coach (Tab mặc định số 1 — Hỗ trợ thực chiến 30 giây/round):**
   - **Ranked Safe HUD (100% chuẩn Riot Policy):** Thanh nhịp Stage & Econ (`2-1` → `6-1`), bộ **Chốt & Xoay bài 0ms** theo mảnh đồ + tướng, **Lobby Scout 1-click** chống tranh bài (Same-Item Pivot), **6 Thế xếp Counter 4×7** (`Chuẩn / Lật gương / Né AoE / Chống Sát thủ / Dồn Trái / Dồn Phải`), **Máy tính Xác suất Roll bể tướng**, **Cửa sổ nổi Always-on-Top PiP đồng bộ 2 chiều (0 Ads)** và hỏi sổ tay giọng nói rảnh tay (Push-to-Talk).
   - **Practice AI Live (Đấu Thường / VOD):** Tách riêng sau hộp thoại xác nhận tuân thủ; hỗ trợ chia sẻ màn hình web, chụp/gom 1–3 ảnh Snapshot gửi **DeepSeek Vision (`deepseek-flash`)** (hoặc Gemini Vision / Gemini 4 Live) để soi bàn mình, soi bài địch xoay bài và gợi ý thế xếp Counter 4×7 áp dụng 1-click.
2. **Leo Rank AI (Riot Games Official API):** Tra cứu Riot ID thật (`Tên#Tag`) cho 7 máy chủ (`VN2, SG2, TW2, KR, JP1, NA1, EUW1`), chấm **Radar 6 Trụ Cột** so với chuẩn Bạch Kim → Thách Đấu, **Tilt Guard** bảo vệ LP, lưu **Giáo án Leo Rank 10 trận** vào Cloudflare D1 và **Mổ xẻ từng trận đấu**.
3. **Bảng Meta D1 & Bản tin Bản Vá 60 Giây:** Bảng đội hình tự tổng hợp bằng Cron 6 giờ/lần từ Riot API + ảnh mặt tướng/trang bị chính thức từ **Riot Data Dragon**, có nút **Đưa vào Live Coach** và **Mở trong Team Builder**.
4. **AI Team Builder 4×7:** Bàn cờ tương tác đầy đủ 94 mặt tướng Set 19, thanh Tộc/Hệ cập nhật theo thời gian thực, **AI Hoàn thiện khung bài Lv8/Lv9 & Xếp 4×7**, và **Lưu link chia sẻ D1 (`/?build=<slug>`)**.
5. **AI Data Explorer & Bách khoa Set 19:** Hỏi số liệu Meta D1 bằng tiếng Việt tự nhiên, bảng 28 tướng Meta, Xưởng ghép đồ và **Bách khoa 341 Lõi Công Nghệ Set 19** (chỉ mô tả Riot Data Dragon, tuyệt đối không hiển thị tỉ lệ thắng Lõi).

## Định tuyến AI thông minh (Smart Model Routing)
- **Mặc định (DeepSeek API):** `deepseek-flash` (V4.1-Flash) cho mọi lệnh nhanh trong trận & Vision Snapshot + `deepseek-v4-pro` cho Giáo án Leo Rank / Tổng kết sâu gói Pro.
- **Dự phòng đa nhà cung cấp:** Tự động hỗ trợ `GEMINI_API_KEY`, `OPENAI_API_KEY`, hoặc `OPENROUTER_API_KEY`.

## Chạy cục bộ (Local Development)
```powershell
npm.cmd install
npm.cmd run db:migrate:local
npm.cmd run dev
```
Tạo file `.dev.vars` (sao chép từ `.dev.vars.example`, đã có trong `.gitignore`) để chạy với khóa API thật ở local:
```env
RIOT_API_KEY=RGAPI-your-riot-key
DEEPSEEK_API_KEY=sk-your-deepseek-key
GEMINI_API_KEY=
ADMIN_SYNC_SECRET=change-me
```

## Deploy lên Cloudflare Production
```powershell
npx.cmd wrangler d1 create tactician-desk-db --location apac
npm.cmd run db:migrate:remote
npx.cmd wrangler secret put RIOT_API_KEY
npx.cmd wrangler secret put DEEPSEEK_API_KEY
npm.cmd run deploy
```

## Tuyên bố pháp lý (Riot Games Legal Jibber Jabber)
Tactician Desk isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
