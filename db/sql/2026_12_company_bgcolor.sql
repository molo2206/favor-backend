-- Couleur de l'entreprise : création de la colonne avec défaut #0118d8
ALTER TABLE `company`
  ADD COLUMN `bgColor` VARCHAR(20) NULL DEFAULT '#0118d8' COMMENT 'Couleur de l''entreprise';

-- Remplir les entreprises existantes
UPDATE `company`
   SET `bgColor` = '#0118d8'
 WHERE `bgColor` IS NULL OR `bgColor` = '';
