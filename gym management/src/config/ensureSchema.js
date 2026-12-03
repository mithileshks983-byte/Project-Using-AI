const pool = require('./db');

/**
 * Small, safe schema upgrades for existing databases.
 * Fresh installs get everything from schema.sql; this keeps older installs working.
 */
async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS progress_entries (
      id INT AUTO_INCREMENT PRIMARY KEY,
      customer_id INT NOT NULL,
      entry_date DATE NOT NULL,
      weight_kg DECIMAL(6,2) NULL,
      body_fat_pct DECIMAL(5,2) NULL,
      chest_cm DECIMAL(6,2) NULL,
      waist_cm DECIMAL(6,2) NULL,
      hips_cm DECIMAL(6,2) NULL,
      arms_cm DECIMAL(6,2) NULL,
      thighs_cm DECIMAL(6,2) NULL,
      notes VARCHAR(500) NULL,
      photo_path VARCHAR(255) NULL,
      recorded_by_role ENUM('owner', 'trainer') NOT NULL,
      recorded_by_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_progress_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      INDEX idx_progress_customer_date (customer_id, entry_date)
    ) ENGINE=InnoDB
  `);
  console.log('[db] Schema check complete');
}

module.exports = ensureSchema;
