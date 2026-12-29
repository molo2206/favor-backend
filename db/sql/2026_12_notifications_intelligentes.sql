-- ============================================================
-- 🔔 Système intelligent de notifications Push — FavorHelp
--   Phase 4 : préférences par catégorie (user_settings)
--   Phase 6 : journal + idempotence (push_notification_log)
--   Phase 3 : historique géographique (user_geo_interest)
--   synchronize=false → à exécuter manuellement sur la base.
-- ============================================================

-- ---------- Phase 4 : préférences PAR CATÉGORIE ----------
ALTER TABLE `user_settings`
  ADD COLUMN `notif_ecommerce`       TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_food`            TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_parcel`          TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_transport`       TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_lodging`         TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_services`        TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_promotions`      TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_new_products`    TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN `notif_recommendations` TINYINT(1) NOT NULL DEFAULT 1;

-- ---------- Phase 6 : journal + idempotence ----------
CREATE TABLE IF NOT EXISTS `push_notification_log` (
  `id`            CHAR(36)     NOT NULL,
  `userId`        VARCHAR(36)  NOT NULL,
  `dedupKey`      VARCHAR(191) NULL,
  `type`          VARCHAR(60)  NULL,
  `category`      VARCHAR(40)  NULL,
  `referenceType` VARCHAR(60)  NULL,
  `referenceId`   VARCHAR(191) NULL,
  `country`       VARCHAR(8)   NULL,
  `channels`      VARCHAR(60)  NULL,
  `title`         VARCHAR(255) NULL,
  `status`        ENUM('SENT','FAILED','SKIPPED') NOT NULL DEFAULT 'SENT',
  `error`         TEXT         NULL,
  `attempts`      INT          NOT NULL DEFAULT 1,
  `sentAt`        DATETIME(6)  NULL,
  `deliveredAt`   DATETIME(6)  NULL,
  `openedAt`      DATETIME(6)  NULL,
  `clickedAt`     DATETIME(6)  NULL,
  `createdAt`     DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`     DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `UQ_push_log_user_dedup` (`userId`, `dedupKey`),
  KEY `idx_push_log_user` (`userId`),
  KEY `idx_push_log_type` (`type`),
  KEY `idx_push_log_category` (`category`),
  KEY `idx_push_log_created` (`createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Phase 3 : historique géographique ----------
CREATE TABLE IF NOT EXISTS `user_geo_interest` (
  `id`        CHAR(36)    NOT NULL,
  `userId`    VARCHAR(36) NOT NULL,
  `country`   VARCHAR(64) NOT NULL,
  `source`    VARCHAR(32) NOT NULL,
  `hits`      INT         NOT NULL DEFAULT 1,
  `lastAt`    DATETIME(6) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `UQ_user_geo_user_country_source` (`userId`, `country`, `source`),
  KEY `idx_user_geo_user` (`userId`),
  KEY `idx_user_geo_country` (`country`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
