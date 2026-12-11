-- 📲 Table de configuration ADMIN des templates WhatsApp
CREATE TABLE IF NOT EXISTS `whatsapp_templates` (
  `id` CHAR(36) NOT NULL,
  `eventKey` VARCHAR(100) NOT NULL,
  `label` VARCHAR(150) NULL,
  `templateName` VARCHAR(150) NOT NULL,
  `languageCode` VARCHAR(10) NOT NULL DEFAULT 'fr',
  `paramsCount` INT NOT NULL DEFAULT 0,
  `hasButton` TINYINT(1) NOT NULL DEFAULT 0,
  `buttonParamIndex` INT NOT NULL DEFAULT 0,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wa_event_key` (`eventKey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Mapping par défaut (modifiable ensuite depuis l'admin). Ré-exécutable sans doublon.
INSERT INTO `whatsapp_templates`
  (`id`,`eventKey`,`label`,`templateName`,`languageCode`,`paramsCount`,`hasButton`,`buttonParamIndex`,`enabled`)
VALUES
  (UUID(),'OTP','Code OTP','otp_code','fr',2,1,0,1),
  (UUID(),'WELCOME','Bienvenue','welcome_user','fr',1,0,0,1),
  (UUID(),'ORDER_CREATED','Commande créée','order_created','fr',2,0,0,1),
  (UUID(),'ORDER_STATUS','Statut commande','order_status','fr',2,0,0,1),
  (UUID(),'PAYMENT_SUCCESS','Paiement réussi','payment_success','fr',2,0,0,1),
  (UUID(),'PAYMENT_FAILED','Paiement échoué','payment_failed','fr',1,0,0,1),
  (UUID(),'SHIPMENT_CREATED','Colis créé','shipment_created','fr',2,0,0,1),
  (UUID(),'SHIPMENT_STATUS','Statut colis','shipment_status','fr',2,0,0,1),
  (UUID(),'DELIVERY_UPDATE','Livraison','delivery_update','fr',2,0,0,1),
  (UUID(),'WAYBILL_RELEASED','LTA disponibilisée','waybill_released','fr',1,0,0,1),
  (UUID(),'RIDE_NEW','Nouvelle course','ride_new','fr',1,0,0,1),
  (UUID(),'RIDE_ACCEPTED','Course acceptée','ride_accepted','fr',1,0,0,1),
  (UUID(),'RESERVATION_CREATED','Réservation','reservation_created','fr',2,0,0,1),
  (UUID(),'TRIP_REMINDER','Rappel voyage','trip_reminder','fr',2,0,0,1),
  (UUID(),'PROMOTION','Promotion','promotion','fr',1,0,0,1),
  (UUID(),'NEWSLETTER','Newsletter','newsletter','fr',1,0,0,1)
ON DUPLICATE KEY UPDATE `eventKey` = `eventKey`;
