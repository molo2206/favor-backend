-- 📈 Billetterie : ajout du gain en pourcentage sur le fournisseur
-- Table de l'entité TicketSupplier : ticket_suppliers
ALTER TABLE `ticket_suppliers`
  ADD COLUMN `gainPercent` DECIMAL(6,2) NOT NULL DEFAULT 0 COMMENT 'Gain en pourcentage du fournisseur';
