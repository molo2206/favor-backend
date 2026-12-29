-- 🔔 Suivi d'entreprise (façon TikTok)
CREATE TABLE IF NOT EXISTS `company_follow` (
  `id` varchar(36) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `companyId` varchar(36) NOT NULL,
  `muted` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_company_follow_user_company` (`userId`,`companyId`),
  KEY `idx_company_follow_user` (`userId`),
  KEY `idx_company_follow_company` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 📥 File d'attente des notifications « entreprise suivie » (anti-spam + digest)
CREATE TABLE IF NOT EXISTS `follow_notify_queue` (
  `id` varchar(36) NOT NULL,
  `productId` varchar(36) NOT NULL,
  `companyId` varchar(36) NOT NULL,
  `kind` varchar(20) NOT NULL DEFAULT 'product',
  `processed` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_follow_notify_product_kind` (`productId`,`kind`),
  KEY `idx_follow_notify_company` (`companyId`),
  KEY `idx_follow_notify_processed` (`processed`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ⚙️ Préférences de suivi dans la table EXISTANTE user_settings (pas de table séparée)
ALTER TABLE `user_settings`
  ADD COLUMN `follow_new_product` tinyint(1) NOT NULL DEFAULT 1,
  ADD COLUMN `follow_new_reel`    tinyint(1) NOT NULL DEFAULT 1,
  ADD COLUMN `follow_promotion`   tinyint(1) NOT NULL DEFAULT 1;
