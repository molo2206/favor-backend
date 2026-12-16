-- =====================================================================
-- 💱 Transfert : % gain/plateforme PAR LIGNE + calculs sur le MONTANT CLIENT
--    - investors : perd gainPercent/platformPercent et les champs de gain calculés
--    - investor_transfer_lines : gagne gainPercent + platformPercent
--    - operation_investors : gagne lineId, clientPart, gainPercent, platformPercent,
--                            grossGain, platformShare
--    (Erreurs #1060 = colonne déjà là / #1091 = colonne absente -> ignore)
-- =====================================================================

-- ---------- Lignes : % gain + % plateforme ----------
ALTER TABLE `investor_transfer_lines`
  ADD COLUMN `gainPercent`     DECIMAL(6,2) NOT NULL DEFAULT 0 COMMENT '% de gain (par ligne)',
  ADD COLUMN `platformPercent` DECIMAL(6,2) NOT NULL DEFAULT 0 COMMENT '% plateforme (par ligne)';

-- ---------- Investisseur : retrait des % et des gains calculés ----------
ALTER TABLE `investors` DROP COLUMN `gainPercent`;
ALTER TABLE `investors` DROP COLUMN `platformPercent`;
ALTER TABLE `investors` DROP COLUMN `grossGain`;
ALTER TABLE `investors` DROP COLUMN `netGain`;
ALTER TABLE `investors` DROP COLUMN `platformShare`;
ALTER TABLE `investors` DROP COLUMN `investorShare`;
ALTER TABLE `investors` DROP COLUMN `payout`;

-- ---------- Investisseurs d'une opération : détail du calcul sur le montant client ----------
ALTER TABLE `operation_investors`
  ADD COLUMN `lineId`          CHAR(36)      NULL            COMMENT 'Ligne utilisée (Pays A -> Pays B)',
  ADD COLUMN `clientPart`      DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Part du montant client attribuée',
  ADD COLUMN `gainPercent`     DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT '% gain de la ligne',
  ADD COLUMN `platformPercent` DECIMAL(6,2)  NOT NULL DEFAULT 0 COMMENT '% plateforme de la ligne',
  ADD COLUMN `grossGain`       DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'clientPart x gain%/100',
  ADD COLUMN `platformShare`   DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'part plateforme';
