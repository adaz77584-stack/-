FROM node:22-slim
WORKDIR /app
RUN mkdir -p /data /backups && chown node:node /data /backups
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js guard.js integrations.js ext.js exams.js pay.js studio.js ./
COPY public ./public
COPY ops ./ops
ENV NODE_ENV=production DB_FILE=/data/data.db PORT=3000 WORKERS=1
VOLUME /data
USER node
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://localhost:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","ops/cluster.js"]
