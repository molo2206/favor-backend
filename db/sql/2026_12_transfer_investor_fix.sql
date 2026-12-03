-- =====================================================================
-- 🔧 Correctifs module Transfert (revue section 38)
--    - Devise sur les montants (investors + lignes)
--    - L'investisseur est rattaché à l'ENTREPRISE CONNECTÉE (companyId) :
--      la colonne `supplierCompanyId` n'est plus utilisée et est supprimée.
--    (Le filtrage branche, le contrôle d'accès par id, la validation et
--     la suppression/désactivation sont gérés côté code, pas en SQL.)
-- =====================================================================

ALTER TABLE `investors`
  ADD COLUMN `currency` VARCHAR(8) NOT NULL DEFAULT 'USD' COMMENT 'Devise des montants';

ALTER TABLE `investor_transfer_lines`
  ADD COLUMN `currency` VARCHAR(8) NOT NULL DEFAULT 'USD' COMMENT 'Devise du montant';

-- ⚠️ À exécuter UNIQUEMENT si la colonne existe déjà (bases où l'upgrade
--    précédent avait ajouté supplierCompanyId). Sinon, ignore cette ligne.
ALTER TABLE `investors` DROP COLUMN `supplierCompanyId`;

-- ---------- Trajet de l'opération (Pays A -> Pays B) ----------
-- Sert à sélectionner automatiquement les investisseurs dont une ligne couvre ce trajet.
ALTER TABLE `transfer_operations`
  ADD COLUMN `countryFrom` VARCHAR(120) NULL COMMENT "Pays A de l'opération",
  ADD COLUMN `countryTo`   VARCHAR(120) NULL COMMENT "Pays B de l'opération";

-- ---------- Montant envoyé par le client ----------
ALTER TABLE `transfer_operations`
  ADD COLUMN `clientAmount` DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Montant que le client envoie';

-- ---------- Frais de fonctionnement : déplacé sur l'OPÉRATION ----------
-- Ajout sur l'opération :
ALTER TABLE `transfer_operations`
  ADD COLUMN `operatingFee` DECIMAL(16,2) NOT NULL DEFAULT 0 COMMENT 'Frais de fonctionnement de l''opération';

-- Retrait de l'investisseur (seulement si la colonne existe, sinon #1091 -> ignore) :
ALTER TABLE `investors` DROP COLUMN `operatingFee`;
