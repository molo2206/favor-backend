-- Couleur de fond de la facture : création de la colonne avec défaut #0118d8
ALTER TABLE `invoice_configuration`
  ADD COLUMN `bgColor` VARCHAR(20) NULL DEFAULT '#0118d8' COMMENT 'Couleur de fond de la facture';

-- Remplir les enregistrements existants
UPDATE `invoice_configuration`
   SET `bgColor` = '#0118d8'
 WHERE `bgColor` IS NULL OR `bgColor` = '';
