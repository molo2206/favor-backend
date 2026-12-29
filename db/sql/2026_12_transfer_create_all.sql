-- =====================================================================
-- 💱 Création complète module TRANSFERT + INVESTISSEURS (avec contraintes)
--    Aligné sur les entités : currency, pas de supplierCompanyId,
--    frais de fonctionnement porté par l'OPÉRATION.
-- =====================================================================

-- ---------- Investisseurs ----------
CREATE TABLE IF NOT EXISTS `investors` (
  `id` CHAR(36) NOT NULL,
  `clientId` CHAR(36) NULL,
  `name` VARCHAR(180) NOT NULL,
  `phone` VARCHAR(40) NULL,
  `email` VARCHAR(180) NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `type` ENUM('EXTERNE','PLATEFORME') NOT NULL DEFAULT 'EXTERNE',
  `capital` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `totalInvested` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `totalPaidOut` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `balance` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_investors_branch` (`branchId`),
  KEY `idx_investors_company` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Lignes de transfert (Pays A -> Pays B) ----------
CREATE TABLE IF NOT EXISTS `investor_transfer_lines` (
  `id` CHAR(36) NOT NULL,
  `investorId` CHAR(36) NOT NULL,
  `countryFrom` VARCHAR(120) NOT NULL,
  `countryTo` VARCHAR(120) NOT NULL,
  `amount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `gainPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `platformPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `label` VARCHAR(180) NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_investor_lines_investor` (`investorId`),
  CONSTRAINT `fk_line_investor`
    FOREIGN KEY (`investorId`) REFERENCES `investors` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Opérations ----------
CREATE TABLE IF NOT EXISTS `transfer_operations` (
  `id` CHAR(36) NOT NULL,
  `reference` VARCHAR(40) NOT NULL,
  `title` VARCHAR(180) NULL,
  `clientId` CHAR(36) NULL,
  `countryFrom` VARCHAR(120) NULL,
  `countryTo` VARCHAR(120) NULL,
  `clientAmount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `operatingFee` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `destinationCountry` VARCHAR(120) NULL,
  `beneficiaryName` VARCHAR(180) NULL,
  `baseCurrency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `destinationCurrency` VARCHAR(10) NULL,
  `exchangeRate` DECIMAL(16,6) NULL,
  `capitalTotal` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `expectedGain` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `grossGain` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `platformFixedFee` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `distributableGain` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `platformGainPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `platformShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('BROUILLON','FINANCE','EN_COURS','CLOTURE','DISTRIBUE','REGLE','ANNULE') NOT NULL DEFAULT 'BROUILLON',
  `operationDate` DATE NULL,
  `closeDate` DATE NULL,
  `settlementDate` DATE NULL,
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `agentId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_transfer_op_ref` (`reference`),
  KEY `idx_transfer_ops_branch` (`branchId`),
  KEY `idx_transfer_ops_company` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Investisseurs rattachés à une opération ----------
CREATE TABLE IF NOT EXISTS `operation_investors` (
  `id` CHAR(36) NOT NULL,
  `operationId` CHAR(36) NOT NULL,
  `investorId` CHAR(36) NOT NULL,
  `lineId` CHAR(36) NULL,
  `clientPart` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `gainPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `platformPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `grossGain` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `platformShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `investorShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `payout` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `paidOut` TINYINT(1) NOT NULL DEFAULT 0,
  `paidAt` DATETIME NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_op_inv_operation` (`operationId`),
  KEY `idx_op_inv_investor` (`investorId`),
  CONSTRAINT `fk_opinv_operation`
    FOREIGN KEY (`operationId`) REFERENCES `transfer_operations` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_opinv_investor`
    FOREIGN KEY (`investorId`) REFERENCES `investors` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Grand livre (trésorerie) ----------
CREATE TABLE IF NOT EXISTS `transfer_ledger` (
  `id` CHAR(36) NOT NULL,
  `operationId` CHAR(36) NOT NULL,
  `type` ENUM('APPORT','GAIN','PAYOUT_INVESTISSEUR','FRAIS_PLATEFORME','AUTRE') NOT NULL,
  `investorId` CHAR(36) NULL,
  `amount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `method` ENUM('CASH','MOBILE_MONEY','FPAY','BANK','MANUAL') NULL,
  `reference` VARCHAR(180) NULL,
  `occurredAt` DATETIME NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ledger_operation` (`operationId`),
  KEY `idx_ledger_investor` (`investorId`),
  CONSTRAINT `fk_ledger_operation`
    FOREIGN KEY (`operationId`) REFERENCES `transfer_operations` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_ledger_investor`
    FOREIGN KEY (`investorId`) REFERENCES `investors` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Ressource de permission MONEY_TRANSFER ----------
INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`)
SELECT UUID(),'MONEY_TRANSFER','Transferts d''argent','Transferts d''argent',1,0
WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='MONEY_TRANSFER');

-- =====================================================================
-- 🔗 Contraintes EXTERNES (optionnelles)
--    À lancer SEULEMENT si les tables `company` et `branches` ont une
--    clé `id` de MÊME type + MÊME collation (CHAR(36)/VARCHAR(36)).
--    En cas d'erreur #1215 / #3780 (type/collation), ignore ce bloc.
-- =====================================================================
-- ALTER TABLE `investors`
--   ADD CONSTRAINT `fk_investor_company` FOREIGN KEY (`companyId`) REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
--   ADD CONSTRAINT `fk_investor_branch`  FOREIGN KEY (`branchId`)  REFERENCES `branches` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
--
-- ALTER TABLE `transfer_operations`
--   ADD CONSTRAINT `fk_op_company` FOREIGN KEY (`companyId`) REFERENCES `company` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
--   ADD CONSTRAINT `fk_op_branch`  FOREIGN KEY (`branchId`)  REFERENCES `branches` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
