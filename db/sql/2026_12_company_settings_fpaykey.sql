-- Clé F-Pay propre à chaque entreprise (paramètres entreprise)
ALTER TABLE `company_settings`
  ADD COLUMN `fpayKey` VARCHAR(255) NULL COMMENT 'Clé F-Pay de l''entreprise';
