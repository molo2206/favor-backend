-- =====================================================================
-- Filtrage par branche : colonne processingBranchId sur TOUTES les tables back-office.
-- Estampillée automatiquement a l insertion (BranchStampSubscriber) + sert au filtrage.
-- Rejouable sans erreur.
-- =====================================================================

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_asset_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_assignments' AND INDEX_NAME='idx_bo_asset_assignments_proc_branch')=0,
  'ALTER TABLE `bo_asset_assignments` ADD INDEX `idx_bo_asset_assignments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_asset_categories` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_categories' AND INDEX_NAME='idx_bo_asset_categories_proc_branch')=0,
  'ALTER TABLE `bo_asset_categories` ADD INDEX `idx_bo_asset_categories_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_asset_movements` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_asset_movements' AND INDEX_NAME='idx_bo_asset_movements_proc_branch')=0,
  'ALTER TABLE `bo_asset_movements` ADD INDEX `idx_bo_asset_movements_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_assets' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_assets` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_assets' AND INDEX_NAME='idx_bo_assets_proc_branch')=0,
  'ALTER TABLE `bo_assets` ADD INDEX `idx_bo_assets_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_accounts' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_accounts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_accounts' AND INDEX_NAME='idx_bo_cash_accounts_proc_branch')=0,
  'ALTER TABLE `bo_cash_accounts` ADD INDEX `idx_bo_cash_accounts_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_approval_rules` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approval_rules' AND INDEX_NAME='idx_bo_cash_approval_rules_proc_branch')=0,
  'ALTER TABLE `bo_cash_approval_rules` ADD INDEX `idx_bo_cash_approval_rules_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_approvals` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_approvals' AND INDEX_NAME='idx_bo_cash_approvals_proc_branch')=0,
  'ALTER TABLE `bo_cash_approvals` ADD INDEX `idx_bo_cash_approvals_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_categories` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_categories' AND INDEX_NAME='idx_bo_cash_categories_proc_branch')=0,
  'ALTER TABLE `bo_cash_categories` ADD INDEX `idx_bo_cash_categories_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_closings` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_closings' AND INDEX_NAME='idx_bo_cash_closings_proc_branch')=0,
  'ALTER TABLE `bo_cash_closings` ADD INDEX `idx_bo_cash_closings_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_forecasts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_forecasts' AND INDEX_NAME='idx_bo_cash_forecasts_proc_branch')=0,
  'ALTER TABLE `bo_cash_forecasts` ADD INDEX `idx_bo_cash_forecasts_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transactions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_transactions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transactions' AND INDEX_NAME='idx_bo_cash_transactions_proc_branch')=0,
  'ALTER TABLE `bo_cash_transactions` ADD INDEX `idx_bo_cash_transactions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_cash_transfers` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_cash_transfers' AND INDEX_NAME='idx_bo_cash_transfers_proc_branch')=0,
  'ALTER TABLE `bo_cash_transfers` ADD INDEX `idx_bo_cash_transfers_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_chat_attachments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_attachments' AND INDEX_NAME='idx_bo_chat_attachments_proc_branch')=0,
  'ALTER TABLE `bo_chat_attachments` ADD INDEX `idx_bo_chat_attachments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_chat_conversations` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_conversations' AND INDEX_NAME='idx_bo_chat_conversations_proc_branch')=0,
  'ALTER TABLE `bo_chat_conversations` ADD INDEX `idx_bo_chat_conversations_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_chat_messages` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_messages' AND INDEX_NAME='idx_bo_chat_messages_proc_branch')=0,
  'ALTER TABLE `bo_chat_messages` ADD INDEX `idx_bo_chat_messages_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_chat_participants` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_participants' AND INDEX_NAME='idx_bo_chat_participants_proc_branch')=0,
  'ALTER TABLE `bo_chat_participants` ADD INDEX `idx_bo_chat_participants_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_chat_reactions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_chat_reactions' AND INDEX_NAME='idx_bo_chat_reactions_proc_branch')=0,
  'ALTER TABLE `bo_chat_reactions` ADD INDEX `idx_bo_chat_reactions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_finance_members` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_finance_members' AND INDEX_NAME='idx_bo_finance_members_proc_branch')=0,
  'ALTER TABLE `bo_finance_members` ADD INDEX `idx_bo_finance_members_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_fleet_documents` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_documents' AND INDEX_NAME='idx_bo_fleet_documents_proc_branch')=0,
  'ALTER TABLE `bo_fleet_documents` ADD INDEX `idx_bo_fleet_documents_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_fleet_fuel_logs` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_fuel_logs' AND INDEX_NAME='idx_bo_fleet_fuel_logs_proc_branch')=0,
  'ALTER TABLE `bo_fleet_fuel_logs` ADD INDEX `idx_bo_fleet_fuel_logs_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_fleet_maintenances` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_maintenances' AND INDEX_NAME='idx_bo_fleet_maintenances_proc_branch')=0,
  'ALTER TABLE `bo_fleet_maintenances` ADD INDEX `idx_bo_fleet_maintenances_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_fleet_missions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_missions' AND INDEX_NAME='idx_bo_fleet_missions_proc_branch')=0,
  'ALTER TABLE `bo_fleet_missions` ADD INDEX `idx_bo_fleet_missions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_vehicles' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_fleet_vehicles` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_fleet_vehicles' AND INDEX_NAME='idx_bo_fleet_vehicles_proc_branch')=0,
  'ALTER TABLE `bo_fleet_vehicles` ADD INDEX `idx_bo_fleet_vehicles_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_logistics_managers` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_logistics_managers' AND INDEX_NAME='idx_bo_logistics_managers_proc_branch')=0,
  'ALTER TABLE `bo_logistics_managers` ADD INDEX `idx_bo_logistics_managers_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_material_request_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_request_items' AND INDEX_NAME='idx_bo_material_request_items_proc_branch')=0,
  'ALTER TABLE `bo_material_request_items` ADD INDEX `idx_bo_material_request_items_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_requests' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_material_requests` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_material_requests' AND INDEX_NAME='idx_bo_material_requests_proc_branch')=0,
  'ALTER TABLE `bo_material_requests` ADD INDEX `idx_bo_material_requests_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_files` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_files' AND INDEX_NAME='idx_bo_media_files_proc_branch')=0,
  'ALTER TABLE `bo_media_files` ADD INDEX `idx_bo_media_files_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_payments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_payments' AND INDEX_NAME='idx_bo_media_payments_proc_branch')=0,
  'ALTER TABLE `bo_media_payments` ADD INDEX `idx_bo_media_payments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_project_events` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_events' AND INDEX_NAME='idx_bo_media_project_events_proc_branch')=0,
  'ALTER TABLE `bo_media_project_events` ADD INDEX `idx_bo_media_project_events_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_project_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_project_items' AND INDEX_NAME='idx_bo_media_project_items_proc_branch')=0,
  'ALTER TABLE `bo_media_project_items` ADD INDEX `idx_bo_media_project_items_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_projects` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_projects' AND INDEX_NAME='idx_bo_media_projects_proc_branch')=0,
  'ALTER TABLE `bo_media_projects` ADD INDEX `idx_bo_media_projects_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_publication_stats` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publication_stats' AND INDEX_NAME='idx_bo_media_publication_stats_proc_branch')=0,
  'ALTER TABLE `bo_media_publication_stats` ADD INDEX `idx_bo_media_publication_stats_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_publications` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_publications' AND INDEX_NAME='idx_bo_media_publications_proc_branch')=0,
  'ALTER TABLE `bo_media_publications` ADD INDEX `idx_bo_media_publications_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_services` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_services' AND INDEX_NAME='idx_bo_media_services_proc_branch')=0,
  'ALTER TABLE `bo_media_services` ADD INDEX `idx_bo_media_services_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_session_crew` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_crew' AND INDEX_NAME='idx_bo_media_session_crew_proc_branch')=0,
  'ALTER TABLE `bo_media_session_crew` ADD INDEX `idx_bo_media_session_crew_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_session_equipment` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_session_equipment' AND INDEX_NAME='idx_bo_media_session_equipment_proc_branch')=0,
  'ALTER TABLE `bo_media_session_equipment` ADD INDEX `idx_bo_media_session_equipment_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_sessions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_sessions' AND INDEX_NAME='idx_bo_media_sessions_proc_branch')=0,
  'ALTER TABLE `bo_media_sessions` ADD INDEX `idx_bo_media_sessions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_vendor_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_assignments' AND INDEX_NAME='idx_bo_media_vendor_assignments_proc_branch')=0,
  'ALTER TABLE `bo_media_vendor_assignments` ADD INDEX `idx_bo_media_vendor_assignments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_vendor_rates` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendor_rates' AND INDEX_NAME='idx_bo_media_vendor_rates_proc_branch')=0,
  'ALTER TABLE `bo_media_vendor_rates` ADD INDEX `idx_bo_media_vendor_rates_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_media_vendors` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_media_vendors' AND INDEX_NAME='idx_bo_media_vendors_proc_branch')=0,
  'ALTER TABLE `bo_media_vendors` ADD INDEX `idx_bo_media_vendors_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_need_requests` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_requests' AND INDEX_NAME='idx_bo_need_requests_proc_branch')=0,
  'ALTER TABLE `bo_need_requests` ADD INDEX `idx_bo_need_requests_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_need_rules` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_rules' AND INDEX_NAME='idx_bo_need_rules_proc_branch')=0,
  'ALTER TABLE `bo_need_rules` ADD INDEX `idx_bo_need_rules_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `bo_need_signatures` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bo_need_signatures' AND INDEX_NAME='idx_bo_need_signatures_proc_branch')=0,
  'ALTER TABLE `bo_need_signatures` ADD INDEX `idx_bo_need_signatures_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `census_followups` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_followups' AND INDEX_NAME='idx_census_followups_proc_branch')=0,
  'ALTER TABLE `census_followups` ADD INDEX `idx_census_followups_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_records' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `census_records` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='census_records' AND INDEX_NAME='idx_census_records_proc_branch')=0,
  'ALTER TABLE `census_records` ADD INDEX `idx_census_records_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `commercial_activities` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_activities' AND INDEX_NAME='idx_commercial_activities_proc_branch')=0,
  'ALTER TABLE `commercial_activities` ADD INDEX `idx_commercial_activities_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_customers' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `commercial_customers` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commercial_customers' AND INDEX_NAME='idx_commercial_customers_proc_branch')=0,
  'ALTER TABLE `commercial_customers` ADD INDEX `idx_commercial_customers_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `commissions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='commissions' AND INDEX_NAME='idx_commissions_proc_branch')=0,
  'ALTER TABLE `commissions` ADD INDEX `idx_commissions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `complaints` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='complaints' AND INDEX_NAME='idx_complaints_proc_branch')=0,
  'ALTER TABLE `complaints` ADD INDEX `idx_complaints_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `contracts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='contracts' AND INDEX_NAME='idx_contracts_proc_branch')=0,
  'ALTER TABLE `contracts` ADD INDEX `idx_contracts_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_agent_payments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_agent_payments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_agent_payments' AND INDEX_NAME='idx_hr_agent_payments_proc_branch')=0,
  'ALTER TABLE `hr_agent_payments` ADD INDEX `idx_hr_agent_payments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_attendance` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_attendance' AND INDEX_NAME='idx_hr_attendance_proc_branch')=0,
  'ALTER TABLE `hr_attendance` ADD INDEX `idx_hr_attendance_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_departments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_departments' AND INDEX_NAME='idx_hr_departments_proc_branch')=0,
  'ALTER TABLE `hr_departments` ADD INDEX `idx_hr_departments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_employee_documents` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_documents' AND INDEX_NAME='idx_hr_employee_documents_proc_branch')=0,
  'ALTER TABLE `hr_employee_documents` ADD INDEX `idx_hr_employee_documents_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_employee_payroll_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_payroll_items' AND INDEX_NAME='idx_hr_employee_payroll_items_proc_branch')=0,
  'ALTER TABLE `hr_employee_payroll_items` ADD INDEX `idx_hr_employee_payroll_items_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_employee_signatures` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employee_signatures' AND INDEX_NAME='idx_hr_employee_signatures_proc_branch')=0,
  'ALTER TABLE `hr_employee_signatures` ADD INDEX `idx_hr_employee_signatures_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employees' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_employees` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_employees' AND INDEX_NAME='idx_hr_employees_proc_branch')=0,
  'ALTER TABLE `hr_employees` ADD INDEX `idx_hr_employees_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_leaves` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_leaves' AND INDEX_NAME='idx_hr_leaves_proc_branch')=0,
  'ALTER TABLE `hr_leaves` ADD INDEX `idx_hr_leaves_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_payroll_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_items' AND INDEX_NAME='idx_hr_payroll_items_proc_branch')=0,
  'ALTER TABLE `hr_payroll_items` ADD INDEX `idx_hr_payroll_items_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_runs' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_payroll_runs` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payroll_runs' AND INDEX_NAME='idx_hr_payroll_runs_proc_branch')=0,
  'ALTER TABLE `hr_payroll_runs` ADD INDEX `idx_hr_payroll_runs_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_payslip_lines` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslip_lines' AND INDEX_NAME='idx_hr_payslip_lines_proc_branch')=0,
  'ALTER TABLE `hr_payslip_lines` ADD INDEX `idx_hr_payslip_lines_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_payslips` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_payslips' AND INDEX_NAME='idx_hr_payslips_proc_branch')=0,
  'ALTER TABLE `hr_payslips` ADD INDEX `idx_hr_payslips_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `hr_positions` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='hr_positions' AND INDEX_NAME='idx_hr_positions_proc_branch')=0,
  'ALTER TABLE `hr_positions` ADD INDEX `idx_hr_positions_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `opportunities` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='opportunities' AND INDEX_NAME='idx_opportunities_proc_branch')=0,
  'ALTER TABLE `opportunities` ADD INDEX `idx_opportunities_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `prospect_assignments` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_assignments' AND INDEX_NAME='idx_prospect_assignments_proc_branch')=0,
  'ALTER TABLE `prospect_assignments` ADD INDEX `idx_prospect_assignments_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `prospect_history` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospect_history' AND INDEX_NAME='idx_prospect_history_proc_branch')=0,
  'ALTER TABLE `prospect_history` ADD INDEX `idx_prospect_history_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospects' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `prospects` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='prospects' AND INDEX_NAME='idx_prospects_proc_branch')=0,
  'ALTER TABLE `prospects` ADD INDEX `idx_prospects_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `quotation_items` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotation_items' AND INDEX_NAME='idx_quotation_items_proc_branch')=0,
  'ALTER TABLE `quotation_items` ADD INDEX `idx_quotation_items_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `quotations` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotations' AND INDEX_NAME='idx_quotations_proc_branch')=0,
  'ALTER TABLE `quotations` ADD INDEX `idx_quotations_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `service_client_contacts` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_contacts' AND INDEX_NAME='idx_service_client_contacts_proc_branch')=0,
  'ALTER TABLE `service_client_contacts` ADD INDEX `idx_service_client_contacts_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `service_client_objectives` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='service_client_objectives' AND INDEX_NAME='idx_service_client_objectives_proc_branch')=0,
  'ALTER TABLE `service_client_objectives` ADD INDEX `idx_service_client_objectives_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `sla` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='sla' AND INDEX_NAME='idx_sla_proc_branch')=0,
  'ALTER TABLE `sla` ADD INDEX `idx_sla_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND COLUMN_NAME='processingBranchId')=0,
  'ALTER TABLE `tickets` ADD COLUMN `processingBranchId` VARCHAR(36) NULL', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @sql := IF((SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tickets' AND INDEX_NAME='idx_tickets_proc_branch')=0,
  'ALTER TABLE `tickets` ADD INDEX `idx_tickets_proc_branch` (`processingBranchId`)', 'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
