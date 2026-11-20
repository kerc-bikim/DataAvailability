# syntax=docker/dockerfile:1

FROM node:22-alpine AS gnss-web
WORKDIR /repo/gnss/web
COPY gnss/web/package.json gnss/web/package-lock.json ./
RUN npm ci
COPY gnss/web ./
RUN npm run build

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

RUN addgroup -S sc \
 && adduser -S -D -h /home/sc -G sc sc \
 && mkdir -p /home/sc/DA/logs /home/sc/DA/data \
 && chown -R sc:sc /home/sc

COPY --from=deps --chown=sc:sc /app/node_modules ./node_modules
COPY --chown=sc:sc package.json ./
COPY --chown=sc:sc server ./server
COPY --chown=sc:sc public ./public
COPY --chown=sc:sc data ./data
COPY --from=gnss-web --chown=sc:sc /repo/public/gnss ./public/gnss
COPY --from=deps --chown=sc:sc /app/public/vendor ./public/vendor

USER sc
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
