-- Historique des suppressions : ajout du suivi de restauration + des relations (FK).
-- À exécuter UNE fois (après 2026_12_product_deletion_history.sql).

-- 1) Colonnes de restauration
ALTER TABLE `product_deletion_history`
  ADD COLUMN `restoredAt`   DATETIME(6) NULL AFTER `snapshot`,
  ADD COLUMN `restoredById` VARCHAR(36) NULL AFTER `restoredAt`;

-- 2) Index pour les FK
ALTER TABLE `product_deletion_history`
  ADD KEY `idx_pdh_deletedById`  (`deletedById`),
  ADD KEY `idx_pdh_restoredById` (`restoredById`);

-- 3) Relations (FK). ON DELETE SET NULL : l'historique reste même si l'utilisateur
--    ou l'entreprise est supprimé(e).
ALTER TABLE `product_deletion_history`
  ADD CONSTRAINT `fk_pdh_company`    FOREIGN KEY (`companyId`)    REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_pdh_deletedBy`  FOREIGN KEY (`deletedById`)  REFERENCES `users`   (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_pdh_restoredBy` FOREIGN KEY (`restoredById`) REFERENCES `users`   (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
