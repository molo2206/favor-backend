-- ✏️ Historique des modifications de commande (31/12/2026) — favor_db1 (PROD)
-- Pour le TEST : remplacer favor_db1 par favor_db (Ctrl+H). Ré-exécutable sans risque.
CREATE TABLE IF NOT EXISTS `favor_db1`.`order_edit_history` (
  `id` VARCHAR(36) NOT NULL,
  `orderId` VARCHAR(36) NOT NULL,
  `actorId` VARCHAR(36) NULL,
  `actorType` VARCHAR(20) NOT NULL,
  `reason` VARCHAR(500) NULL,
  `summary` TEXT NULL,
  `before` JSON NULL,
  `after` JSON NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_order_edit_history_order` (`orderId`, `createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Contrôle
SELECT COUNT(*) AS table_presente FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'favor_db1' AND TABLE_NAME = 'order_edit_history';
