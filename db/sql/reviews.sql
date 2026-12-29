-- =============================================================
--  AVIS & NOTES PRODUITS (reviews & ratings)
--  Base : favor_db (prod)
--  À exécuter UNE fois. Idempotent (ré-exécutable sans erreur).
-- =============================================================

-- 1) Colonnes dénormalisées sur `products` : note moyenne + nombre d'avis
--    (guardées pour ne pas échouer si déjà présentes)
SET @db := DATABASE();

SET @has_avg := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'products' AND COLUMN_NAME = 'ratingAvg'
);
SET @sql := IF(@has_avg = 0,
  'ALTER TABLE `products` ADD COLUMN `ratingAvg` DECIMAL(3,2) NOT NULL DEFAULT 0.00',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_cnt := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'products' AND COLUMN_NAME = 'ratingCount'
);
SET @sql := IF(@has_cnt = 0,
  'ALTER TABLE `products` ADD COLUMN `ratingCount` INT NOT NULL DEFAULT 0',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 2) Avis
CREATE TABLE IF NOT EXISTS `product_reviews` (
  `id`           CHAR(36)   NOT NULL,
  `userId`       CHAR(36)   NOT NULL,
  `productId`    CHAR(36)   NOT NULL,
  `companyId`    CHAR(36)   NULL,
  `orderId`      VARCHAR(36) NULL,
  `rating`       TINYINT    NOT NULL,
  `comment`      TEXT       NULL,
  `status`       ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
  `helpfulCount` INT        NOT NULL DEFAULT 0,
  `createdAt`    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_review_user_product` (`userId`,`productId`),
  KEY `idx_review_product_status` (`productId`,`status`),
  KEY `idx_review_company` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3) Photos des avis
CREATE TABLE IF NOT EXISTS `product_review_images` (
  `id`       CHAR(36)      NOT NULL,
  `reviewId` CHAR(36)      NOT NULL,
  `url`      VARCHAR(1000) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_review_image_review` (`reviewId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4) Réponses vendeur
CREATE TABLE IF NOT EXISTS `product_review_replies` (
  `id`           CHAR(36)   NOT NULL,
  `reviewId`     CHAR(36)   NOT NULL,
  `companyId`    CHAR(36)   NOT NULL,
  `authorUserId` VARCHAR(36) NULL,
  `message`      TEXT       NOT NULL,
  `createdAt`    DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_review_reply_review` (`reviewId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5) Signalements
CREATE TABLE IF NOT EXISTS `product_review_reports` (
  `id`        CHAR(36)     NOT NULL,
  `reviewId`  CHAR(36)     NOT NULL,
  `userId`    CHAR(36)     NOT NULL,
  `reason`    VARCHAR(500) NULL,
  `createdAt` DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_review_report_user` (`reviewId`,`userId`),
  KEY `idx_review_report_review` (`reviewId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
