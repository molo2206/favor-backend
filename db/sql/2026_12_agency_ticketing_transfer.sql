-- =====================================================================
-- 🏢 AGENCE : Billetterie aérienne + Transfert d'argent (investissement)
--    + Clients/Prospects DÉDIÉS (séparés de commercial_customers/prospects)
--    Toutes les tables sont rattachées à une branche (branchId) + audit.
-- =====================================================================
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- 👥 Clients & Prospects dédiés (domaine agence)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `agency_clients` (
  `id` CHAR(36) NOT NULL,
  `reference` VARCHAR(40) NULL,
  `fullName` VARCHAR(180) NOT NULL,
  `type` ENUM('PARTICULIER','ENTREPRISE') NOT NULL DEFAULT 'PARTICULIER',
  `phone` VARCHAR(40) NULL,
  `email` VARCHAR(180) NULL,
  `companyName` VARCHAR(180) NULL,
  `taxId` VARCHAR(80) NULL,
  `country` VARCHAR(120) NULL,
  `city` VARCHAR(120) NULL,
  `address` VARCHAR(255) NULL,
  `passportNo` VARCHAR(60) NULL,
  `interest` ENUM('BILLETTERIE','TRANSFERT','LES_DEUX') NOT NULL DEFAULT 'LES_DEUX',
  `totalSpent` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_agency_clients_branch` (`branchId`),
  KEY `idx_agency_clients_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `agency_prospects` (
  `id` CHAR(36) NOT NULL,
  `reference` VARCHAR(40) NULL,
  `fullName` VARCHAR(180) NOT NULL,
  `phone` VARCHAR(40) NULL,
  `email` VARCHAR(180) NULL,
  `source` VARCHAR(80) NULL,
  `interest` ENUM('BILLETTERIE','TRANSFERT','LES_DEUX') NOT NULL DEFAULT 'LES_DEUX',
  `status` ENUM('NOUVEAU','CONTACTE','INTERESSE','CONVERTI','PERDU') NOT NULL DEFAULT 'NOUVEAU',
  `assignedToId` CHAR(36) NULL,
  `nextActionAt` DATETIME NULL,
  `lostReason` VARCHAR(255) NULL,
  `convertedClientId` CHAR(36) NULL,
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_agency_prospects_branch` (`branchId`),
  KEY `idx_agency_prospects_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- ✈️ Billetterie
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `ticket_suppliers` (
  `id` CHAR(36) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `type` ENUM('AIRLINE','CONSOLIDATOR','AGENCY','GDS','AUTRE') NOT NULL DEFAULT 'AGENCY',
  `phone` VARCHAR(40) NULL,
  `email` VARCHAR(180) NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `balanceDue` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_suppliers_branch` (`branchId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticket_bookings` (
  `id` CHAR(36) NOT NULL,
  `reference` VARCHAR(40) NOT NULL,
  `clientId` CHAR(36) NULL,
  `clientName` VARCHAR(180) NULL,
  `clientPhone` VARCHAR(40) NULL,
  `tripType` ENUM('ONE_WAY','ROUND_TRIP','MULTI') NOT NULL DEFAULT 'ONE_WAY',
  `supplierId` CHAR(36) NULL,
  `supplierRef` VARCHAR(80) NULL,
  `pnr` VARCHAR(40) NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `totalPurchase` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `totalSale` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `fees` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `grossMargin` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `platformShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `agentShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `branchShare` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('DEVIS','CONFIRME','EMIS','PARTIEL','PAYE','ANNULE','REMBOURSE') NOT NULL DEFAULT 'DEVIS',
  `clientPaymentStatus` ENUM('IMPAYE','PARTIEL','PAYE') NOT NULL DEFAULT 'IMPAYE',
  `supplierPaymentStatus` ENUM('A_PAYER','PARTIEL','PAYE') NOT NULL DEFAULT 'A_PAYER',
  `amountPaidByClient` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `amountPaidToSupplier` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `issueDate` DATE NULL,
  `notes` TEXT NULL,
  `companyId` CHAR(36) NULL,
  `agentId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `deleted` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ticket_booking_ref` (`reference`),
  KEY `idx_ticket_bookings_branch` (`branchId`),
  KEY `idx_ticket_bookings_client` (`clientId`),
  KEY `idx_ticket_bookings_supplier` (`supplierId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticket_segments` (
  `id` CHAR(36) NOT NULL,
  `bookingId` CHAR(36) NOT NULL,
  `airline` VARCHAR(120) NULL,
  `flightNumber` VARCHAR(40) NULL,
  `origin` VARCHAR(120) NULL,
  `destination` VARCHAR(120) NULL,
  `departureAt` DATETIME NULL,
  `arrivalAt` DATETIME NULL,
  `cabinClass` VARCHAR(40) NULL,
  `baggage` VARCHAR(60) NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_segments_booking` (`bookingId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticket_passengers` (
  `id` CHAR(36) NOT NULL,
  `bookingId` CHAR(36) NOT NULL,
  `fullName` VARCHAR(180) NOT NULL,
  `paxType` ENUM('ADT','CHD','INF') NOT NULL DEFAULT 'ADT',
  `passportNo` VARCHAR(60) NULL,
  `ticketNumber` VARCHAR(60) NULL,
  `seat` VARCHAR(20) NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_passengers_booking` (`bookingId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticket_payments` (
  `id` CHAR(36) NOT NULL,
  `bookingId` CHAR(36) NOT NULL,
  `direction` ENUM('IN','OUT') NOT NULL,
  `method` ENUM('CASH','MOBILE_MONEY','FPAY','BANK','MANUAL') NOT NULL DEFAULT 'CASH',
  `amount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `reference` VARCHAR(80) NULL,
  `paidAt` DATETIME NULL,
  `agentId` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_payments_booking` (`bookingId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ticket_refunds` (
  `id` CHAR(36) NOT NULL,
  `bookingId` CHAR(36) NOT NULL,
  `reason` VARCHAR(255) NULL,
  `penaltyAmount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `refundToClient` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `refundFromSupplier` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `netResult` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `status` ENUM('DEMANDE','TRAITE','REJETE') NOT NULL DEFAULT 'DEMANDE',
  `processedById` CHAR(36) NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_ticket_refunds_booking` (`bookingId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- 💱 Transfert d'argent / Investissement
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `investors` (
  `id` CHAR(36) NOT NULL,
  `clientId` CHAR(36) NULL,                 -- lien optionnel vers agency_clients
  `name` VARCHAR(180) NOT NULL,
  `phone` VARCHAR(40) NULL,
  `email` VARCHAR(180) NULL,
  `type` ENUM('EXTERNE','PLATEFORME') NOT NULL DEFAULT 'EXTERNE',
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
  KEY `idx_investors_branch` (`branchId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `transfer_operations` (
  `id` CHAR(36) NOT NULL,
  `reference` VARCHAR(40) NOT NULL,
  `title` VARCHAR(180) NULL,
  `clientId` CHAR(36) NULL,                  -- donneur d'ordre (agency_clients)
  `destinationCountry` VARCHAR(120) NULL,
  `beneficiaryName` VARCHAR(180) NULL,
  `baseCurrency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `destinationCurrency` VARCHAR(10) NULL,
  `exchangeRate` DECIMAL(16,6) NULL,
  `capitalTotal` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `expectedGain` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `grossGain` DECIMAL(16,2) NOT NULL DEFAULT 0,   -- saisi manuellement (peut être négatif)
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
  KEY `idx_transfer_ops_branch` (`branchId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `operation_investors` (
  `id` CHAR(36) NOT NULL,
  `operationId` CHAR(36) NOT NULL,
  `investorId` CHAR(36) NOT NULL,
  `amountInvested` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `investorGainPercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `investorShare` DECIMAL(16,2) NOT NULL DEFAULT 0,   -- auto (peut être négatif en cas de perte)
  `payout` DECIMAL(16,2) NOT NULL DEFAULT 0,          -- capital + part (défaut avancé)
  `paidOut` TINYINT(1) NOT NULL DEFAULT 0,
  `paidAt` DATETIME NULL,
  `branchId` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_op_investors_op` (`operationId`),
  KEY `idx_op_investors_inv` (`investorId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `transfer_ledger` (
  `id` CHAR(36) NOT NULL,
  `operationId` CHAR(36) NOT NULL,
  `type` ENUM('APPORT','GAIN','PAYOUT_INVESTISSEUR','FRAIS_PLATEFORME','AUTRE') NOT NULL,
  `investorId` CHAR(36) NULL,
  `amount` DECIMAL(16,2) NOT NULL DEFAULT 0,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
  `method` ENUM('CASH','MOBILE_MONEY','FPAY','BANK','MANUAL') NULL,
  `reference` VARCHAR(80) NULL,
  `occurredAt` DATETIME NULL,
  `branchId` CHAR(36) NULL,
  `createdById` CHAR(36) NULL,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_transfer_ledger_op` (`operationId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- 🔐 Ressources de permissions (si la table resources existe)
-- ---------------------------------------------------------------------
INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`)
SELECT UUID(),'TICKETING','Billetterie aérienne','Billetterie aérienne',1,0
WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='TICKETING');
INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`)
SELECT UUID(),'MONEY_TRANSFER','Transferts d''argent','Transferts d''argent',1,0
WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='MONEY_TRANSFER');
INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`)
SELECT UUID(),'AGENCY_CLIENTS','Clients agence','Clients agence',1,0
WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='AGENCY_CLIENTS');
INSERT INTO `resources` (`id`,`name`,`label`,`description`,`status`,`deleted`)
SELECT UUID(),'AGENCY_PROSPECTS','Prospects agence','Prospects agence',1,0
WHERE NOT EXISTS (SELECT 1 FROM `resources` WHERE `name`='AGENCY_PROSPECTS');
