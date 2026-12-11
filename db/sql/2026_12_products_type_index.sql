-- Perf (optionnel) : index sur products.type pour accélérer le filtre
-- du fil Reels par type d'entreprise (GET /product-videos/feed?type=...).
-- À n'exécuter qu'une fois (MySQL ne gère pas ADD INDEX IF NOT EXISTS de façon fiable).
ALTER TABLE `products` ADD INDEX `idx_products_type` (`type`);
