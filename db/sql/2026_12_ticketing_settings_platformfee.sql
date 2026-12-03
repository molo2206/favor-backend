-- =====================================================================
-- 🎫 Billetterie : paramètre du FRAIS PLATEFORME (le reste = agence)
--    - Nouvelle table ticketing_settings (platformPercent par entreprise)
--    - ticket_bookings : platformPercent + agencyShare ; agentShare/branchShare retirés
-- =====================================================================

CREATE TABLE IF NOT EXISTS `ticketing_settings` (
  `id` CHAR(36) NOT NULL,
  `companyId` CHAR(36) NULL,
  `platformPercent` DECIMAL(6,2) NOT NULL DEFAULT 0 COMMENT 'Frais plateforme (%) ; le reste = agence',
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ticketing_settings_company` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Colonnes de répartition
ALTER TABLE `ticket_bookings`
  ADD COLUMN `platformPercent` DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT '% frais plateforme appliqué',
  ADD COLUMN `agencyShare`     DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Part agence = marge - frais plateforme';

-- Anciennes colonnes de répartition (seulement si elles existent → sinon ignore #1091)
ALTER TABLE `ticket_bookings` DROP COLUMN `agentShare`;
ALTER TABLE `ticket_bookings` DROP COLUMN `branchShare`;

-- E-mail du client (pour l'envoi du mail à la création du billet)
ALTER TABLE `ticket_bookings`
  ADD COLUMN `clientEmail` VARCHAR(180) NULL COMMENT 'E-mail du client (notification billet)';
