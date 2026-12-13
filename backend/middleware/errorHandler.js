function errorHandler(err, _req, res, _next) {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded image exceeds maximum allowed size (2 MB).' });
  }
  const status = err.status || err.statusCode || 500;
  const message = status >= 500
    ? (process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message || 'Internal server error')
    : (err.message || 'Request failed');
  if (status >= 500) {
    console.error('[server:error]', err);
  }
  return res.status(status).json({ error: message });
}

module.exports = { errorHandler };
