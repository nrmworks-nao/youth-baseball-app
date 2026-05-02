-- F-SHOP-005: チーム備品・定期購入おすすめ
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS is_team_supply BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN shop_products.is_team_supply IS 'チーム備品フラグ（定期購入おすすめ）';
