const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const pool = require('../config/db');
const { authenticate, requireStaff, asyncHandler } = require('../middleware/auth');
const {
  todayInTz,
  isValidDateString,
  membershipEndDate,
  computeStatus,
  daysLeft,
  round2,
  escapeLike,
  normalizePhone,
  isValidPhone,
  isValidEmail,
  normalizeEmail,
  toPositiveInt,
  toAmount,
  refreshCustomerStatuses
} = require('../utils/helpers');

const router = express.Router();

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads', 'customers');
const UPLOAD_URL_PREFIX = '/uploads/customers/';
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};

const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, UPLOAD_DIR);
  },
  filename(req, file, cb) {
    const ext = MIME_EXTENSIONS[file.mimetype] || '.jpg';
    cb(null, `customer-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1 },
  fileFilter(req, file, cb) {
    if (!MIME_EXTENSIONS[file.mimetype]) {
      const err = new Error('Only JPG, PNG, WEBP or GIF images are allowed.');
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

const CUSTOMER_SELECT = `
  SELECT
    c.id, c.trainer_id, c.full_name, c.age, c.gender, c.phone, c.email,
    c.photo_path, c.package_id, c.start_date, c.end_date, c.amount_paid, c.status,
    c.last_expiry_soon_notified_at, c.last_expiry_day_notified_at,
    c.created_at, c.updated_at,
    p.name AS package_name, p.duration_days, p.price AS package_price,
    t.name AS trainer_name, t.employee_id AS trainer_employee_id
  FROM customers c
  JOIN packages p ON p.id = c.package_id
  JOIN trainers t ON t.id = c.trainer_id
`;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseId(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function isTruthyFlag(value) {
  return ['true', '1', 'on', 'yes'].includes(String(value ?? '').trim().toLowerCase());
}

function photoUrlFor(file) {
  return `${UPLOAD_URL_PREFIX}${file.filename}`;
}

async function removeFileQuietly(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[uploads] Could not remove temp file:', err.message);
  }
}

async function removePhotoByPath(photoPath) {
  if (!photoPath || typeof photoPath !== 'string' || !photoPath.startsWith(UPLOAD_URL_PREFIX)) {
    return;
  }
  const relative = photoPath.slice(1); // strip leading slash
  const resolved = path.resolve(PUBLIC_DIR, relative);
  const root = path.resolve(UPLOAD_DIR) + path.sep;
  if (!resolved.startsWith(root) || path.basename(resolved) === '.gitkeep') return;
  await removeFileQuietly(resolved);
}

function serializeCustomer(row, today = todayInTz()) {
  if (!row) return null;
  const endDate = String(row.end_date).slice(0, 10);
  const startDate = String(row.start_date).slice(0, 10);
  return {
    id: row.id,
    trainer_id: row.trainer_id,
    trainer_name: row.trainer_name,
    trainer_employee_id: row.trainer_employee_id,
    full_name: row.full_name,
    age: row.age,
    gender: row.gender,
    phone: row.phone,
    email: row.email,
    photo_path: row.photo_path || null,
    package_id: row.package_id,
    package_name: row.package_name,
    duration_days: row.duration_days,
    package_price: Number(row.package_price),
    start_date: startDate,
    end_date: endDate,
    amount_paid: Number(row.amount_paid),
    status: computeStatus(endDate, today),
    days_left: daysLeft(endDate, today),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function loadCustomerRow(id, db = pool) {
  const [rows] = await db.query(`${CUSTOMER_SELECT} WHERE c.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

/** Fetch a client and enforce trainer ownership. Trainers never see other trainers' clients. */
async function findScopedCustomer(id, user) {
  const [rows] = await pool.query(
    `SELECT c.*, p.name AS package_name, p.duration_days, p.price AS package_price
     FROM customers c
     JOIN packages p ON p.id = c.package_id
     WHERE c.id = ? LIMIT 1`,
    [id]
  );
  const customer = rows[0];
  if (!customer) throw httpError(404, 'Client not found.');
  if (user.role === 'trainer' && Number(customer.trainer_id) !== Number(user.id)) {
    throw httpError(404, 'Client not found.');
  }
  return customer;
}

/**
 * Validate and merge client fields.
 * Works for both multipart/form-data (strings) and JSON bodies.
 */
async function validateCustomerPayload(raw, { existing = null, user }) {
  const isCreate = !existing;
  const pick = (field) => (raw[field] !== undefined ? raw[field] : existing ? existing[field] : undefined);

  const fullName = String(pick('full_name') ?? '').trim().replace(/\s+/g, ' ');
  if (fullName.length < 2 || fullName.length > 120) {
    throw httpError(400, 'Full name must be between 2 and 120 characters.');
  }

  const ageNumber = Number(pick('age'));
  if (!Number.isInteger(ageNumber) || ageNumber < 5 || ageNumber > 110) {
    throw httpError(400, 'Age must be a whole number between 5 and 110.');
  }

  const genderRaw = String(pick('gender') ?? '').trim().toLowerCase();
  const genderMap = { male: 'Male', female: 'Female', other: 'Other' };
  const gender = genderMap[genderRaw];
  if (!gender) throw httpError(400, 'Gender must be Male, Female or Other.');

  const phone = normalizePhone(pick('phone'));
  if (!isValidPhone(phone)) {
    throw httpError(400, 'Enter a valid phone number (7 to 15 digits).');
  }

  const email = normalizeEmail(pick('email'));
  if (!isValidEmail(email)) {
    throw httpError(400, 'Enter a valid email address.');
  }

  const packageId = toPositiveInt(pick('package_id'));
  if (!packageId) throw httpError(400, 'Choose a membership package.');
  const [packageRows] = await pool.query(
    'SELECT id, name, duration_days, price FROM packages WHERE id = ? AND is_active = 1 LIMIT 1',
    [packageId]
  );
  const pkg = packageRows[0];
  if (!pkg) throw httpError(400, 'The selected package does not exist or is inactive.');

  const today = todayInTz();
  let startDate = String(pick('start_date') ?? '').trim();
  if (!startDate && isCreate) startDate = today;
  if (!isValidDateString(startDate)) {
    throw httpError(400, 'Start date must be a valid date in YYYY-MM-DD format.');
  }

  let amountPaid;
  const rawAmount = pick('amount_paid');
  if (rawAmount === undefined || rawAmount === null || rawAmount === '') {
    amountPaid = isCreate ? round2(Number(pkg.price)) : round2(Number(existing.amount_paid));
  } else {
    amountPaid = toAmount(rawAmount);
  }
  if (amountPaid === null || !Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > 10000000) {
    throw httpError(400, 'Amount paid must be between 0 and 1,00,00,000.');
  }

  // Trainer assignment: trainers always own their own clients; owners can assign/reassign.
  let trainerId;
  if (user.role === 'trainer') {
    trainerId = Number(user.id);
  } else {
    const requestedTrainer = raw.trainer_id !== undefined && raw.trainer_id !== ''
      ? toPositiveInt(raw.trainer_id)
      : existing
        ? Number(existing.trainer_id)
        : null;
    if (!requestedTrainer) throw httpError(400, 'Assign this client to a trainer.');
    const [trainerRows] = await pool.query(
      'SELECT id, status FROM trainers WHERE id = ? LIMIT 1',
      [requestedTrainer]
    );
    const trainer = trainerRows[0];
    if (!trainer) throw httpError(400, 'The selected trainer does not exist.');
    const isNewAssignment = isCreate || Number(trainer.id) !== Number(existing.trainer_id);
    if (isNewAssignment && trainer.status !== 'approved') {
      throw httpError(400, 'Clients can only be assigned to approved trainers.');
    }
    trainerId = Number(trainer.id);
  }

  const existingStart = existing ? String(existing.start_date).slice(0, 10) : null;
  const packageChanged = existing ? Number(existing.package_id) !== Number(pkg.id) : true;
  const startChanged = existing ? existingStart !== startDate : true;

  let endDate;
  if (isCreate || packageChanged || startChanged) {
    endDate = membershipEndDate(startDate, pkg.duration_days);
  } else {
    endDate = String(existing.end_date).slice(0, 10);
  }

  return {
    full_name: fullName,
    age: ageNumber,
    gender,
    phone,
    email,
    package_id: Number(pkg.id),
    package_name: pkg.name,
    duration_days: Number(pkg.duration_days),
    package_price: Number(pkg.price),
    start_date: startDate,
    end_date: endDate,
    amount_paid: amountPaid,
    trainer_id: trainerId,
    status: computeStatus(endDate, today)
  };
}

function buildFilters(query, user) {
  const where = [];
  const params = [];

  if (user.role === 'trainer') {
    where.push('c.trainer_id = ?');
    params.push(Number(user.id));
  } else {
    const trainerId = toPositiveInt(query.trainer_id);
    if (trainerId) {
      where.push('c.trainer_id = ?');
      params.push(trainerId);
    }
  }

  const status = typeof query.status === 'string' ? query.status.trim() : '';
  if (['Active', 'Expiring Soon', 'Expired'].includes(status)) {
    where.push('c.status = ?');
    params.push(status);
  }

  const packageId = toPositiveInt(query.package_id);
  if (packageId) {
    where.push('c.package_id = ?');
    params.push(packageId);
  }

  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  if (search) {
    const likeRaw = `%${escapeLike(search)}%`;
    const likePhone = `%${escapeLike(normalizePhone(search))}%`;
    where.push('(c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)');
    params.push(likeRaw, likeRaw, likePhone);
  }

  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

/** Shared by GET /api/customers and GET /api/owner/customers (role scoping happens here). */
async function listCustomers(req, res) {
  const today = todayInTz();
  await refreshCustomerStatuses(pool, today);

  const { whereSql, params } = buildFilters(req.query, req.user);
  const [rows] = await pool.query(
    `${CUSTOMER_SELECT} ${whereSql} ORDER BY c.created_at DESC, c.id DESC`,
    params
  );
  const customers = rows.map((row) => serializeCustomer(row, today));

  return res.json({ customers, total: customers.length, today });
}

router.use(authenticate, requireStaff);

// GET /api/customers — Owner: all clients; Trainer: own clients only.
router.get('/', asyncHandler(listCustomers));

// GET /api/customers/:id — client detail + payment history.
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) throw httpError(400, 'Invalid client id.');

    const existing = await findScopedCustomer(id, req.user);
    const today = todayInTz();
    const row = await loadCustomerRow(existing.id);

    const [transactions] = await pool.query(
      `SELECT tr.id, tr.amount, tr.payment_date, tr.payment_type, tr.notes,
              p.name AS package_name, t.name AS trainer_name
       FROM transactions tr
       JOIN packages p ON p.id = tr.package_id
       JOIN trainers t ON t.id = tr.trainer_id
       WHERE tr.customer_id = ?
       ORDER BY tr.payment_date DESC, tr.id DESC`,
      [id]
    );

    return res.json({
      customer: serializeCustomer(row, today),
      transactions: transactions.map((tr) => ({ ...tr, amount: Number(tr.amount) }))
    });
  })
);

// POST /api/customers — Owner or Trainer adds a client (optional photo upload).
router.post(
  '/',
  upload.single('photo'),
  asyncHandler(async (req, res) => {
    let savedFile = req.file;
    let connection;

    try {
      const data = await validateCustomerPayload(req.body || {}, { existing: null, user: req.user });
      const photoPath = savedFile ? photoUrlFor(savedFile) : null;

      connection = await pool.getConnection();
      await connection.beginTransaction();

      const [result] = await connection.query(
        `INSERT INTO customers
          (trainer_id, full_name, age, gender, phone, email, photo_path, password_hash,
           package_id, start_date, end_date, amount_paid, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
        [
          data.trainer_id,
          data.full_name,
          data.age,
          data.gender,
          data.phone,
          data.email,
          photoPath,
          data.package_id,
          data.start_date,
          data.end_date,
          data.amount_paid,
          data.status
        ]
      );
      const customerId = result.insertId;

      if (data.amount_paid > 0) {
        await connection.query(
          `INSERT INTO transactions
            (customer_id, trainer_id, package_id, amount, payment_type, notes)
           VALUES (?, ?, ?, ?, 'New', ?)`,
          [customerId, data.trainer_id, data.package_id, data.amount_paid, 'Initial membership payment']
        );
      }

      await connection.commit();
      connection.release();
      connection = null;
      savedFile = null; // file is now owned by the customer record

      const row = await loadCustomerRow(customerId);
      return res.status(201).json({
        message: 'Client added successfully.',
        customer: serializeCustomer(row)
      });
    } catch (err) {
      if (connection) {
        try {
          await connection.rollback();
        } catch {
          /* ignore rollback failure */
        }
        connection.release();
      }
      if (savedFile) await removeFileQuietly(savedFile.path);
      throw err;
    }
  })
);

async function updateCustomer(req, res) {
  const id = parseId(req.params.id);
  let savedFile = req.file;
  let connection;

  try {
    if (!id) throw httpError(400, 'Invalid client id.');
    const existing = await findScopedCustomer(id, req.user);
    const data = await validateCustomerPayload(req.body || {}, { existing, user: req.user });

    const existingEnd = String(existing.end_date).slice(0, 10);
    const endChanged = existingEnd !== data.end_date;
    const removePhoto = isTruthyFlag(req.body?.remove_photo);
    const oldPhotoPath = existing.photo_path || null;
    let newPhotoPath = oldPhotoPath;
    if (savedFile) newPhotoPath = photoUrlFor(savedFile);
    else if (removePhoto) newPhotoPath = null;

    const photoToDelete = oldPhotoPath && oldPhotoPath !== newPhotoPath ? oldPhotoPath : null;

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const flagResetSql = endChanged
      ? ', last_expiry_soon_notified_at = NULL, last_expiry_day_notified_at = NULL'
      : '';

    await connection.query(
      `UPDATE customers
       SET trainer_id = ?, full_name = ?, age = ?, gender = ?, phone = ?, email = ?,
           photo_path = ?, package_id = ?, start_date = ?, end_date = ?,
           amount_paid = ?, status = ?${flagResetSql}
       WHERE id = ?`,
      [
        data.trainer_id,
        data.full_name,
        data.age,
        data.gender,
        data.phone,
        data.email,
        newPhotoPath,
        data.package_id,
        data.start_date,
        data.end_date,
        data.amount_paid,
        data.status,
        id
      ]
    );

    // Keep the revenue ledger in sync with edits to the amount paid.
    const oldAmount = round2(Number(existing.amount_paid));
    const delta = round2(data.amount_paid - oldAmount);
    if (delta !== 0) {
      const packageChanged = Number(existing.package_id) !== Number(data.package_id);
      const startChanged = String(existing.start_date).slice(0, 10) !== data.start_date;
      let paymentType = 'Other';
      let notes = 'Payment adjustment via client update';

      if (delta > 0) {
        if (packageChanged && data.package_price > Number(existing.package_price)) {
          paymentType = 'Upgrade';
          notes = `Package upgraded to ${data.package_name}`;
        } else if (packageChanged || startChanged) {
          paymentType = 'Renewal';
          notes = `Membership renewed on ${data.package_name}`;
        }
      } else {
        notes = 'Payment correction via client update';
      }

      await connection.query(
        `INSERT INTO transactions
          (customer_id, trainer_id, package_id, amount, payment_type, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, data.trainer_id, data.package_id, delta, paymentType, notes]
      );
    }

    await connection.commit();
    connection.release();
    connection = null;
    savedFile = null; // new file is now referenced by the client record

    if (photoToDelete) await removePhotoByPath(photoToDelete);

    const row = await loadCustomerRow(id);
    return res.json({
      message: 'Client updated successfully.',
      customer: serializeCustomer(row)
    });
  } catch (err) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {
        /* ignore rollback failure */
      }
      connection.release();
    }
    if (savedFile) await removeFileQuietly(savedFile.path);
    throw err;
  }
}

// PUT / PATCH /api/customers/:id — edit client + optional photo replace/removal.
router.put('/:id', upload.single('photo'), asyncHandler(updateCustomer));
router.patch('/:id', upload.single('photo'), asyncHandler(updateCustomer));

// DELETE /api/customers/:id — owner can delete any client; trainer only own.
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) throw httpError(400, 'Invalid client id.');

    const existing = await findScopedCustomer(id, req.user);
    await pool.query('DELETE FROM customers WHERE id = ?', [id]);

    if (existing.photo_path) await removePhotoByPath(existing.photo_path);

    return res.json({ message: 'Client deleted successfully.', id });
  })
);

module.exports = router;
module.exports.listCustomers = listCustomers;
module.exports.serializeCustomer = serializeCustomer;
