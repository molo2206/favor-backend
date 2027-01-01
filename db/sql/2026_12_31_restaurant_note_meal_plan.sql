-- 🍽️ Note pour le restaurant + programme de repas de la semaine (31/12/2026) — favor_db1 (PROD)
-- Pour le TEST : remplacer favor_db1 par favor_db (Ctrl+H). Ré-exécutable sans risque.

-- ---------- 1. Note du client (commande, article, ligne du vendeur) ----------
SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'favor_db1' AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'customerNote') = 0,
  'ALTER TABLE `favor_db1`.`orders` ADD COLUMN `customerNote` VARCHAR(500) NULL', 'SELECT ''orders.customerNote déjà présente''');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'favor_db1' AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'customerNote') = 0,
  'ALTER TABLE `favor_db1`.`order_items` ADD COLUMN `customerNote` VARCHAR(500) NULL', 'SELECT ''order_items.customerNote déjà présente''');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

SET @s = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'favor_db1' AND TABLE_NAME = 'sub_order_items' AND COLUMN_NAME = 'customerNote') = 0,
  'ALTER TABLE `favor_db1`.`sub_order_items` ADD COLUMN `customerNote` VARCHAR(500) NULL', 'SELECT ''sub_order_items.customerNote déjà présente''');
PREPARE st FROM @s; EXECUTE st; DEALLOCATE PREPARE st;

-- ---------- 2. Programmes de repas ----------
CREATE TABLE IF NOT EXISTS `favor_db1`.`meal_plans` (
  `id` VARCHAR(36) NOT NULL,
  `userId` VARCHAR(36) NOT NULL,
  `title` VARCHAR(120) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  `repeatWeekly` TINYINT(1) NOT NULL DEFAULT 0,
  `addressUserId` VARCHAR(36) NOT NULL,
  `lang` VARCHAR(5) NOT NULL DEFAULT 'fr',
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_meal_plans_user` (`userId`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `favor_db1`.`meal_plan_days` (
  `id` VARCHAR(36) NOT NULL,
  `mealPlanId` VARCHAR(36) NOT NULL,
  `userId` VARCHAR(36) NOT NULL,
  `seriesId` VARCHAR(36) NOT NULL,
  `date` VARCHAR(10) NOT NULL,
  `mealTime` VARCHAR(5) NOT NULL,
  `companyId` VARCHAR(36) NOT NULL,
  `items` JSON NOT NULL,
  `customerNote` VARCHAR(500) NULL,
  `addressUserId` VARCHAR(36) NULL,
  `baseItems` JSON NOT NULL,
  `baseNote` VARCHAR(500) NULL,
  `baseMealTime` VARCHAR(5) NOT NULL,
  `baseCompanyId` VARCHAR(36) NOT NULL,
  `repeatEnabled` TINYINT(1) NOT NULL DEFAULT 1,
  `status` VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
  `notifyAt` DATETIME(6) NOT NULL,
  `deadlineAt` DATETIME(6) NOT NULL,
  `notifiedAt` DATETIME(6) NULL,
  `remindedAt` DATETIME(6) NULL,
  `respondedAt` DATETIME(6) NULL,
  `orderId` VARCHAR(36) NULL,
  `estimatedTotal` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `currency` VARCHAR(3) NOT NULL DEFAULT 'USD',
  `failureReason` VARCHAR(500) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_meal_plan_day` (`mealPlanId`, `date`, `mealTime`),
  KEY `idx_meal_plan_days_due` (`status`, `notifyAt`),
  KEY `idx_meal_plan_days_deadline` (`status`, `deadlineAt`),
  KEY `idx_meal_plan_days_series` (`seriesId`, `date`),
  KEY `idx_meal_plan_days_company` (`companyId`, `date`),
  CONSTRAINT `fk_meal_plan_days_plan` FOREIGN KEY (`mealPlanId`) REFERENCES `favor_db1`.`meal_plans` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Contrôle ----------
SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'favor_db1' AND COLUMN_NAME = 'customerNote'
  AND TABLE_NAME IN ('orders', 'order_items', 'sub_order_items');
SELECT TABLE_NAME FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'favor_db1' AND TABLE_NAME IN ('meal_plans', 'meal_plan_days');
