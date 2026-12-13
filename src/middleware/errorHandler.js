const errorHandler = (err, req, res, _next) => {
  const statusCode = err.statusCode || (res.statusCode === 200 ? 500 : res.statusCode);
  const logEntry = {
    level: 'error',
    timestamp: new Date().toISOString(),
    requestId: req.requestId || null,
    method: req.method,
    path: req.originalUrl ? req.originalUrl.split('?')[0] : '',
    statusCode,
    message: err.message || 'Internal Server Error',
  };

  if (process.env.NODE_ENV !== 'test') {
    console.error(JSON.stringify(logEntry));
  }

  res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(req.requestId ? { requestId: req.requestId } : {}),
    ...(process.env.NODE_ENV === 'production' ? {} : { stack: err.stack }),
  });
};

module.exports = errorHandler;
