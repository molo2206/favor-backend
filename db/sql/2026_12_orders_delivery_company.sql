-- Commandes : entreprise de livraison choisie par le client (agence logistique).
-- Pour les commandes SHOP, l'agence LOGISTIC_AGENCY sélectionnée pourra retrouver
-- et traiter la livraison. Colonne nullable (compatible avec les commandes existantes).

ALTER TABLE `orders`
  ADD COLUMN `deliveryCompanyId` VARCHAR(36) NULL AFTER `type`;

-- Index pour les recherches par agence de livraison (feed de l'agence)
ALTER TABLE `orders`
  ADD INDEX `FK_orders_deliveryCompany` (`deliveryCompanyId`);

-- Clé étrangère vers l'entreprise (SET NULL si l'entreprise est supprimée)
ALTER TABLE `orders`
  ADD CONSTRAINT `FK_orders_delivery_company`
  FOREIGN KEY (`deliveryCompanyId`) REFERENCES `company` (`id`)
  ON DELETE SET NULL ON UPDATE CASCADE;
