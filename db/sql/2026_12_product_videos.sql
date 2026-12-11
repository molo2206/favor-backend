-- ============================================================
-- Vidéos produit façon TikTok — TOUT tourne autour du PRODUIT.
-- La vidéo (fichier) = ligne mediaType='VIDEO' de image_product_entity.
-- L'engagement (j'aime, commentaires, vues, partages, compteurs) = PRODUIT.
-- À exécuter UNE FOIS sur favor_db1. Colonnes en camelCase.
-- ============================================================

-- 1) Compteurs d'engagement AU NIVEAU DU PRODUIT
ALTER TABLE `products`
  ADD COLUMN `likeCount` int NOT NULL DEFAULT 0,
  ADD COLUMN `commentCount` int NOT NULL DEFAULT 0,
  ADD COLUMN `viewCount` bigint NOT NULL DEFAULT 0,
  ADD COLUMN `shareCount` int NOT NULL DEFAULT 0,
  ADD COLUMN `commentsEnabled` tinyint(1) NOT NULL DEFAULT 1;

-- 2) Champs VIDÉO (fichier/encodage) sur image_product_entity
ALTER TABLE `image_product_entity`
  ADD COLUMN `mediaType` varchar(10) NOT NULL DEFAULT 'IMAGE',
  ADD COLUMN `provider` varchar(30) DEFAULT NULL,
  ADD COLUMN `providerUid` varchar(191) DEFAULT NULL,
  ADD COLUMN `videoStatus` varchar(20) DEFAULT NULL,
  ADD COLUMN `hlsUrl` varchar(512) DEFAULT NULL,
  ADD COLUMN `dashUrl` varchar(512) DEFAULT NULL,
  ADD COLUMN `thumbnailUrl` varchar(512) DEFAULT NULL,
  ADD COLUMN `playerUrl` varchar(512) DEFAULT NULL,
  ADD COLUMN `duration` float DEFAULT NULL,
  ADD COLUMN `width` int DEFAULT NULL,
  ADD COLUMN `height` int DEFAULT NULL,
  ADD COLUMN `caption` text,
  ADD COLUMN `visibility` varchar(20) DEFAULT 'PUBLIC',
  ADD COLUMN `ownerUserId` varchar(36) DEFAULT NULL,
  ADD COLUMN `companyId` varchar(36) DEFAULT NULL,
  ADD COLUMN `failureReason` text,
  ADD COLUMN `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ADD COLUMN `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6);

ALTER TABLE `image_product_entity`
  ADD INDEX `idx_image_product_mediaType` (`mediaType`),
  ADD INDEX `idx_image_product_providerUid` (`providerUid`),
  ADD INDEX `idx_image_product_videoStatus` (`videoStatus`);

-- 3) J'aime sur un PRODUIT
CREATE TABLE IF NOT EXISTS `product_video_likes` (
  `id` varchar(36) NOT NULL,
  `productId` varchar(36) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_product_video_like` (`productId`,`userId`),
  KEY `idx_pvl_product` (`productId`),
  KEY `idx_pvl_user` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) Commentaires d'un PRODUIT (+ réponses via parentId)
CREATE TABLE IF NOT EXISTS `product_video_comments` (
  `id` varchar(36) NOT NULL,
  `productId` varchar(36) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `parentId` varchar(36) DEFAULT NULL,
  `content` text NOT NULL,
  `likeCount` int NOT NULL DEFAULT 0,
  `replyCount` int NOT NULL DEFAULT 0,
  `pinned` tinyint(1) NOT NULL DEFAULT 0,
  `heartedByOwner` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  `deletedAt` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_pvc_product` (`productId`),
  KEY `idx_pvc_parent` (`parentId`),
  KEY `idx_pvc_user` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5) J'aime sur un commentaire
CREATE TABLE IF NOT EXISTS `product_video_comment_likes` (
  `id` varchar(36) NOT NULL,
  `commentId` varchar(36) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pvc_like` (`commentId`,`userId`),
  KEY `idx_pvcl_comment` (`commentId`),
  KEY `idx_pvcl_user` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6) Vues d'un PRODUIT
CREATE TABLE IF NOT EXISTS `product_video_views` (
  `id` varchar(36) NOT NULL,
  `productId` varchar(36) NOT NULL,
  `userId` varchar(36) NOT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pv_view` (`productId`,`userId`),
  KEY `idx_pvv_product` (`productId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
