-- =====================================================================
-- TRACE PAR BRANCHE + UTILISATEUR TRANSVERSAL
--   - user_has_company.isCrossBranch : l'utilisateur peut travailler dans TOUTES les branches
--   - processingBranchId : branche qui a traité (estampillée automatiquement) sur les tables d'action
-- Rejouable sans erreur. À exécuter une fois.
-- =====================================================================

-- 1) Flag transversal sur le lien utilisateur ↔ entreprise
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_has_company' AND COLUMN_NAME = 'isCrossBranch') = 0,
  'ALTER TABLE `user_has_company` ADD COLUMN `isCrossBranch` TINYINT(1) NOT NULL DEFAULT 0',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Type exact de branches.id (évite #3780)
SET @branch_id := COALESCE((SELECT CONCAT_WS(' ', COLUMN_TYPE, CONCAT('CHARACTER SET ', CHARACTER_SET_NAME), CONCAT('COLLATE ', COLLATION_NAME))
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'branches' AND COLUMN_NAME = 'id' LIMIT 1), 'varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');

-- 2) processingBranchId + index + FK sur chaque table d'action
--    (orders, shipments, lta, service_client_contacts)

-- ----- orders -----
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'processingBranchId') = 0,
  'ALTER TABLE `orders` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := CONCAT('ALTER TABLE `orders` MODIFY `processingBranchId` ', @branch_id, ' NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND INDEX_NAME = 'idx_orders_proc_branch') = 0,
  'ALTER TABLE `orders` ADD INDEX `idx_orders_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND CONSTRAINT_NAME = 'fk_orders_proc_branch') = 0,
  'ALTER TABLE `orders` ADD CONSTRAINT `fk_orders_proc_branch` FOREIGN KEY (`processingBranchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ----- shipments -----
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipments' AND COLUMN_NAME = 'processingBranchId') = 0,
  'ALTER TABLE `shipments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := CONCAT('ALTER TABLE `shipments` MODIFY `processingBranchId` ', @branch_id, ' NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipments' AND INDEX_NAME = 'idx_shipments_proc_branch') = 0,
  'ALTER TABLE `shipments` ADD INDEX `idx_shipments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shipments' AND CONSTRAINT_NAME = 'fk_shipments_proc_branch') = 0,
  'ALTER TABLE `shipments` ADD CONSTRAINT `fk_shipments_proc_branch` FOREIGN KEY (`processingBranchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ----- lta -----
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND COLUMN_NAME = 'processingBranchId') = 0,
  'ALTER TABLE `lta` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := CONCAT('ALTER TABLE `lta` MODIFY `processingBranchId` ', @branch_id, ' NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND INDEX_NAME = 'idx_lta_proc_branch') = 0,
  'ALTER TABLE `lta` ADD INDEX `idx_lta_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND CONSTRAINT_NAME = 'fk_lta_proc_branch') = 0,
  'ALTER TABLE `lta` ADD CONSTRAINT `fk_lta_proc_branch` FOREIGN KEY (`processingBranchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ----- service_client_contacts -----
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_client_contacts' AND COLUMN_NAME = 'processingBranchId') = 0,
  'ALTER TABLE `service_client_contacts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := CONCAT('ALTER TABLE `service_client_contacts` MODIFY `processingBranchId` ', @branch_id, ' NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_client_contacts' AND INDEX_NAME = 'idx_scc_proc_branch') = 0,
  'ALTER TABLE `service_client_contacts` ADD INDEX `idx_scc_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_client_contacts' AND CONSTRAINT_NAME = 'fk_scc_proc_branch') = 0,
  'ALTER TABLE `service_client_contacts` ADD CONSTRAINT `fk_scc_proc_branch` FOREIGN KEY (`processingBranchId`) REFERENCES `branches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- =====================================================================
-- POUR AJOUTER LA TRACE À UNE AUTRE TABLE (commercial, rh, caisse…) :
--   il suffit d'ajouter la même colonne — l'estampillage est AUTOMATIQUE :
--   ALTER TABLE `<table>` ADD COLUMN `processingBranchId` VARCHAR(36) NULL;
--   (+ ajouter `processingBranchId?: string | null` sur l'entité correspondante)
-- =====================================================================
