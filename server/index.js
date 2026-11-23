/**
 * 진입점: .env 로드 후 HTTP 서버 기동
 */
const config = require('./config');
const logger = require('./logger');
const { createServer } = require('./http-server');

const server = createServer();
const scheme = config.sslCertFile && config.sslKeyFile ? 'https' : 'http';

server.listen(config.port, config.host, () => {
  logger.info('Server listening', {
    url: `${scheme}://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`,
    tls: scheme === 'https',
    env: config.nodeEnv,
    fdsnwsTarget: config.fdsnwsTarget,
    gnssApiUrl: config.gnssApiUrl,
  });
});

server.on('error', (err) => {
  logger.error('Server error', { err: err.message, stack: err.stack });
  process.exit(1);
});
