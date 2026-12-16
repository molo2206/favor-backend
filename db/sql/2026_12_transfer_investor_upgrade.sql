-- =====================================================================
-- 💱 Amélioration module Transfert : investisseur « prédéfini »
--    (créé côté admin) : capital, frais de fonctionnement, % de gain,
--    % plateforme (soutiré du gain), fournisseur = entreprise type AGENCE,
--    + lignes de transfert (Pays A -> Pays B, 1..N).
--    ⚠️ Noms de colonnes alignés sur l'entité Investor / InvestorTransferLine.
-- =====================================================================

-- ---------- Colonnes ajoutées à investors ----------
ALTER TABLE `investors`
  ADD COLUMN `capital`           DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Montant investi (prédéfini)',
  ADD COLUMN `operatingFee`      DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Frais de fonctionnement (prédéfini)',
  ADD COLUMN `gainPercent`       DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT '% à gagner dans l''opération',
  ADD COLUMN `platformPercent`   DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT '% plateforme (soutiré du gain)',
  ADD COLUMN `grossGain`         DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'auto = capital * gainPercent/100',
  ADD COLUMN `netGain`           DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'auto = grossGain - operatingFee',
  ADD COLUMN `platformShare`     DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'auto = netGain * platformPercent/100',
  ADD COLUMN `investorShare`     DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'auto = netGain - platformShare',
  ADD COLUMN `payout`            DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'auto = capital + investorShare';

-- ---------- Lignes de transfert (Pays A -> Pays B), 1..N par investisseur ----------
CREATE TABLE IF NOT EXISTS `investor_transfer_lines` (
  `id` CHAR(36) NOT NULL,
  `investorId` CHAR(36) NOT NULL,
  `countryFrom` VARCHAR(120) NOT NULL,
  `countryTo` VARCHAR(120) NOT NULL,
  `amount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `label` VARCHAR(180) NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_investor_lines_investor` (`investorId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
