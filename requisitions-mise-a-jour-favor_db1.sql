-- =====================================================================
-- Favor Help : RÉQUISITIONS — MISE À JOUR SANS RISQUE (tables déjà créées ou non)
-- • Crée seulement les tables qui manquent (fournisseurs en premier).
-- • Ajoute seulement les colonnes, index et contraintes qui manquent.
-- • Ajoute les 3 permissions si elles n'existent pas.
-- Peut être relancé sans erreur. À exécuter SEUL dans l'onglet SQL. Base : favor_db1
-- =====================================================================
USE favor_db1;
SET @db := 'favor_db1';

-- ============ A) TABLES MANQUANTES ============
-- A1) Carnet des fournisseurs (vide = Help, sinon l'entreprise propriétaire)
CREATE TABLE IF NOT EXISTS `requisition_suppliers` (
  `id` varchar(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `contactName` varchar(150) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `whatsapp` varchar(30) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `website` varchar(300) DEFAULT NULL,
  `city` varchar(150) DEFAULT NULL,
  `country` varchar(100) DEFAULT NULL,
  `address` varchar(300) DEFAULT NULL,
  `categories` varchar(500) DEFAULT NULL,
  `usualDeliveryDays` int DEFAULT NULL,
  `terms` varchar(1000) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `ownerCompanyId` varchar(36) DEFAULT NULL,
  `companyId` varchar(36) DEFAULT NULL,
  `rating` decimal(3,2) DEFAULT NULL,
  `ratingCount` int NOT NULL DEFAULT 0,
  `isActive` tinyint(1) NOT NULL DEFAULT 1,
  `createdById` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_rsup_active_name` (`isActive`, `name`),
  KEY `idx_rsup_city` (`city`),
  KEY `idx_rsup_phone` (`phone`),
  KEY `idx_rsup_company` (`companyId`),
  KEY `idx_rsup_owner` (`ownerCompanyId`, `isActive`),
  CONSTRAINT `fk_rsup_owner` FOREIGN KEY (`ownerCompanyId`) REFERENCES `company` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_rsup_company` FOREIGN KEY (`companyId`) REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `chk_rsup_rating` CHECK (`rating` IS NULL OR (`rating` >= 0 AND `rating` <= 5))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A2) La demande
CREATE TABLE IF NOT EXISTS `client_requisitions` (
  `id` varchar(36) NOT NULL,
  `reference` varchar(40) NOT NULL,
  `clientUserId` varchar(36) DEFAULT NULL,
  `clientName` varchar(150) DEFAULT NULL,
  `clientPhone` varchar(30) DEFAULT NULL,
  `clientEmail` varchar(150) DEFAULT NULL,
  `title` varchar(200) DEFAULT NULL,
  `deliveryCity` varchar(150) DEFAULT NULL,
  `deliveryAddress` varchar(300) DEFAULT NULL,
  `budgetMax` decimal(14,2) DEFAULT NULL,
  `neededBy` date DEFAULT NULL,
  `note` text DEFAULT NULL,
  `channel` varchar(15) NOT NULL DEFAULT 'APP',
  `status` varchar(15) NOT NULL DEFAULT 'NEW',
  `assignedToId` varchar(36) DEFAULT NULL,
  `acceptedOfferId` varchar(36) DEFAULT NULL,
  `amountDue` decimal(14,2) DEFAULT NULL,
  `paidAt` datetime(6) DEFAULT NULL,
  `linkedOrderId` varchar(36) DEFAULT NULL,
  `linkedShipmentId` varchar(36) DEFAULT NULL,
  `deliveredAt` datetime(6) DEFAULT NULL,
  `closeReason` varchar(500) DEFAULT NULL,
  `closedAt` datetime(6) DEFAULT NULL,
  `availableToCommercial` tinyint(1) NOT NULL DEFAULT 0,
  `releasedToCommercialById` varchar(36) DEFAULT NULL,
  `releasedToCommercialAt` datetime(6) DEFAULT NULL,
  `releasedToCommercialCompanyId` varchar(36) DEFAULT NULL,
  `commercialClosedAt` datetime(6) DEFAULT NULL,
  `commercialClosedById` varchar(36) DEFAULT NULL,
  `commercialCloseNote` varchar(1000) DEFAULT NULL,
  `sourceRequisitionId` varchar(36) DEFAULT NULL,
  `createdById` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_creq_reference` (`reference`),
  KEY `idx_creq_client` (`clientUserId`, `createdAt`),
  KEY `idx_creq_status` (`status`, `createdAt`),
  KEY `idx_creq_assigned` (`assignedToId`, `status`),
  KEY `idx_creq_commercial` (`availableToCommercial`, `releasedToCommercialCompanyId`),
  KEY `idx_creq_commercial_company` (`releasedToCommercialCompanyId`),
  KEY `idx_creq_source` (`sourceRequisitionId`),
  CONSTRAINT `fk_creq_source` FOREIGN KEY (`sourceRequisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_commercial_company` FOREIGN KEY (`releasedToCommercialCompanyId`) REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_client` FOREIGN KEY (`clientUserId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_assigned` FOREIGN KEY (`assignedToId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A3) Les produits demandés (+ où les chercher)
CREATE TABLE IF NOT EXISTS `client_requisition_items` (
  `id` varchar(36) NOT NULL,
  `requisitionId` varchar(36) NOT NULL,
  `name` varchar(200) NOT NULL,
  `description` text DEFAULT NULL,
  `quantity` int NOT NULL DEFAULT 1,
  `searchLocation` varchar(200) DEFAULT NULL,
  `searchNote` varchar(500) DEFAULT NULL,
  `exampleUrl` varchar(500) DEFAULT NULL,
  `photos` json DEFAULT NULL,
  `status` varchar(12) NOT NULL DEFAULT 'PENDING',
  `staffNote` varchar(500) DEFAULT NULL,
  `position` int NOT NULL DEFAULT 0,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_creq_items_req` (`requisitionId`, `position`),
  CONSTRAINT `fk_creq_items_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A4) Les offres envoyées au client (USD)
CREATE TABLE IF NOT EXISTS `client_requisition_offers` (
  `id` varchar(36) NOT NULL,
  `requisitionId` varchar(36) NOT NULL,
  `reference` varchar(40) NOT NULL,
  `lines` json NOT NULL,
  `itemsTotal` decimal(14,2) NOT NULL DEFAULT 0.00,
  `deliveryFee` decimal(14,2) NOT NULL DEFAULT 0.00,
  `serviceFee` decimal(14,2) NOT NULL DEFAULT 0.00,
  `total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `deliveryDays` int DEFAULT NULL,
  `validUntil` date DEFAULT NULL,
  `note` varchar(1000) DEFAULT NULL,
  `status` varchar(12) NOT NULL DEFAULT 'PROPOSED',
  `declineReason` varchar(500) DEFAULT NULL,
  `decidedAt` datetime(6) DEFAULT NULL,
  `createdById` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_creq_offer_reference` (`reference`),
  KEY `idx_creq_offers_req` (`requisitionId`, `status`),
  CONSTRAINT `fk_creq_offers_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A5) Les paiements (en entier : FPay, Mobile Money ou manuel)
CREATE TABLE IF NOT EXISTS `client_requisition_payments` (
  `id` varchar(36) NOT NULL,
  `reference` varchar(40) NOT NULL,
  `requisitionId` varchar(36) NOT NULL,
  `offerId` varchar(36) DEFAULT NULL,
  `userId` varchar(36) DEFAULT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `transactionFee` decimal(14,2) NOT NULL DEFAULT 0.00,
  `totalAmount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `currency` varchar(10) NOT NULL DEFAULT 'USD',
  `method` varchar(15) NOT NULL,
  `status` varchar(10) NOT NULL DEFAULT 'PENDING',
  `provider` varchar(60) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `externalId` varchar(100) DEFAULT NULL,
  `transactionId` varchar(100) DEFAULT NULL,
  `transactionReference` varchar(100) DEFAULT NULL,
  `failureReason` varchar(500) DEFAULT NULL,
  `paidAt` datetime(6) DEFAULT NULL,
  `validatedById` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_creq_pay_reference` (`reference`),
  KEY `idx_creq_pay_req` (`requisitionId`, `status`),
  KEY `idx_creq_pay_status` (`status`, `createdAt`),
  KEY `idx_creq_pay_offer` (`offerId`),
  KEY `idx_creq_pay_user` (`userId`),
  CONSTRAINT `fk_creq_pay_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_pay_offer` FOREIGN KEY (`offerId`) REFERENCES `client_requisition_offers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_pay_user` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `chk_creq_pay_amounts` CHECK (`amount` >= 0 AND `transactionFee` >= 0 AND `totalAmount` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A6) L'historique
CREATE TABLE IF NOT EXISTS `client_requisition_events` (
  `id` varchar(36) NOT NULL,
  `requisitionId` varchar(36) NOT NULL,
  `type` varchar(30) NOT NULL,
  `message` varchar(1000) DEFAULT NULL,
  `visibleToClient` tinyint(1) NOT NULL DEFAULT 1,
  `userId` varchar(36) DEFAULT NULL,
  `data` json DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_creq_events_req` (`requisitionId`, `createdAt`),
  CONSTRAINT `fk_creq_events_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A7) Évaluations des fournisseurs
CREATE TABLE IF NOT EXISTS `requisition_supplier_reviews` (
  `id` varchar(36) NOT NULL,
  `supplierId` varchar(36) NOT NULL,
  `requisitionId` varchar(36) DEFAULT NULL,
  `rating` tinyint NOT NULL,
  `comment` varchar(1000) DEFAULT NULL,
  `userId` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_rsup_reviews_supplier` (`supplierId`, `createdAt`),
  KEY `idx_rsup_reviews_req` (`requisitionId`),
  KEY `idx_rsup_reviews_user` (`userId`),
  CONSTRAINT `fk_rsup_reviews_supplier` FOREIGN KEY (`supplierId`) REFERENCES `requisition_suppliers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_rsup_reviews_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_rsup_reviews_user` FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `chk_rsup_reviews_rating` CHECK (`rating` BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A8) Fournisseurs trouvés pour chaque produit (par entreprise)
CREATE TABLE IF NOT EXISTS `client_requisition_item_suppliers` (
  `id` varchar(36) NOT NULL,
  `requisitionId` varchar(36) NOT NULL,
  `itemId` varchar(36) NOT NULL,
  `supplierId` varchar(36) NOT NULL,
  `unitCost` decimal(14,2) DEFAULT NULL,
  `availableQuantity` int DEFAULT NULL,
  `deliveryDays` int DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `companyId` varchar(36) DEFAULT NULL,
  `isSelected` tinyint(1) NOT NULL DEFAULT 0,
  `createdById` varchar(36) DEFAULT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_creq_item_supplier` (`itemId`, `supplierId`),
  KEY `idx_creq_item_sup_req` (`requisitionId`),
  KEY `idx_creq_item_sup_supplier` (`supplierId`),
  KEY `idx_creq_item_sup_company` (`companyId`),
  CONSTRAINT `fk_creq_item_sup_company` FOREIGN KEY (`companyId`) REFERENCES `company` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_item_sup_req` FOREIGN KEY (`requisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_item_sup_item` FOREIGN KEY (`itemId`) REFERENCES `client_requisition_items` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_creq_item_sup_supplier` FOREIGN KEY (`supplierId`) REFERENCES `requisition_suppliers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ============ B) COLONNES / INDEX / CONTRAINTES MANQUANTS (tables déjà créées avant) ============
-- ---- client_requisitions ----
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'availableToCommercial') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `availableToCommercial` tinyint(1) NOT NULL DEFAULT 0'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'releasedToCommercialById') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `releasedToCommercialById` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'releasedToCommercialAt') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `releasedToCommercialAt` datetime(6) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'releasedToCommercialCompanyId') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `releasedToCommercialCompanyId` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'sourceRequisitionId') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `sourceRequisitionId` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'commercialClosedAt') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `commercialClosedAt` datetime(6) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'commercialClosedById') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `commercialClosedById` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND COLUMN_NAME = 'commercialCloseNote') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD COLUMN `commercialCloseNote` varchar(1000) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND INDEX_NAME = 'idx_creq_commercial') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD KEY `idx_creq_commercial` (`availableToCommercial`, `releasedToCommercialCompanyId`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND INDEX_NAME = 'idx_creq_commercial_company') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD KEY `idx_creq_commercial_company` (`releasedToCommercialCompanyId`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND INDEX_NAME = 'idx_creq_source') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD KEY `idx_creq_source` (`sourceRequisitionId`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND INDEX_NAME = 'idx_creq_commercial_closed') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD KEY `idx_creq_commercial_closed` (`releasedToCommercialCompanyId`, `commercialClosedAt`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND CONSTRAINT_NAME = 'fk_creq_commercial_company' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD CONSTRAINT `fk_creq_commercial_company` FOREIGN KEY (`releasedToCommercialCompanyId`) REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisitions' AND CONSTRAINT_NAME = 'fk_creq_source' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisitions` ADD CONSTRAINT `fk_creq_source` FOREIGN KEY (`sourceRequisitionId`) REFERENCES `client_requisitions` (`id`) ON DELETE SET NULL ON UPDATE CASCADE'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---- requisition_suppliers ----
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'requisition_suppliers' AND COLUMN_NAME = 'ownerCompanyId') = 0, CONCAT('ALTER TABLE `', @db, '`.`requisition_suppliers` ADD COLUMN `ownerCompanyId` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'requisition_suppliers' AND INDEX_NAME = 'idx_rsup_owner') = 0, CONCAT('ALTER TABLE `', @db, '`.`requisition_suppliers` ADD KEY `idx_rsup_owner` (`ownerCompanyId`, `isActive`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'requisition_suppliers' AND CONSTRAINT_NAME = 'fk_rsup_owner' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0, CONCAT('ALTER TABLE `', @db, '`.`requisition_suppliers` ADD CONSTRAINT `fk_rsup_owner` FOREIGN KEY (`ownerCompanyId`) REFERENCES `company` (`id`) ON DELETE CASCADE ON UPDATE CASCADE'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---- client_requisition_item_suppliers ----
SET @s := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisition_item_suppliers' AND COLUMN_NAME = 'companyId') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisition_item_suppliers` ADD COLUMN `companyId` varchar(36) DEFAULT NULL'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisition_item_suppliers' AND INDEX_NAME = 'idx_creq_item_sup_company') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisition_item_suppliers` ADD KEY `idx_creq_item_sup_company` (`companyId`)'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @s := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'client_requisition_item_suppliers' AND CONSTRAINT_NAME = 'fk_creq_item_sup_company' AND CONSTRAINT_TYPE = 'FOREIGN KEY') = 0, CONCAT('ALTER TABLE `', @db, '`.`client_requisition_item_suppliers` ADD CONSTRAINT `fk_creq_item_sup_company` FOREIGN KEY (`companyId`) REFERENCES `company` (`id`) ON DELETE CASCADE ON UPDATE CASCADE'), 'DO 0');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ============ C) PERMISSIONS ============
-- 9) Permission : même ressource que la gestion des commandes (ORDERS), créée si elle n'existe pas encore
SET @has_key := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'resources' AND COLUMN_NAME = 'key');
SET @sql := IF(@has_key > 0,
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`key`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'ORDERS','ORDERS','Gestion des commandes','Commandes et réquisitions des clients',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `key`='ORDERS' OR `name`='ORDERS')"),
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'ORDERS','Gestion des commandes','Commandes et réquisitions des clients',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `name`='ORDERS')")
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 10) Permission : disponibilisation des réquisitions au service commercial (comme RELEASED_LTA)
SET @sql := IF(@has_key > 0,
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`key`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'RELEASED_REQUISITIONS','RELEASED_REQUISITIONS','Réquisitions disponibilisées','Disponibiliser les réquisitions des clients au service commercial et les consulter',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `key`='RELEASED_REQUISITIONS' OR `name`='RELEASED_REQUISITIONS')"),
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'RELEASED_REQUISITIONS','Réquisitions disponibilisées','Disponibiliser les réquisitions des clients au service commercial et les consulter',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `name`='RELEASED_REQUISITIONS')")
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 11) Permission : fournisseurs des réquisitions (carnet + fournisseurs trouvés), séparée de la gestion des commandes
SET @sql := IF(@has_key > 0,
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`key`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'REQUISITION_SUPPLIERS','REQUISITION_SUPPLIERS','Fournisseurs des réquisitions','Carnet des fournisseurs et fournisseurs trouvés pour les réquisitions',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `key`='REQUISITION_SUPPLIERS' OR `name`='REQUISITION_SUPPLIERS')"),
  CONCAT("INSERT INTO `", @db, "`.`resources` (`id`,`name`,`label`,`description`,`status`,`deleted`) ",
         "SELECT UUID(),'REQUISITION_SUPPLIERS','Fournisseurs des réquisitions','Carnet des fournisseurs et fournisseurs trouvés pour les réquisitions',1,0 ",
         "WHERE NOT EXISTS (SELECT 1 FROM `", @db, "`.`resources` WHERE `name`='REQUISITION_SUPPLIERS')")
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT id, name, label FROM favor_db1.resources WHERE name IN ('ORDERS', 'RELEASED_REQUISITIONS', 'REQUISITION_SUPPLIERS');
