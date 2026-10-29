/**
 * 운영용 레벨별 로깅 (error, warn, info, http, verbose, debug — winston npm 기본)
 * - 파일은 5MB × 5개 롤링
 * - uncaughtException / unhandledRejection 캡처
 */
const fs = require('fs');
const path = require('path');
const winston = require('winston');
const config = require('./config');

const logsDir = path.isAbsolute(config.logDir) ? config.logDir : path.resolve(process.cwd(), config.logDir);
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

const FILE_MAX_SIZE = 5 * 1024 * 1024;
const FILE_MAX_FILES = 5;

const consoleFormat =
  config.nodeEnv === 'production'
    ? winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json()
      )
    : winston.format.combine(
        winston.format.colorize({ all: true }),
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.printf(({ level, message, timestamp, stack, ...meta }) => {
          const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
          return `${timestamp} [${level}] ${message}${stack ? ` ${stack}` : ''}${metaStr}`;
        })
      );

const fileFormat = winston.format.combine(winston.format.timestamp(), winston.format.json());

const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(winston.format.errors({ stack: true }), winston.format.timestamp()),
  defaultMeta: { service: 'data-availability-server' },
  transports: [
    new winston.transports.File({
      filename: path.join(logsDir, 'error.log'),
      level: 'error',
      maxsize: FILE_MAX_SIZE,
      maxFiles: FILE_MAX_FILES,
      tailable: true,
      format: fileFormat,
    }),
    new winston.transports.File({
      filename: path.join(logsDir, 'combined.log'),
      maxsize: FILE_MAX_SIZE,
      maxFiles: FILE_MAX_FILES,
      tailable: true,
      format: fileFormat,
    }),
    new winston.transports.Console({ format: consoleFormat }),
  ],
  exceptionHandlers: [
    new winston.transports.File({
      filename: path.join(logsDir, 'exceptions.log'),
      maxsize: FILE_MAX_SIZE,
      maxFiles: FILE_MAX_FILES,
      tailable: true,
      format: fileFormat,
    }),
    new winston.transports.Console({ format: consoleFormat }),
  ],
  rejectionHandlers: [
    new winston.transports.File({
      filename: path.join(logsDir, 'rejections.log'),
      maxsize: FILE_MAX_SIZE,
      maxFiles: FILE_MAX_FILES,
      tailable: true,
      format: fileFormat,
    }),
    new winston.transports.Console({ format: consoleFormat }),
  ],
});

module.exports = logger;
