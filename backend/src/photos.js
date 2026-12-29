const store = require('./store');
const { inTransaction } = require('./db');
const { HttpError, conflict, notFound } = require('./errors');

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PER_CASE = 3;

// The type comes from the file's first bytes, never from what the caller claims.
function detectType(data) {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const addPhoto = (pool, actor, caseId, email, data) =>
  inTransaction(pool, async (db) => {
    const found = await store.lockCase(db, caseId);
    if (!found || found.customerEmail !== email) throw notFound('Case');
    if (['decided', 'closed'].includes(found.status)) throw conflict('already_decided', 'This case has already been decided');
    const contentType = Buffer.isBuffer(data) ? detectType(data) : null;
    if (!contentType) throw new HttpError(415, 'unsupported_image', 'Send a JPEG, PNG or WebP image');
    const { count } = await store.one(db, 'SELECT count(*)::int AS count FROM case_photos WHERE case_id = $1', [caseId]);
    if (count >= MAX_PER_CASE) throw conflict('too_many_photos', `A case can have up to ${MAX_PER_CASE} photos`);
    await db.query('INSERT INTO case_photos (case_id, content_type, data) VALUES ($1, $2, $3)', [caseId, contentType, data]);
    await store.audit(db, actor, 'photo_added', caseId, { contentType, bytes: data.length });
    return { caseId, photos: count + 1 };
  });

async function getPhoto(db, caseId, photoId) {
  const photo = await store.one(
    db,
    'SELECT content_type AS "contentType", data FROM case_photos WHERE case_id = $1 AND id = $2',
    [caseId, photoId],
  );
  if (!photo) throw notFound('Photo');
  return photo;
}

module.exports = { addPhoto, getPhoto, MAX_BYTES };
