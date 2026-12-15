-- Phase 1: AI Team Builder saved builds, Data Explorer unit stats, and Patch Diff Snapshots

CREATE TABLE IF NOT EXISTS saved_builds (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author_label TEXT NOT NULL DEFAULT 'Tactician',
  tft_set TEXT NOT NULL,
  playstyle TEXT NOT NULL DEFAULT 'Fast 8',
  board_json TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  ai_score INTEGER,
  ai_summary TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS meta_units (
  api_name TEXT PRIMARY KEY,
  name_vi TEXT NOT NULL,
  cost INTEGER NOT NULL,
  traits_json TEXT NOT NULL,
  avg_place REAL NOT NULL,
  top4_rate REAL NOT NULL,
  win_rate REAL NOT NULL,
  pick_rate REAL NOT NULL,
  games_count INTEGER NOT NULL DEFAULT 0,
  top_items_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meta_units_avg ON meta_units(avg_place ASC);

CREATE TABLE IF NOT EXISTS patch_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_date TEXT NOT NULL,
  patch TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  ai_digest_md TEXT,
  created_at INTEGER NOT NULL
);

-- Starter Set 19 Unit Stats (replaced automatically by Riot Official API Cron once RIOT_API_KEY is active)
INSERT OR REPLACE INTO meta_units (
  api_name, name_vi, cost, traits_json, avg_place, top4_rate, win_rate, pick_rate, games_count, top_items_json, updated_at
) VALUES
('DA_Lucian19', 'Lucian', 5, '["Jazz","Xạ Thuật Sư"]', 3.84, 62.8, 21.4, 18.2, 4200, '["Ngọn Giáo Shojin","Vô Cực Kiếm","Cung Xanh"]', 1765780000000),
('DA_Mel19', 'Mel', 5, '["Cổ Điển","Pháp Sư"]', 3.88, 61.9, 20.1, 16.5, 3800, '["Bùa Xanh","Găng Bảo Thạch","Mũ Phù Thủy Rabadon"]', 1765780000000),
('DA_Yorick19', 'Yorick', 5, '["Pentakill","Dũng Sĩ"]', 3.92, 60.5, 18.6, 17.4, 3950, '["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Huyết Kiếm"]', 1765780000000),
('DA_Qiyana19', 'Qiyana', 5, '["True Damage","Đồ Tể"]', 3.96, 59.8, 17.9, 14.1, 3100, '["Huyết Kiếm","Áo Choàng Bóng Tối","Bàn Tay Công Lý"]', 1765780000000),
('DA_Jhin19', 'Jhin', 4, '["Cổ Điển","Encore"]', 4.01, 58.9, 17.6, 26.4, 6400, '["Vô Cực Kiếm","Cung Xanh","Kiếm Tử Thần"]', 1765780000000),
('DA_Thresh19', 'Thresh', 4, '["Cổ Điển","Vệ Sĩ"]', 4.03, 58.5, 16.9, 25.8, 6200, '["Thú Tượng Thạch Giáp","Vương Miện Hoàng Gia","Giáp Tâm Linh"]', 1765780000000),
('DA_Ashe19', 'Ashe', 2, '["Beach Pop","Tốc Kích"]', 4.05, 60.2, 12.2, 22.1, 5500, '["Cuồng Đao Guinsoo","Vô Cực Kiếm","Cung Xanh"]', 1765780000000),
('DA_Annie19', 'Annie', 2, '["Dũng Sĩ","Pháp Sư"]', 4.07, 59.6, 12.4, 21.6, 5300, '["Thú Tượng Thạch Giáp","Vương Miện Hoàng Gia","Giáp Tâm Linh"]', 1765780000000),
('DA_Zac19', 'Zac', 4, '["Beach Pop","Dũng Sĩ"]', 4.09, 58.7, 13.5, 19.8, 4800, '["Giáp Máu Warmog","Áo Choàng Lửa","Thú Tượng Thạch Giáp"]', 1765780000000),
('DA_Mordekaiser19', 'Mordekaiser', 4, '["Pentakill","Dũng Sĩ"]', 4.13, 57.9, 13.1, 23.4, 5700, '["Huyết Kiếm","Quyền Năng Khổng Lồ","Áo Choàng Thủy Ngân"]', 1765780000000),
('DA_Karthus19', 'Karthus', 4, '["Pentakill","Đao Phủ"]', 4.14, 57.5, 13.8, 19.2, 4600, '["Ngọn Giáo Shojin","Găng Bảo Thạch","Mũ Phù Thủy Rabadon"]', 1765780000000),
('DA_19_Ahri', 'Ahri', 4, '["K/DA","Biên Đạo","Pháp Sư"]', 4.17, 56.8, 14.7, 21.9, 5100, '["Bùa Xanh","Nanh Nashor","Găng Bảo Thạch"]', 1765780000000),
('DA_Leona19', 'Leona', 4, '["K/DA","Vệ Sĩ"]', 4.19, 56.4, 13.9, 20.5, 4900, '["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Áo Choàng Lửa"]', 1765780000000),
('DA_Galio19', 'Galio', 4, '["Cổ Điển","Vệ Sĩ"]', 4.18, 56.6, 15.1, 22.8, 5400, '["Thú Tượng Thạch Giáp","Giáp Máu Warmog","Nỏ Sét"]', 1765780000000),
('DA_Viego19', 'Viego', 4, '["Pentakill","Đồ Tể"]', 4.21, 56.1, 12.9, 20.1, 4750, '["Huyết Kiếm","Quyền Năng Khổng Lồ","Móng Vuốt Sterak"]', 1765780000000),
('DA_AkaliKDA19', 'Akali', 4, '["K/DA","True Damage","Đao Phủ"]', 4.23, 55.6, 13.4, 18.7, 4400, '["Bàn Tay Công Lý","Huyết Kiếm","Áo Choàng Bóng Tối"]', 1765780000000),
('DA_Garen19', 'Garen', 4, '["Biên Đạo","Vệ Sĩ"]', 4.24, 55.4, 12.8, 17.9, 4100, '["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Giáp Tâm Linh"]', 1765780000000),
('DA_Kayn19', 'Kayn', 4, '["Heartsteel","Đồ Tể"]', 4.25, 55.1, 13.2, 16.4, 3850, '["Áo Choàng Bóng Tối","Bàn Tay Công Lý","Vô Cực Kiếm"]', 1765780000000),
('DA_Kayle19', 'Kayle', 3, '["Pentakill","Tốc Kích"]', 4.22, 55.9, 11.8, 19.5, 4500, '["Cuồng Đao Guinsoo","Nanh Nashor","Găng Bảo Thạch"]', 1765780000000),
('DA_Yone19', 'Yone', 3, '["Heartsteel","Đồ Tể"]', 4.26, 55.2, 12.3, 17.8, 4200, '["Bàn Tay Công Lý","Quyền Năng Khổng Lồ","Áo Choàng Bóng Tối"]', 1765780000000),
('DA_Nasus19', 'Nasus', 3, '["Cổ Điển","Dũng Sĩ"]', 4.27, 54.8, 13.5, 21.1, 4950, '["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Áo Choàng Lửa"]', 1765780000000),
('DA_Vladimir19', 'Vladimir', 3, '["Cổ Điển","Pháp Sư"]', 4.28, 54.6, 13.9, 20.4, 4700, '["Quỷ Thư Morello","Nỏ Sét","Giáp Máu Warmog"]', 1765780000000),
('DA_Neeko19', 'Neeko', 3, '["K/DA","Vệ Sĩ"]', 4.29, 54.5, 12.1, 19.3, 4450, '["Thú Tượng Thạch Giáp","Giáp Máu Warmog","Vương Miện Hoàng Gia"]', 1765780000000),
('DA_Ekko19', 'Ekko', 3, '["True Damage","Vệ Sĩ"]', 4.31, 54.1, 11.4, 18.6, 4300, '["Thú Tượng Thạch Giáp","Giáp Máu Warmog","Nỏ Sét"]', 1765780000000),
('DA_Syndra19', 'Syndra', 3, '["Beach Pop","Pháp Sư"]', 4.32, 54.3, 11.1, 16.9, 3900, '["Ngọn Giáo Shojin","Găng Bảo Thạch","Mũ Phù Thủy Rabadon"]', 1765780000000),
('DA_Senna19', 'Senna', 2, '["True Damage","Xạ Thuật Sư"]', 4.34, 53.7, 10.9, 17.2, 4050, '["Ngọn Giáo Shojin","Vô Cực Kiếm","Cung Xanh"]', 1765780000000),
('DA_Lulu19', 'Lulu', 2, '["Hyperpop","Pháp Sư"]', 4.33, 54.0, 11.2, 16.5, 3750, '["Ngọn Giáo Shojin","Mũ Phù Thủy Rabadon","Nanh Nashor"]', 1765780000000),
('DA_KSante19', 'K''Sante', 2, '["Heartsteel","Vệ Sĩ"]', 4.35, 53.4, 11.6, 22.0, 5150, '["Thú Tượng Thạch Giáp","Giáp Máu Warmog","Giáp Tâm Linh"]', 1765780000000);

INSERT OR REPLACE INTO patch_snapshots (
  id, snapshot_date, patch, summary_json, ai_digest_md, created_at
) VALUES (
  'snap-19-1c-starter',
  '2026-12-15',
  '19.1c',
  '{"risers":[{"name":"Cổ Điển Jhin & Thresh","delta":-0.18,"tier":"S","note":"Chốt cấp 8–9 mạnh nhất bản vá nhờ Jhin & Lucian"},{"name":"Dũng Sĩ Ashe Reroll","delta":-0.14,"tier":"S","note":"Tỉ lệ Top 4 dẫn đầu (60.4%) khi roll Lv6"},{"name":"Pentakill Mordekaiser & Kayle","delta":-0.09,"tier":"S","note":"Ổn định giữa trận khi có Huyết Kiếm sớm"}],"fallers":[{"name":"True Damage Senna & Ekko","delta":0.16,"tier":"B","note":"Cần lên 3★ sớm nếu không sẽ đuối sát thương Stage 5"}],"topItems":["Vô Cực Kiếm","Cuồng Đao Guinsoo","Cung Xanh","Thú Tượng Thạch Giáp"]}',
  '### Bản tin Bản Vá 60 Giây — Patch 19.1c (Set 19)\n- **Nhóm bài leo mạnh nhất:** **Cổ Điển Jhin & Thresh** (Avg `4.04`, Win `17.4%`) thống trị lối đánh **Fast 8/9**, trong khi **Dũng Sĩ Ashe Reroll** dẫn đầu độ ổn định Top 4 (`60.4%`) khi slow-roll ở cấp 6.\n- **Trang bị đáng Slam sớm nhất:** **Vô Cực Kiếm**, **Cuồng Đao Guinsoo** và **Thú Tượng Thạch Giáp** giữ tỉ lệ Top 4 trên `55.6%` và xoay được sang nhiều bài chủ lực.\n- **Lưu ý leo Top Rank bản này:** Tránh tham giữ 50 vàng ở Stage 4 khi máu dưới 35 HP; bài Fast 8 cần xả tiền ở **4-2** để ổn định tối thiểu Tank 4 tiền 2★ + Carry 2★.',
  1765780000000
);
