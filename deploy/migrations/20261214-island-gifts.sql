-- Hup Island gifts: Closet items bought for someone else. The order names who it's for, and the
-- wardrobe row remembers who gave it. Run after 20261213-island-wardrobe.sql.

ALTER TABLE island_orders
  ADD COLUMN gift_to VARCHAR(42) NULL DEFAULT NULL COMMENT 'wear orders: the wallet the items are a gift for; NULL when the buyer keeps them' AFTER items,
  ADD COLUMN gift_note VARCHAR(140) NULL DEFAULT NULL COMMENT 'the giver''s note, shown to the one it''s for' AFTER gift_to;

ALTER TABLE island_wardrobe
  ADD COLUMN gifted_by VARCHAR(42) NULL DEFAULT NULL COMMENT 'who bought it for this wallet; NULL when bought for themselves' AFTER order_id;
