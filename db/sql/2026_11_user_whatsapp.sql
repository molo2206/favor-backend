-- 📲 Réglage utilisateur : réception des messages par WhatsApp (activé par défaut)
ALTER TABLE `users`
  ADD COLUMN `whatsappEnabled` TINYINT(1) NOT NULL DEFAULT 1;
