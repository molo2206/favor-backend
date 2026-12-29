-- =====================================================================
-- Branche PRINCIPALE : flag isMain sur les branches.
--   - Branche isMain = 1  → ses utilisateurs voient TOUTES les LTA disponibilisées.
--   - Branche avec une ville (cityId) → ne voit que les LTA dont un shipment
--     a pour destination (shippingTo) cette ville.
-- Rejouable sans erreur.
-- =====================================================================

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'branches' AND COLUMN_NAME = 'isMain') = 0,
  'ALTER TABLE `branches` ADD COLUMN `isMain` TINYINT(1) NOT NULL DEFAULT 0',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- (Optionnel) Marquer comme PRINCIPALES les branches dont le nom contient « principale »
-- (d'après tes données, elles sont nommées « … (Branche principale) » et ont souvent cityId NULL).
-- UPDATE `branches` SET `isMain` = 1 WHERE `name` LIKE '%principale%';

-- (Optionnel) Marquer une branche précise comme principale :
-- UPDATE `branches` SET `isMain` = 1 WHERE `id` = 'ID_BRANCHE_SIEGE';
