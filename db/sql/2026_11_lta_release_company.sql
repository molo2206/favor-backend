-- =====================================================================
-- Disponibilisation LTA CIBLÉE : entreprise à laquelle la LTA est rendue
-- disponible pour le service client. Rejouable sans erreur.
-- =====================================================================

-- 1) Colonne entreprise cible sur la LTA (si absente)
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND COLUMN_NAME = 'releasedToServiceClientCompanyId') = 0,
  'ALTER TABLE `lta` ADD COLUMN `releasedToServiceClientCompanyId` VARCHAR(36) NULL',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 2) Index pour filtrer vite par entreprise
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND INDEX_NAME = 'idx_lta_release_company') = 0,
  'ALTER TABLE `lta` ADD INDEX `idx_lta_release_company` (`releasedToServiceClientCompanyId`)',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 3) Clé étrangère vers company (alignée pour éviter #3780)
SET @company_id := COALESCE((SELECT CONCAT_WS(' ', COLUMN_TYPE, CONCAT('CHARACTER SET ', CHARACTER_SET_NAME), CONCAT('COLLATE ', COLLATION_NAME))
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company' AND COLUMN_NAME = 'id' LIMIT 1), 'varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
SET @sql := CONCAT('ALTER TABLE `lta` MODIFY `releasedToServiceClientCompanyId` ', @company_id, ' NULL');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lta' AND CONSTRAINT_NAME = 'fk_lta_release_company') = 0,
  'ALTER TABLE `lta` ADD CONSTRAINT `fk_lta_release_company` FOREIGN KEY (`releasedToServiceClientCompanyId`) REFERENCES `company`(`id`) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
