-- ⏱️ Estimation d'expédition : nombre de jours de livraison estimé sur un trajet.
-- À exécuter UNE FOIS sur la base (favor_db / favor_db1 selon la config).
ALTER TABLE `company_tariffs`
  ADD COLUMN `estimated_days` INT NULL AFTER `currency`;
