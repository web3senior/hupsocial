-- Reports of what is not a post: talking intros, songs, albums and artists (posts stay in user_reports).
-- Read and decided from the admin page (Reports). kind and subject name what was reported, see
-- src/lib/contentReportsServer.js; an intro's subject carries when it was saved, so a new intro
-- starts clean. created_at is unix seconds.
CREATE TABLE IF NOT EXISTS content_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kind VARCHAR(16) NOT NULL,
  subject VARCHAR(80) NOT NULL,
  reporter_address VARCHAR(64) NOT NULL,
  category_id INT NOT NULL,
  reason VARCHAR(500) NULL,
  status ENUM('pending','dismissed','actioned') NOT NULL DEFAULT 'pending',
  created_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY one_report_each (kind, subject, reporter_address),
  KEY idx_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Reported intros, songs, albums and artists';
