-- shop_products UPDATE ポリシーに WITH CHECK を明示
DROP POLICY IF EXISTS "shop_products_update_admin" ON shop_products;
CREATE POLICY "shop_products_update_admin" ON shop_products FOR UPDATE
  USING (EXISTS (SELECT 1 FROM team_members WHERE user_id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM team_members WHERE user_id = auth.uid() AND is_admin = true));
