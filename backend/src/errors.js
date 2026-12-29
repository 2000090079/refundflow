class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

const notFound = (what) => new HttpError(404, 'not_found', `${what} not found`);
const conflict = (code, message) => new HttpError(409, code, message);
const forbidden = (message) => new HttpError(403, 'forbidden', message);

module.exports = { HttpError, notFound, conflict, forbidden };
