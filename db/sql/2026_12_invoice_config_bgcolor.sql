-- Couleur de fond de la facture (paramètre de facture)
ALTER TABLE `invoice_configuration`
  ADD COLUMN `bgColor` VARCHAR(20) NULL COMMENT 'Couleur de fond de la facture (ex. #0A3D62)';
