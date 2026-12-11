-- =====================================================================
-- ABONNEMENT BACK-OFFICE : modules (conteneurs de ressources) + plans +
-- abonnements d'entreprise + paiements (mobile money / F-Pay).
-- Rejouable sans erreur. À exécuter une fois.
-- =====================================================================

-- 1) Lien MODULE ↔ RESSOURCES : colonne moduleId sur resources (NULL = ressource core/libre)
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources' AND COLUMN_NAME = 'moduleId') = 0,
  'ALTER TABLE `resources` ADD COLUMN `moduleId` VARCHAR(36) NULL',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- 2) Modules back-office
CREATE TABLE IF NOT EXISTS `backoffice_modules` (
  `id`          VARCHAR(36)   NOT NULL,
  `code`        VARCHAR(60)   NOT NULL,
  `name`        VARCHAR(150)  NOT NULL,
  `description` VARCHAR(500)  NULL,
  `isCore`      TINYINT(1)    NOT NULL DEFAULT 0,
  `price`       DECIMAL(10,2) NOT NULL DEFAULT 0,
  `currency`    VARCHAR(10)   NOT NULL DEFAULT 'USD',
  `isActive`    TINYINT(1)    NOT NULL DEFAULT 1,
  `createdAt`   DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`   DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bomod_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) Plans
CREATE TABLE IF NOT EXISTS `subscription_plans` (
  `id`            VARCHAR(36)   NOT NULL,
  `code`          VARCHAR(60)   NOT NULL,
  `name`          VARCHAR(150)  NOT NULL,
  `description`   VARCHAR(500)  NULL,
  `price`         DECIMAL(10,2) NOT NULL DEFAULT 0,
  `currency`      VARCHAR(10)   NOT NULL DEFAULT 'USD',
  `billingPeriod` ENUM('MONTHLY','YEARLY') NOT NULL DEFAULT 'MONTHLY',
  `trialDays`     INT           NOT NULL DEFAULT 0,
  `isActive`      TINYINT(1)    NOT NULL DEFAULT 1,
  `createdAt`     DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`     DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_plan_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) Modules inclus dans un plan
CREATE TABLE IF NOT EXISTS `plan_modules` (
  `id`        VARCHAR(36) NOT NULL,
  `planId`    VARCHAR(36) NOT NULL,
  `moduleId`  VARCHAR(36) NOT NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_plan_module` (`planId`,`moduleId`),
  KEY `idx_pm_module` (`moduleId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5) Abonnements d'entreprise
CREATE TABLE IF NOT EXISTS `company_subscriptions` (
  `id`         VARCHAR(36) NOT NULL,
  `companyId`  VARCHAR(36) NOT NULL,
  `planId`     VARCHAR(36) NULL,
  `status`     ENUM('PENDING','TRIAL','ACTIVE','PAST_DUE','EXPIRED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  `startAt`    DATETIME(6) NULL,
  `endAt`      DATETIME(6) NULL,
  `graceEndAt` DATETIME(6) NULL,
  `autoRenew`  TINYINT(1)  NOT NULL DEFAULT 1,
  `currency`   VARCHAR(10) NOT NULL DEFAULT 'USD',
  `createdAt`  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_csub_company` (`companyId`),
  KEY `idx_csub_plan` (`planId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6) Modules détenus par une entreprise (à la carte)
CREATE TABLE IF NOT EXISTS `company_subscription_modules` (
  `id`         VARCHAR(36) NOT NULL,
  `companyId`  VARCHAR(36) NOT NULL,
  `moduleId`   VARCHAR(36) NOT NULL,
  `source`     ENUM('PLAN','ALACARTE') NOT NULL DEFAULT 'ALACARTE',
  `endAt`      DATETIME(6) NULL,
  `isActive`   TINYINT(1)  NOT NULL DEFAULT 1,
  `createdAt`  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`  DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_csm_company_module` (`companyId`,`moduleId`),
  KEY `idx_csm_module` (`moduleId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7) Paiements d'abonnement
CREATE TABLE IF NOT EXISTS `subscription_payments` (
  `id`             VARCHAR(36)   NOT NULL,
  `companyId`      VARCHAR(36)   NOT NULL,
  `subscriptionId` VARCHAR(36)   NOT NULL,
  `amount`         DECIMAL(10,2) NOT NULL DEFAULT 0,
  `currency`       VARCHAR(10)   NOT NULL DEFAULT 'USD',
  `method`         ENUM('CASH','MOBILE_MONEY','BANK','MANUAL','FPAY') NOT NULL,
  `provider`       VARCHAR(40)   NULL,
  `phone`          VARCHAR(30)   NULL,
  `status`         ENUM('PENDING','PAID','FAILED') NOT NULL DEFAULT 'PENDING',
  `transactionId`  VARCHAR(100)  NULL,
  `reference`      VARCHAR(100)  NULL,
  `periodStart`    DATETIME(6)   NULL,
  `periodEnd`      DATETIME(6)   NULL,
  `createdAt`      DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt`      DATETIME(6)   NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_spay_company` (`companyId`),
  KEY `idx_spay_subscription` (`subscriptionId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8) Seed des 8 modules back-office (idempotent)
INSERT INTO `backoffice_modules` (`id`,`code`,`name`,`description`,`isCore`,`price`,`currency`,`isActive`)
SELECT * FROM (
  SELECT UUID() AS id, 'SERVICE_CLIENT' AS code, 'Service Client' AS name, 'Tickets, réclamations, SLA, objectifs de contact' AS description, 0 AS isCore, 10.00 AS price, 'USD' AS currency, 1 AS isActive UNION ALL
  SELECT UUID(), 'COMMERCIAL', 'Commercial', 'Prospects, opportunités, devis, contrats, commissions', 0, 15.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'RH', 'Ressources Humaines', 'Employés, départements, congés, présence, paie, postes', 0, 15.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'FINANCE', 'Finance', 'Trésorerie (cash-flow)', 0, 15.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'LOGISTICS', 'Logistique', 'Back-office logistique et flotte', 0, 10.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'MEDIA', 'Media', 'Prestataires média et publications', 0, 10.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'NEEDS', 'États de besoins', 'Validation hiérarchique, décaissement', 0, 10.00, 'USD', 1 UNION ALL
  SELECT UUID(), 'CHAT', 'Chat back-office', 'Messagerie interne back-office', 0, 5.00, 'USD', 1
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM `backoffice_modules` bm WHERE bm.code = seed.code);

-- 9) Seed de 3 plans (idempotent)
INSERT INTO `subscription_plans` (`id`,`code`,`name`,`description`,`price`,`currency`,`billingPeriod`,`trialDays`,`isActive`)
SELECT * FROM (
  SELECT UUID() AS id, 'STARTER' AS code, 'Starter' AS name, 'Modules de base' AS description, 20.00 AS price, 'USD' AS currency, 'MONTHLY' AS billingPeriod, 0 AS trialDays, 1 AS isActive UNION ALL
  SELECT UUID(), 'PRO', 'Pro', 'La plupart des modules', 40.00, 'USD', 'MONTHLY', 0, 1 UNION ALL
  SELECT UUID(), 'ENTREPRISE', 'Entreprise', 'Tous les modules back-office', 70.00, 'USD', 'MONTHLY', 0, 1
) AS seed
WHERE NOT EXISTS (SELECT 1 FROM `subscription_plans` sp WHERE sp.code = seed.code);

-- 10) Le plan ENTREPRISE inclut TOUS les modules (idempotent)
INSERT INTO `plan_modules` (`id`,`planId`,`moduleId`)
SELECT UUID(), p.id, m.id
FROM `subscription_plans` p
JOIN `backoffice_modules` m
WHERE p.code = 'ENTREPRISE'
  AND NOT EXISTS (SELECT 1 FROM `plan_modules` pm WHERE pm.planId = p.id AND pm.moduleId = m.id);

-- =====================================================================
-- 11) CLÉS ÉTRANGÈRES (alignées sur les types exacts pour éviter #3780)
-- =====================================================================
SET @company_id := COALESCE((SELECT CONCAT_WS(' ', COLUMN_TYPE, CONCAT('CHARACTER SET ', CHARACTER_SET_NAME), CONCAT('COLLATE ', COLLATION_NAME))
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company' AND COLUMN_NAME = 'id' LIMIT 1), 'varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
SET @resource_id := COALESCE((SELECT CONCAT_WS(' ', COLUMN_TYPE, CONCAT('CHARACTER SET ', CHARACTER_SET_NAME), CONCAT('COLLATE ', COLLATION_NAME))
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources' AND COLUMN_NAME = 'id' LIMIT 1), 'varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');

-- aligner resources.moduleId sur backoffice_modules.id (déjà varchar(36) utf8mb4_unicode_ci)
ALTER TABLE `resources` MODIFY `moduleId` VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;

-- resources.moduleId -> backoffice_modules.id (SET NULL : on ne supprime pas une ressource si le module part)
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources' AND CONSTRAINT_NAME = 'fk_res_module') = 0,
  'ALTER TABLE `resources` ADD CONSTRAINT `fk_res_module` FOREIGN KEY (`moduleId`) REFERENCES `backoffice_modules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- plan_modules -> subscription_plans / backoffice_modules
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plan_modules' AND CONSTRAINT_NAME = 'fk_pm_plan') = 0,
  'ALTER TABLE `plan_modules` ADD CONSTRAINT `fk_pm_plan` FOREIGN KEY (`planId`) REFERENCES `subscription_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plan_modules' AND CONSTRAINT_NAME = 'fk_pm_module') = 0,
  'ALTER TABLE `plan_modules` ADD CONSTRAINT `fk_pm_module` FOREIGN KEY (`moduleId`) REFERENCES `backoffice_modules`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- company_subscriptions.companyId -> company.id ; planId -> subscription_plans.id
SET @sql := CONCAT('ALTER TABLE `company_subscriptions` MODIFY `companyId` ', @company_id, ' NOT NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company_subscriptions' AND CONSTRAINT_NAME = 'fk_csub_company') = 0,
  'ALTER TABLE `company_subscriptions` ADD CONSTRAINT `fk_csub_company` FOREIGN KEY (`companyId`) REFERENCES `company`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company_subscriptions' AND CONSTRAINT_NAME = 'fk_csub_plan') = 0,
  'ALTER TABLE `company_subscriptions` ADD CONSTRAINT `fk_csub_plan` FOREIGN KEY (`planId`) REFERENCES `subscription_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- company_subscription_modules.companyId -> company.id ; moduleId -> backoffice_modules.id
SET @sql := CONCAT('ALTER TABLE `company_subscription_modules` MODIFY `companyId` ', @company_id, ' NOT NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company_subscription_modules' AND CONSTRAINT_NAME = 'fk_csm_company') = 0,
  'ALTER TABLE `company_subscription_modules` ADD CONSTRAINT `fk_csm_company` FOREIGN KEY (`companyId`) REFERENCES `company`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'company_subscription_modules' AND CONSTRAINT_NAME = 'fk_csm_module') = 0,
  'ALTER TABLE `company_subscription_modules` ADD CONSTRAINT `fk_csm_module` FOREIGN KEY (`moduleId`) REFERENCES `backoffice_modules`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- subscription_payments.companyId -> company.id ; subscriptionId -> company_subscriptions.id
SET @sql := CONCAT('ALTER TABLE `subscription_payments` MODIFY `companyId` ', @company_id, ' NOT NULL'); PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscription_payments' AND CONSTRAINT_NAME = 'fk_spay_company') = 0,
  'ALTER TABLE `subscription_payments` ADD CONSTRAINT `fk_spay_company` FOREIGN KEY (`companyId`) REFERENCES `company`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subscription_payments' AND CONSTRAINT_NAME = 'fk_spay_sub') = 0,
  'ALTER TABLE `subscription_payments` ADD CONSTRAINT `fk_spay_sub` FOREIGN KEY (`subscriptionId`) REFERENCES `company_subscriptions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
