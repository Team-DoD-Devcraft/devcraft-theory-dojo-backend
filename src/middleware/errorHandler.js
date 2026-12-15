const { getEnvConfig } = require('../config/env');

const errorHandler = (err, req, res, _next) => {
  const { isDeployedEnv, nodeEnv } = getEnvConfig();

  let statusCode = err.statusCode || (res.statusCode === 200 ? 500 : res.statusCode);
  let clientMessage = err.message || 'Internal Server Error';

  if (err && err.code === 11000) {
    statusCode = 409;
    clientMessage = 'Resource with this identifier already exists.';
  } else if (err && err.name === 'CastError') {
    statusCode = 400;
    clientMessage = 'Invalid identifier format.';
  } else if (err && err.name === 'ValidationError') {
    statusCode = 400;
    clientMessage = err.message || 'Validation failed.';
  } else if (statusCode >= 500 && isDeployedEnv) {
    clientMessage = 'Internal Server Error';
  }

  const logEntry = {
    level: 'error',
    timestamp: new Date().toISOString(),
    requestId: req.requestId || null,
    method: req.method,
    path: req.originalUrl ? req.originalUrl.split('?')[0] : '',
    statusCode,
    message: err.message || 'Internal Server Error',
  };

  if (nodeEnv !== 'test') {
    console.error(JSON.stringify(logEntry));
  }

  res.status(statusCode).json({
    success: false,
    message: clientMessage,
    ...(req.requestId ? { requestId: req.requestId } : {}),
    ...(isDeployedEnv ? {} : { stack: err.stack }),
  });
};

module.exports = errorHandler;
