-- =====================================================================
-- Commercial : lier une TÂCHE (commercial_activities) à une OPPORTUNITÉ
-- + nouveaux statuts d'opportunité (à relancer, pas intéressé).
-- Rejouable sans erreur.
-- =====================================================================

-- 1) Nouveaux statuts dans l'ENUM stage des opportunités (ajout sûr, ne modifie rien)
ALTER TABLE `opportunities`
  MODIFY COLUMN `stage`
  ENUM('PROSPECTING','QUALIFICATION','PROPOSAL','NEGOTIATION','WON','LOST','TO_FOLLOW_UP','NOT_INTERESTED')
  NOT NULL DEFAULT 'PROSPECTING';

-- 2) Colonne opportunityId sur les tâches (si absente)
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'commercial_activities' AND COLUMN_NAME = 'opportunityId') = 0,
  'ALTER TABLE `commercial_activities` ADD COLUMN `opportunityId` VARCHAR(36) NULL',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 3) Index
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'commercial_activities' AND INDEX_NAME = 'idx_activities_opportunity') = 0,
  'ALTER TABLE `commercial_activities` ADD INDEX `idx_activities_opportunity` (`opportunityId`)',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 4) Clé étrangère vers opportunities (alignée pour éviter #3780)
SET @opp_id := COALESCE((SELECT CONCAT_WS(' ', COLUMN_TYPE, CONCAT('CHARACTER SET ', CHARACTER_SET_NAME), CONCAT('COLLATE ', COLLATION_NAME))
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'opportunities' AND COLUMN_NAME = 'id' LIMIT 1), 'varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
SET @sql := CONCAT('ALTER TABLE `commercial_activities` MODIFY `opportunityId` ', @opp_id, ' NULL');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'commercial_activities' AND CONSTRAINT_NAME = 'fk_activities_opportunity') = 0,
  'ALTER TABLE `commercial_activities` ADD CONSTRAINT `fk_activities_opportunity` FOREIGN KEY (`opportunityId`) REFERENCES `opportunities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
