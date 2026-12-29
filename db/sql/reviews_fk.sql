-- =============================================================
--  CLÉS ÉTRANGÈRES pour le module AVIS & NOTES
--  À exécuter APRÈS db/sql/reviews.sql (tables déjà créées).
--  Idempotent : ré-exécutable sans erreur.
--  Aligne automatiquement type + collation enfant → parent (évite #3780).
-- =============================================================

DROP PROCEDURE IF EXISTS add_fk;
DELIMITER $$
CREATE PROCEDURE add_fk(
  IN p_child    VARCHAR(64),
  IN p_col      VARCHAR(64),
  IN p_parent   VARCHAR(64),
  IN p_pcol     VARCHAR(64),
  IN p_fkname   VARCHAR(64),
  IN p_ondelete VARCHAR(20),
  IN p_notnull  TINYINT
)
BEGIN
  DECLARE v_coldef TEXT;
  DECLARE v_exists INT;

  -- 1) Aligner le type + la collation de la colonne enfant sur la colonne parente
  SELECT CONCAT(
           COLUMN_TYPE,
           IF(CHARACTER_SET_NAME IS NOT NULL,
              CONCAT(' CHARACTER SET ', CHARACTER_SET_NAME, ' COLLATE ', COLLATION_NAME),
              '')
         )
    INTO v_coldef
    FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME   = p_parent
     AND COLUMN_NAME  = p_pcol;

  SET @m := CONCAT('ALTER TABLE `', p_child, '` MODIFY `', p_col, '` ', v_coldef,
                   IF(p_notnull = 1, ' NOT NULL', ' NULL'));
  PREPARE s FROM @m; EXECUTE s; DEALLOCATE PREPARE s;

  -- 2) Poser la FK seulement si elle n'existe pas déjà
  SELECT COUNT(*) INTO v_exists
    FROM information_schema.TABLE_CONSTRAINTS
   WHERE TABLE_SCHEMA     = DATABASE()
     AND TABLE_NAME       = p_child
     AND CONSTRAINT_NAME  = p_fkname
     AND CONSTRAINT_TYPE  = 'FOREIGN KEY';

  IF v_exists = 0 THEN
    SET @f := CONCAT('ALTER TABLE `', p_child, '` ADD CONSTRAINT `', p_fkname,
                     '` FOREIGN KEY (`', p_col, '`) REFERENCES `', p_parent, '`(`', p_pcol, '`)',
                     ' ON DELETE ', p_ondelete, ' ON UPDATE CASCADE');
    PREPARE s FROM @f; EXECUTE s; DEALLOCATE PREPARE s;
  END IF;
END$$
DELIMITER ;

-- ---- product_reviews ----
CALL add_fk('product_reviews', 'userId',    'users',    'id', 'fk_review_user',    'CASCADE',  1);
CALL add_fk('product_reviews', 'productId', 'products', 'id', 'fk_review_product', 'CASCADE',  1);
CALL add_fk('product_reviews', 'companyId', 'company',  'id', 'fk_review_company', 'SET NULL', 0);
CALL add_fk('product_reviews', 'orderId',   'orders',   'id', 'fk_review_order',   'SET NULL', 0);

-- ---- product_review_images ----
CALL add_fk('product_review_images', 'reviewId', 'product_reviews', 'id', 'fk_rimg_review', 'CASCADE', 1);

-- ---- product_review_replies ----
CALL add_fk('product_review_replies', 'reviewId',  'product_reviews', 'id', 'fk_rreply_review',  'CASCADE', 1);
CALL add_fk('product_review_replies', 'companyId', 'company',         'id', 'fk_rreply_company', 'CASCADE', 1);

-- ---- product_review_reports ----
CALL add_fk('product_review_reports', 'reviewId', 'product_reviews', 'id', 'fk_rreport_review', 'CASCADE', 1);
CALL add_fk('product_review_reports', 'userId',   'users',           'id', 'fk_rreport_user',   'CASCADE', 1);

DROP PROCEDURE IF EXISTS add_fk;

-- ---- Vérification : doit afficher 9 lignes ----
SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
  FROM information_schema.KEY_COLUMN_USAGE
 WHERE TABLE_SCHEMA = DATABASE()
   AND REFERENCED_TABLE_NAME IS NOT NULL
   AND TABLE_NAME IN ('product_reviews','product_review_images','product_review_replies','product_review_reports')
 ORDER BY TABLE_NAME, CONSTRAINT_NAME;
