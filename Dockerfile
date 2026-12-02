# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# postinstall(copy-vendor)이 scripts/ 를 참조하므로 npm ci 전에 복사
COPY scripts ./scripts
RUN npm ci --omit=dev

FROM node:22-alpine AS runner
WORKDIR /home/sc/DA

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    LOG_DIR=/home/sc/DA/logs

RUN apk add --no-cache su-exec \
 && addgroup -S sc \
 && adduser -S -D -h /home/sc -G sc sc \
 && mkdir -p /home/sc/DA/logs /home/sc/DA/data /home/sc/DA/seed \
 && chown -R sc:sc /home/sc \
 && printf '%s\n' \
    '#!/bin/sh' \
    'set -eu' \
    'mkdir -p /home/sc/DA/data /home/sc/DA/logs' \
    'if [ ! -f /home/sc/DA/data/station-groups.json ] && [ -f /home/sc/DA/seed/station-groups.json ]; then' \
    '  cp /home/sc/DA/seed/station-groups.json /home/sc/DA/data/station-groups.json' \
    'fi' \
    'if [ ! -f /home/sc/DA/data/gnss-station-groups.json ] && [ -f /home/sc/DA/seed/gnss-station-groups.json ]; then' \
    '  cp /home/sc/DA/seed/gnss-station-groups.json /home/sc/DA/data/gnss-station-groups.json' \
    'fi' \
    'chown -R sc:sc /home/sc/DA/data /home/sc/DA/logs' \
    'exec su-exec sc node server/index.js' \
    > /usr/local/bin/docker-entrypoint.sh \
 && chmod 755 /usr/local/bin/docker-entrypoint.sh

COPY --from=deps --chown=sc:sc /app/node_modules ./node_modules
COPY --chown=sc:sc package.json ./
COPY --chown=sc:sc server ./server
COPY --chown=sc:sc public ./public
COPY --chown=sc:sc data ./seed
COPY --from=deps --chown=sc:sc /app/public/vendor ./public/vendor

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const http=require('http');const https=require('https');const tls=process.env.SSL_CERT_FILE&&process.env.SSL_KEY_FILE;const lib=tls?https:http;const req=lib.get({hostname:'127.0.0.1',port:process.env.PORT||3000,path:'/',rejectUnauthorized:false},(r)=>process.exit(r.statusCode>=200&&r.statusCode<400?0:1));req.on('error',()=>process.exit(1))"

CMD ["/usr/local/bin/docker-entrypoint.sh"]
