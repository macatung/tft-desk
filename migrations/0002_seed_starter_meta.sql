-- Starter Set 19 Vietnamese dataset so local dev & initial preview work out of the box.
-- Running the scheduled Riot API Cron (or POST /api/admin/sync with RIOT_API_KEY) replaces these with live Riot Match aggregates.

INSERT OR REPLACE INTO meta_comps (
  id, tft_set, patch, name_vi, tier, playstyle, avg_place, top4_rate, win_rate, games_count,
  units_json, traits_json, bis_builds_json, positioning_json, level_timings_json, early_boards_json, source, updated_at
) VALUES
(
  'seed-classical-jhin', 'TFTSet19', '19.1c', 'Cổ Điển Jhin & Thresh', 'S', 'Fast 8', 4.04, 58.6, 17.4, 2400,
  '[{"apiName":"TFT19_Jhin","name":"Jhin","cost":4},{"apiName":"TFT19_Thresh","name":"Thresh","cost":4},{"apiName":"TFT19_Lucian","name":"Lucian","cost":5},{"apiName":"TFT19_Mel","name":"Mel","cost":5},{"apiName":"TFT19_Galio","name":"Galio","cost":4},{"apiName":"TFT19_Nasus","name":"Nasus","cost":3},{"apiName":"TFT19_Vladimir","name":"Vladimir","cost":3},{"apiName":"TFT19_KSante","name":"K''Sante","cost":2}]',
  '[{"name":"Cổ Điển","level":4},{"name":"Vệ Sĩ","level":2},{"name":"Jazz","level":2},{"name":"Heartsteel","level":1}]',
  '[{"unitName":"Jhin","items":["Vô Cực Kiếm","Cung Xanh","Kiếm Tử Thần"],"avg":3.68,"placeChange":-0.36},{"unitName":"Thresh","items":["Thú Tượng Thạch Giáp","Vương Miện Hoàng Gia","Giáp Tâm Linh"],"avg":3.92,"placeChange":-0.12}]',
  '[{"unitName":"Thresh","cost":4,"row":0,"col":3},{"unitName":"Galio","cost":4,"row":0,"col":2},{"unitName":"KSante","cost":2,"row":0,"col":4},{"unitName":"Nasus","cost":3,"row":1,"col":2},{"unitName":"Vladimir","cost":3,"row":1,"col":3},{"unitName":"Lucian","cost":5,"row":3,"col":0},{"unitName":"Mel","cost":5,"row":3,"col":4},{"unitName":"Jhin","cost":4,"row":3,"col":6}]',
  '[{"level":5,"stageRound":"2-5"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"3-6"},{"level":8,"stageRound":"4-2"},{"level":9,"stageRound":"5-5"}]',
  '[{"level":4,"units":["Katarina","Nasus","Kennen","Samira"],"avg":4.35},{"level":6,"units":["Katarina","Nasus","KSante","Vladimir","Samira","Jhin"],"avg":4.18}]',
  'seed', 1765780000000
),
(
  'seed-juggernaut-ashe', 'TFTSet19', '19.1c', 'Dũng Sĩ Ashe Reroll', 'S', 'Slow Roll Lv6', 4.08, 60.4, 12.1, 1980,
  '[{"apiName":"TFT19_Ashe","name":"Ashe","cost":2,"starPriority":true},{"apiName":"TFT19_Annie","name":"Annie","cost":2,"starPriority":true},{"apiName":"TFT19_Zac","name":"Zac","cost":4},{"apiName":"TFT19_Yorick","name":"Yorick","cost":4},{"apiName":"TFT19_Syndra","name":"Syndra","cost":3},{"apiName":"TFT19_Taric","name":"Taric","cost":1},{"apiName":"TFT19_Lulu","name":"Lulu","cost":2},{"apiName":"TFT19_Ziggs","name":"Ziggs","cost":1}]',
  '[{"name":"Dũng Sĩ","level":4},{"name":"Beach Pop","level":3},{"name":"Tốc Kích","level":2}]',
  '[{"unitName":"Ashe","items":["Cuồng Đao Guinsoo","Vô Cực Kiếm","Cung Xanh"],"avg":3.94,"placeChange":-0.14},{"unitName":"Annie","items":["Thú Tượng Thạch Giáp","Vương Miện Hoàng Gia","Giáp Tâm Linh"],"avg":3.84,"placeChange":-0.24}]',
  '[{"unitName":"Annie","cost":2,"row":0,"col":3},{"unitName":"Zac","cost":4,"row":1,"col":0},{"unitName":"Taric","cost":1,"row":1,"col":1},{"unitName":"Syndra","cost":3,"row":2,"col":0},{"unitName":"Yorick","cost":4,"row":2,"col":2},{"unitName":"Ashe","cost":2,"row":3,"col":0},{"unitName":"Lulu","cost":2,"row":3,"col":1},{"unitName":"Ziggs","cost":1,"row":3,"col":6}]',
  '[{"level":5,"stageRound":"3-1"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"5-1"},{"level":8,"stageRound":"5-6"}]',
  '[{"level":4,"units":["Annie","Ashe","Taric","Ziggs"],"avg":3.95},{"level":6,"units":["Annie","Ashe","Lulu","Syndra","Taric","Ziggs"],"avg":3.98}]',
  'seed', 1765780000000
),
(
  'seed-pentakill-mordekaiser', 'TFTSet19', '19.1c', 'Pentakill Mordekaiser & Kayle', 'S', 'Fast 8', 4.15, 57.6, 13.2, 1840,
  '[{"apiName":"TFT19_Mordekaiser","name":"Mordekaiser","cost":4},{"apiName":"TFT19_Karthus","name":"Karthus","cost":4},{"apiName":"TFT19_Viego","name":"Viego","cost":4},{"apiName":"TFT19_Yorick","name":"Yorick","cost":5},{"apiName":"TFT19_Kayle","name":"Kayle","cost":3},{"apiName":"TFT19_Olaf","name":"Olaf","cost":2},{"apiName":"TFT19_Gnar","name":"Gnar","cost":2},{"apiName":"TFT19_Akali","name":"Akali","cost":4}]',
  '[{"name":"Pentakill","level":7},{"name":"Đồ Tể","level":2},{"name":"Tốc Kích","level":2}]',
  '[{"unitName":"Mordekaiser","items":["Huyết Kiếm","Quyền Năng Khổng Lồ","Áo Choàng Thủy Ngân"],"avg":3.98,"placeChange":-0.17},{"unitName":"Karthus","items":["Ngọn Giáo Shojin","Găng Bảo Thạch","Mũ Phù Thủy Rabadon"],"avg":4.02,"placeChange":-0.13}]',
  '[{"unitName":"Mordekaiser","cost":4,"row":0,"col":3},{"unitName":"Yorick","cost":5,"row":0,"col":2},{"unitName":"Olaf","cost":2,"row":0,"col":4},{"unitName":"Viego","cost":4,"row":0,"col":5},{"unitName":"Gnar","cost":2,"row":1,"col":1},{"unitName":"Akali","cost":4,"row":1,"col":5},{"unitName":"Kayle","cost":3,"row":3,"col":0},{"unitName":"Karthus","cost":4,"row":3,"col":6}]',
  '[{"level":5,"stageRound":"2-5"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"3-6"},{"level":8,"stageRound":"4-2"}]',
  '[{"level":4,"units":["Gnar","Olaf","Kayle","Taric"],"avg":4.28},{"level":6,"units":["Gnar","Olaf","Kayle","Mordekaiser","Neeko","Viego"],"avg":4.14}]',
  'seed', 1765780000000
),
(
  'seed-kda-ahri', 'TFTSet19', '19.1c', 'K/DA Biên Đạo Ahri', 'A', 'Fast 8', 4.21, 56.5, 14.5, 1620,
  '[{"apiName":"TFT19_Ahri","name":"Ahri","cost":4},{"apiName":"TFT19_Akali","name":"Akali","cost":4},{"apiName":"TFT19_Leona","name":"Leona","cost":4},{"apiName":"TFT19_Garen","name":"Garen","cost":4},{"apiName":"TFT19_Neeko","name":"Neeko","cost":3},{"apiName":"TFT19_KaiSa","name":"Kai''Sa","cost":3},{"apiName":"TFT19_Lillia","name":"Lillia","cost":1},{"apiName":"TFT19_Seraphine","name":"Seraphine","cost":2}]',
  '[{"name":"K/DA","level":5},{"name":"Biên Đạo","level":3},{"name":"Pháp Sư","level":2}]',
  '[{"unitName":"Ahri","items":["Bùa Xanh","Nanh Nashor","Găng Bảo Thạch"],"avg":3.96,"placeChange":-0.25},{"unitName":"Leona","items":["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Áo Choàng Lửa"],"avg":4.09,"placeChange":-0.12}]',
  '[{"unitName":"Leona","cost":4,"row":0,"col":3},{"unitName":"Garen","cost":4,"row":0,"col":4},{"unitName":"Neeko","cost":3,"row":0,"col":2},{"unitName":"Lillia","cost":1,"row":0,"col":5},{"unitName":"Akali","cost":4,"row":1,"col":5},{"unitName":"Seraphine","cost":2,"row":3,"col":1},{"unitName":"KaiSa","cost":3,"row":3,"col":5},{"unitName":"Ahri","cost":4,"row":3,"col":6}]',
  '[{"level":5,"stageRound":"2-5"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"4-1"},{"level":8,"stageRound":"4-2"}]',
  '[{"level":4,"units":["Lillia","Evelynn","Seraphine","Neeko"],"avg":4.31},{"level":6,"units":["Lillia","Neeko","Seraphine","KaiSa","Evelynn","Leona"],"avg":4.19}]',
  'seed', 1765780000000
),
(
  'seed-slayer-viego', 'TFTSet19', '19.1c', 'Đồ Tể Viego & Yone', 'A', 'Slow Roll Lv7', 4.24, 56.1, 12.8, 1450,
  '[{"apiName":"TFT19_Viego","name":"Viego","cost":3,"starPriority":true},{"apiName":"TFT19_Yone","name":"Yone","cost":3,"starPriority":true},{"apiName":"TFT19_Kayn","name":"Kayn","cost":4},{"apiName":"TFT19_Mordekaiser","name":"Mordekaiser","cost":4},{"apiName":"TFT19_Sett","name":"Sett","cost":3},{"apiName":"TFT19_Qiyana","name":"Qiyana","cost":2},{"apiName":"TFT19_Olaf","name":"Olaf","cost":2}]',
  '[{"name":"Đồ Tể","level":4},{"name":"Pentakill","level":3},{"name":"Heartsteel","level":3}]',
  '[{"unitName":"Viego","items":["Huyết Kiếm","Quyền Năng Khổng Lồ","Móng Vuốt Sterak"],"avg":4.02,"placeChange":-0.22},{"unitName":"Yone","items":["Bàn Tay Công Lý","Quyền Năng Khổng Lồ","Áo Choàng Bóng Tối"],"avg":4.08,"placeChange":-0.16}]',
  '[{"unitName":"Mordekaiser","cost":4,"row":0,"col":3},{"unitName":"Sett","cost":3,"row":0,"col":2},{"unitName":"Olaf","cost":2,"row":0,"col":4},{"unitName":"Viego","cost":3,"row":0,"col":5},{"unitName":"Yone","cost":3,"row":0,"col":1},{"unitName":"Kayn","cost":4,"row":1,"col":5},{"unitName":"Qiyana","cost":2,"row":1,"col":0}]',
  '[{"level":5,"stageRound":"2-5"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"3-5"},{"level":8,"stageRound":"4-5"}]',
  '[{"level":4,"units":["Qiyana","Olaf","Gnar","Sett"],"avg":4.41},{"level":6,"units":["Olaf","Sett","Qiyana","Yone","Viego","Gnar"],"avg":4.22}]',
  'seed', 1765780000000
),
(
  'seed-truedamage-senna', 'TFTSet19', '19.1c', 'True Damage Senna & Ekko', 'B', 'Slow Roll Lv6', 4.38, 53.4, 10.6, 1180,
  '[{"apiName":"TFT19_Senna","name":"Senna","cost":2,"starPriority":true},{"apiName":"TFT19_Ekko","name":"Ekko","cost":3,"starPriority":true},{"apiName":"TFT19_Akali","name":"Akali","cost":4},{"apiName":"TFT19_Qiyana","name":"Qiyana","cost":5},{"apiName":"TFT19_Yasuo","name":"Yasuo","cost":1},{"apiName":"TFT19_Kennen","name":"Kennen","cost":1},{"apiName":"TFT19_Amumu","name":"Amumu","cost":3}]',
  '[{"name":"True Damage","level":6},{"name":"Vệ Sĩ","level":2},{"name":"Đao Phủ","level":2}]',
  '[{"unitName":"Senna","items":["Ngọn Giáo Shojin","Vô Cực Kiếm","Cung Xanh"],"avg":4.15,"placeChange":-0.23},{"unitName":"Ekko","items":["Giáp Máu Warmog","Thú Tượng Thạch Giáp","Nỏ Sét"],"avg":4.24,"placeChange":-0.14}]',
  '[{"unitName":"Ekko","cost":3,"row":0,"col":3},{"unitName":"Amumu","cost":3,"row":0,"col":2},{"unitName":"Kennen","cost":1,"row":0,"col":4},{"unitName":"Yasuo","cost":1,"row":0,"col":5},{"unitName":"Qiyana","cost":5,"row":0,"col":1},{"unitName":"Akali","cost":4,"row":1,"col":5},{"unitName":"Senna","cost":2,"row":3,"col":6}]',
  '[{"level":5,"stageRound":"2-5"},{"level":6,"stageRound":"3-2"},{"level":7,"stageRound":"4-5"},{"level":8,"stageRound":"5-3"}]',
  '[{"level":4,"units":["Kennen","Yasuo","Senna","Lillia"],"avg":4.42},{"level":6,"units":["Kennen","Yasuo","Senna","Ekko","Amumu","Qiyana"],"avg":4.33}]',
  'seed', 1765780000000
);

INSERT OR REPLACE INTO meta_items (
  api_name, name_vi, name_en, tier, avg_place, top4_rate, win_rate, games_count, is_emblem, is_craftable, recipe_json, updated_at
) VALUES
('TFT_Item_InfinityEdge', 'Vô Cực Kiếm', 'Infinity Edge', 'S', 4.16, 56.4, 14.9, 9200, 0, 1, '["Kiếm B.F.","Găng Đấu Tập"]', 1765780000000),
('TFT_Item_GuinsoosRageblade', 'Cuồng Đao Guinsoo', 'Guinsoo''s Rageblade', 'S', 4.19, 56.1, 13.4, 8800, 0, 1, '["Cung Gỗ","Gậy Quá Khổ"]', 1765780000000),
('TFT_Item_LastWhisper', 'Cung Xanh', 'Last Whisper', 'S', 4.21, 55.8, 13.8, 7600, 0, 1, '["Cung Gỗ","Găng Đấu Tập"]', 1765780000000),
('TFT_Item_GargoyleStoneplate', 'Thú Tượng Thạch Giáp', 'Gargoyle Stoneplate', 'S', 4.22, 55.6, 13.2, 9500, 0, 1, '["Giáp Lưới","Áo Choàng Bạc"]', 1765780000000),
('TFT_Item_SpearOfShojin', 'Ngọn Giáo Shojin', 'Spear of Shojin', 'A', 4.24, 55.2, 13.9, 8900, 0, 1, '["Kiếm B.F.","Nước Mắt Nữ Thần"]', 1765780000000),
('TFT_Item_Crownguard', 'Vương Miện Hoàng Gia', 'Crownguard', 'A', 4.25, 55.1, 13.5, 6400, 0, 1, '["Giáp Lưới","Gậy Quá Khổ"]', 1765780000000),
('TFT_Item_Deathblade', 'Kiếm Tử Thần', 'Deathblade', 'A', 4.26, 54.9, 14.1, 5900, 0, 1, '["Kiếm B.F.","Kiếm B.F."]', 1765780000000),
('TFT_Item_WarmogsArmor', 'Giáp Máu Warmog', 'Warmog''s Armor', 'A', 4.27, 54.8, 12.9, 8200, 0, 1, '["Đai Khổng Lồ","Đai Khổng Lồ"]', 1765780000000),
('TFT_Item_Bloodthirster', 'Huyết Kiếm', 'Bloodthirster', 'A', 4.28, 54.5, 13.6, 7100, 0, 1, '["Kiếm B.F.","Áo Choàng Bạc"]', 1765780000000),
('TFT_Item_TitansResolve', 'Quyền Năng Khổng Lồ', 'Titan''s Resolve', 'A', 4.29, 54.4, 13.3, 6800, 0, 1, '["Giáp Lưới","Cung Gỗ"]', 1765780000000),
('TFT_Item_BlueBuff', 'Bùa Xanh', 'Blue Buff', 'A', 4.30, 54.2, 13.8, 5400, 0, 1, '["Nước Mắt Nữ Thần","Nước Mắt Nữ Thần"]', 1765780000000),
('TFT_Item_JeweledGauntlet', 'Găng Bảo Thạch', 'Jeweled Gauntlet', 'A', 4.31, 54.1, 13.7, 7300, 0, 1, '["Gậy Quá Khổ","Găng Đấu Tập"]', 1765780000000),
('TFT_Item_RedBuff', 'Áo Choàng Lửa', 'Sunfire Cape', 'A', 4.32, 54.0, 12.1, 7900, 0, 1, '["Giáp Lưới","Đai Khổng Lồ"]', 1765780000000),
('TFT_Item_Leviathan', 'Nanh Nashor', 'Nashor''s Tooth', 'A', 4.33, 53.9, 13.1, 6100, 0, 1, '["Cung Gỗ","Đai Khổng Lồ"]', 1765780000000),
('TFT_Item_IonicSpark', 'Nỏ Sét', 'Ionic Spark', 'B', 4.36, 53.5, 12.6, 5200, 0, 1, '["Gậy Quá Khổ","Áo Choàng Bạc"]', 1765780000000),
('TFT_Item_Morellonomicon', 'Quỷ Thư Morello', 'Morellonomicon', 'B', 4.37, 53.3, 12.8, 5600, 0, 1, '["Gậy Quá Khổ","Đai Khổng Lồ"]', 1765780000000),
('TFT_Item_RabadonsDeathcap', 'Mũ Phù Thủy Rabadon', 'Rabadon''s Deathcap', 'B', 4.38, 53.1, 13.4, 4900, 0, 1, '["Gậy Quá Khổ","Gậy Quá Khổ"]', 1765780000000),
('TFT_Item_SteraksGage', 'Móng Vuốt Sterak', 'Sterak''s Gage', 'B', 4.39, 53.0, 12.5, 4800, 0, 1, '["Kiếm B.F.","Đai Khổng Lồ"]', 1765780000000),
('TFT_Item_UnstableConcoction', 'Bàn Tay Công Lý', 'Hand of Justice', 'B', 4.41, 52.8, 12.7, 5300, 0, 1, '["Nước Mắt Nữ Thần","Găng Đấu Tập"]', 1765780000000),
('TFT_Item_Redemption', 'Giáp Tâm Linh', 'Spirit Visage', 'A', 4.26, 54.7, 13.0, 6200, 0, 1, '["Nước Mắt Nữ Thần","Đai Khổng Lồ"]', 1765780000000);
