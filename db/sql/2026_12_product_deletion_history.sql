-- Historique des suppressions de produits : conserve qui a supprimé quoi, quand,
-- avec un snapshot JSON du produit. Table SANS clé étrangère vers products
-- (l'historique doit survivre à la suppression du produit).

CREATE TABLE IF NOT EXISTS `product_deletion_history` (
  `id`             VARCHAR(36)  NOT NULL,
  `productId`      VARCHAR(36)  NOT NULL,
  `companyId`      VARCHAR(36)  NULL,
  `productName`    VARCHAR(500) NULL,
  `deletedById`    VARCHAR(36)  NULL,
  `deletedByName`  VARCHAR(255) NULL,
  `deletedByRole`  VARCHAR(20)  NULL,
  `reason`         TEXT         NULL,
  `snapshot`       LONGTEXT     NULL,
  `createdAt`      DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_pdh_productId` (`productId`),
  KEY `idx_pdh_companyId` (`companyId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
