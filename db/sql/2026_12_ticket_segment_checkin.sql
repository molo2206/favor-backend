-- 🕑 Billetterie : date et heure d'enregistrement (check-in) avant le vol, par trajet
ALTER TABLE `ticket_segments`
  ADD COLUMN `checkinAt` DATETIME NULL COMMENT 'Date et heure d''enregistrement (check-in) avant le vol' AFTER `destination`;
