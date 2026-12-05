-- =====================================================================
-- Filtrage par branche — TOUTES les tables back-office.
--   - branches.isMain (branche principale voit tout)
--   - user_has_company.isCrossBranch (utilisateur transversal)
--   - processingBranchId (estampillé auto) sur chaque table SANS branchId
--     (les tables qui ont déjà branchId utilisent cette colonne, rien à ajouter)
-- Rejouable sans erreur.
-- =====================================================================

-- Flags de base
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='branches' AND COLUMN_NAME='isMain')=0,
  'ALTER TABLE `branches` ADD COLUMN `isMain` TINYINT(1) NOT NULL DEFAULT 0','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_has_company' AND COLUMN_NAME='isCrossBranch')=0,
  'ALTER TABLE `user_has_company` ADD COLUMN `isCrossBranch` TINYINT(1) NOT NULL DEFAULT 0','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_asset_assignments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments')=1,
  'ALTER TABLE `bo_asset_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments' AND INDEX_NAME='idx_bo_asset_assignments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_asset_assignments` ADD INDEX `idx_bo_asset_assignments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_asset_categories
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories')=1,
  'ALTER TABLE `bo_asset_categories` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories' AND INDEX_NAME='idx_bo_asset_categories_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_asset_categories` ADD INDEX `idx_bo_asset_categories_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_asset_movements
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements')=1,
  'ALTER TABLE `bo_asset_movements` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements' AND INDEX_NAME='idx_bo_asset_movements_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_asset_movements` ADD INDEX `idx_bo_asset_movements_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_approval_rules
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules')=1,
  'ALTER TABLE `bo_cash_approval_rules` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules' AND INDEX_NAME='idx_bo_cash_approval_rules_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_approval_rules` ADD INDEX `idx_bo_cash_approval_rules_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_approvals
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals')=1,
  'ALTER TABLE `bo_cash_approvals` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals' AND INDEX_NAME='idx_bo_cash_approvals_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_approvals` ADD INDEX `idx_bo_cash_approvals_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_categories
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories')=1,
  'ALTER TABLE `bo_cash_categories` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories' AND INDEX_NAME='idx_bo_cash_categories_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_categories` ADD INDEX `idx_bo_cash_categories_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_closings
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings')=1,
  'ALTER TABLE `bo_cash_closings` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings' AND INDEX_NAME='idx_bo_cash_closings_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_closings` ADD INDEX `idx_bo_cash_closings_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_forecasts
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts')=1,
  'ALTER TABLE `bo_cash_forecasts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts' AND INDEX_NAME='idx_bo_cash_forecasts_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_forecasts` ADD INDEX `idx_bo_cash_forecasts_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_cash_transfers
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers')=1,
  'ALTER TABLE `bo_cash_transfers` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers' AND INDEX_NAME='idx_bo_cash_transfers_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_cash_transfers` ADD INDEX `idx_bo_cash_transfers_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_chat_attachments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments')=1,
  'ALTER TABLE `bo_chat_attachments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments' AND INDEX_NAME='idx_bo_chat_attachments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_chat_attachments` ADD INDEX `idx_bo_chat_attachments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_chat_conversations
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations')=1,
  'ALTER TABLE `bo_chat_conversations` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations' AND INDEX_NAME='idx_bo_chat_conversations_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_chat_conversations` ADD INDEX `idx_bo_chat_conversations_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_chat_messages
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages')=1,
  'ALTER TABLE `bo_chat_messages` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages' AND INDEX_NAME='idx_bo_chat_messages_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_chat_messages` ADD INDEX `idx_bo_chat_messages_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_chat_participants
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants')=1,
  'ALTER TABLE `bo_chat_participants` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants' AND INDEX_NAME='idx_bo_chat_participants_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_chat_participants` ADD INDEX `idx_bo_chat_participants_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_chat_reactions
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions')=1,
  'ALTER TABLE `bo_chat_reactions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions' AND INDEX_NAME='idx_bo_chat_reactions_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_chat_reactions` ADD INDEX `idx_bo_chat_reactions_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_finance_members
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members')=1,
  'ALTER TABLE `bo_finance_members` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members' AND INDEX_NAME='idx_bo_finance_members_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_finance_members` ADD INDEX `idx_bo_finance_members_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_fleet_documents
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents')=1,
  'ALTER TABLE `bo_fleet_documents` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents' AND INDEX_NAME='idx_bo_fleet_documents_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_fleet_documents` ADD INDEX `idx_bo_fleet_documents_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_fleet_fuel_logs
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs')=1,
  'ALTER TABLE `bo_fleet_fuel_logs` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs' AND INDEX_NAME='idx_bo_fleet_fuel_logs_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_fleet_fuel_logs` ADD INDEX `idx_bo_fleet_fuel_logs_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_fleet_maintenances
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances')=1,
  'ALTER TABLE `bo_fleet_maintenances` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances' AND INDEX_NAME='idx_bo_fleet_maintenances_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_fleet_maintenances` ADD INDEX `idx_bo_fleet_maintenances_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_fleet_missions
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions')=1,
  'ALTER TABLE `bo_fleet_missions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions' AND INDEX_NAME='idx_bo_fleet_missions_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_fleet_missions` ADD INDEX `idx_bo_fleet_missions_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_logistics_managers
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers')=1,
  'ALTER TABLE `bo_logistics_managers` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers' AND INDEX_NAME='idx_bo_logistics_managers_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_logistics_managers` ADD INDEX `idx_bo_logistics_managers_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_material_request_items
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items')=1,
  'ALTER TABLE `bo_material_request_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items' AND INDEX_NAME='idx_bo_material_request_items_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_material_request_items` ADD INDEX `idx_bo_material_request_items_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_files
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files')=1,
  'ALTER TABLE `bo_media_files` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files' AND INDEX_NAME='idx_bo_media_files_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_files` ADD INDEX `idx_bo_media_files_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_payments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments')=1,
  'ALTER TABLE `bo_media_payments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments' AND INDEX_NAME='idx_bo_media_payments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_payments` ADD INDEX `idx_bo_media_payments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_project_events
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events')=1,
  'ALTER TABLE `bo_media_project_events` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events' AND INDEX_NAME='idx_bo_media_project_events_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_project_events` ADD INDEX `idx_bo_media_project_events_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_project_items
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items')=1,
  'ALTER TABLE `bo_media_project_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items' AND INDEX_NAME='idx_bo_media_project_items_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_project_items` ADD INDEX `idx_bo_media_project_items_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_projects
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects')=1,
  'ALTER TABLE `bo_media_projects` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects' AND INDEX_NAME='idx_bo_media_projects_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_projects` ADD INDEX `idx_bo_media_projects_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_publication_stats
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats')=1,
  'ALTER TABLE `bo_media_publication_stats` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats' AND INDEX_NAME='idx_bo_media_publication_stats_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_publication_stats` ADD INDEX `idx_bo_media_publication_stats_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_publications
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications')=1,
  'ALTER TABLE `bo_media_publications` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications' AND INDEX_NAME='idx_bo_media_publications_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_publications` ADD INDEX `idx_bo_media_publications_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_services
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services')=1,
  'ALTER TABLE `bo_media_services` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services' AND INDEX_NAME='idx_bo_media_services_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_services` ADD INDEX `idx_bo_media_services_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_session_crew
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew')=1,
  'ALTER TABLE `bo_media_session_crew` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew' AND INDEX_NAME='idx_bo_media_session_crew_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_session_crew` ADD INDEX `idx_bo_media_session_crew_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_session_equipment
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment')=1,
  'ALTER TABLE `bo_media_session_equipment` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment' AND INDEX_NAME='idx_bo_media_session_equipment_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_session_equipment` ADD INDEX `idx_bo_media_session_equipment_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_sessions
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions')=1,
  'ALTER TABLE `bo_media_sessions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions' AND INDEX_NAME='idx_bo_media_sessions_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_sessions` ADD INDEX `idx_bo_media_sessions_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_vendor_assignments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments')=1,
  'ALTER TABLE `bo_media_vendor_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments' AND INDEX_NAME='idx_bo_media_vendor_assignments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_vendor_assignments` ADD INDEX `idx_bo_media_vendor_assignments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_vendor_rates
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates')=1,
  'ALTER TABLE `bo_media_vendor_rates` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates' AND INDEX_NAME='idx_bo_media_vendor_rates_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_vendor_rates` ADD INDEX `idx_bo_media_vendor_rates_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_media_vendors
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors')=1,
  'ALTER TABLE `bo_media_vendors` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors' AND INDEX_NAME='idx_bo_media_vendors_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_media_vendors` ADD INDEX `idx_bo_media_vendors_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_need_requests
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests')=1,
  'ALTER TABLE `bo_need_requests` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests' AND INDEX_NAME='idx_bo_need_requests_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_need_requests` ADD INDEX `idx_bo_need_requests_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_need_rules
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules')=1,
  'ALTER TABLE `bo_need_rules` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules' AND INDEX_NAME='idx_bo_need_rules_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_need_rules` ADD INDEX `idx_bo_need_rules_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- bo_need_signatures
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures')=1,
  'ALTER TABLE `bo_need_signatures` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures' AND INDEX_NAME='idx_bo_need_signatures_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `bo_need_signatures` ADD INDEX `idx_bo_need_signatures_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- census_followups
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups')=1,
  'ALTER TABLE `census_followups` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups' AND INDEX_NAME='idx_census_followups_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `census_followups` ADD INDEX `idx_census_followups_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- commercial_activities
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities')=1,
  'ALTER TABLE `commercial_activities` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities' AND INDEX_NAME='idx_commercial_activities_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `commercial_activities` ADD INDEX `idx_commercial_activities_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- commissions
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions')=1,
  'ALTER TABLE `commissions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions' AND INDEX_NAME='idx_commissions_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `commissions` ADD INDEX `idx_commissions_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- complaints
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints')=1,
  'ALTER TABLE `complaints` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints' AND INDEX_NAME='idx_complaints_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `complaints` ADD INDEX `idx_complaints_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- contracts
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts')=1,
  'ALTER TABLE `contracts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts' AND INDEX_NAME='idx_contracts_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `contracts` ADD INDEX `idx_contracts_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_attendance
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance')=1,
  'ALTER TABLE `hr_attendance` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance' AND INDEX_NAME='idx_hr_attendance_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_attendance` ADD INDEX `idx_hr_attendance_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_departments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments')=1,
  'ALTER TABLE `hr_departments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments' AND INDEX_NAME='idx_hr_departments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_departments` ADD INDEX `idx_hr_departments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_employee_documents
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents')=1,
  'ALTER TABLE `hr_employee_documents` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents' AND INDEX_NAME='idx_hr_employee_documents_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_employee_documents` ADD INDEX `idx_hr_employee_documents_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_employee_payroll_items
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items')=1,
  'ALTER TABLE `hr_employee_payroll_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items' AND INDEX_NAME='idx_hr_employee_payroll_items_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_employee_payroll_items` ADD INDEX `idx_hr_employee_payroll_items_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_employee_signatures
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures')=1,
  'ALTER TABLE `hr_employee_signatures` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures' AND INDEX_NAME='idx_hr_employee_signatures_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_employee_signatures` ADD INDEX `idx_hr_employee_signatures_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_leaves
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves')=1,
  'ALTER TABLE `hr_leaves` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves' AND INDEX_NAME='idx_hr_leaves_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_leaves` ADD INDEX `idx_hr_leaves_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_payroll_items
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items')=1,
  'ALTER TABLE `hr_payroll_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items' AND INDEX_NAME='idx_hr_payroll_items_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_payroll_items` ADD INDEX `idx_hr_payroll_items_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_payslip_lines
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines')=1,
  'ALTER TABLE `hr_payslip_lines` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines' AND INDEX_NAME='idx_hr_payslip_lines_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_payslip_lines` ADD INDEX `idx_hr_payslip_lines_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_payslips
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips')=1,
  'ALTER TABLE `hr_payslips` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips' AND INDEX_NAME='idx_hr_payslips_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_payslips` ADD INDEX `idx_hr_payslips_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- hr_positions
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions')=1,
  'ALTER TABLE `hr_positions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions' AND INDEX_NAME='idx_hr_positions_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `hr_positions` ADD INDEX `idx_hr_positions_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- opportunities
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities')=1,
  'ALTER TABLE `opportunities` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities' AND INDEX_NAME='idx_opportunities_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `opportunities` ADD INDEX `idx_opportunities_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- prospect_assignments
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments')=1,
  'ALTER TABLE `prospect_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments' AND INDEX_NAME='idx_prospect_assignments_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `prospect_assignments` ADD INDEX `idx_prospect_assignments_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- prospect_history
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history')=1,
  'ALTER TABLE `prospect_history` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history' AND INDEX_NAME='idx_prospect_history_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `prospect_history` ADD INDEX `idx_prospect_history_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- quotation_items
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items')=1,
  'ALTER TABLE `quotation_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items' AND INDEX_NAME='idx_quotation_items_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `quotation_items` ADD INDEX `idx_quotation_items_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- quotations
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations')=1,
  'ALTER TABLE `quotations` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations' AND INDEX_NAME='idx_quotations_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `quotations` ADD INDEX `idx_quotations_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- service_client_contacts
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts')=1,
  'ALTER TABLE `service_client_contacts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts' AND INDEX_NAME='idx_service_client_contacts_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `service_client_contacts` ADD INDEX `idx_service_client_contacts_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- service_client_objectives
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives')=1,
  'ALTER TABLE `service_client_objectives` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives' AND INDEX_NAME='idx_service_client_objectives_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `service_client_objectives` ADD INDEX `idx_service_client_objectives_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- sla
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla')=1,
  'ALTER TABLE `sla` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla' AND INDEX_NAME='idx_sla_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `sla` ADD INDEX `idx_sla_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- tickets
SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='processingBranchId')=0 AND (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets')=1,
  'ALTER TABLE `tickets` ADD COLUMN `processingBranchId` VARCHAR(36) NULL','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND INDEX_NAME='idx_tickets_pbranch')=0 AND (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='processingBranchId')=1,
  'ALTER TABLE `tickets` ADD INDEX `idx_tickets_pbranch` (`processingBranchId`)','SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Marquer les branches principales
UPDATE `branches` SET `isMain` = 1 WHERE `name` LIKE '%principale%';
