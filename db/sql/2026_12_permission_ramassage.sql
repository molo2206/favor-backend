-- ============================================================
-- 🔐 Permission RAMASSAGE (ramassage de colis)
--   Crée la ressource "RAMASSAGE" pour qu'une entreprise / un collaborateur
--   puisse recevoir la permission (via l'écran des permissions, action canManage).
--   Les routes admin de ramassage (affectation livreur, liste des livreurs éligibles)
--   sont protégées par cette permission. SUPER_ADMIN n'est jamais restreint.
--   synchronize=false → à exécuter manuellement. Idempotent. Auto-adaptatif (colonne `key`).
-- ============================================================

-- Détecte si la table `resources` possède une colonne `key`
-- (le CompanyPermissionsGuard matche `resource.key` ; certaines installations n'ont que `name`).
SET @has_key := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources' AND COLUMN_NAME = 'key'
);

SET @sql := IF(@has_key > 0,
  "INSERT INTO `resources` (`id`,`key`,`name`,`label`,`description`,`status`,`deleted`) \
   SELECT UUID(),'RAMASSAGE','RAMASSAGE','Ramassage de colis','Gestion et affectation des ramassages de colis aux livreurs',1,0 \
   WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `key`='RAMASSAGE')",
  "INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`) \
   SELECT UUID(),'RAMASSAGE','Ramassage de colis','Gestion et affectation des ramassages de colis aux livreurs',1,0 \
   WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='RAMASSAGE')"
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
