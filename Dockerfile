FROM node:22-alpine

ENV NODE_ENV=production \
    DATA_DIR=/var/data \
    APP_TIME_ZONE=Asia/Kolkata \
    TRUST_PROXY=1

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js storage.js activity-history.js password-policy.js task-audit.js excel-export.js assignment-notifications.js ./
COPY public ./public

RUN mkdir -p /var/data && chown -R node:node /app /var/data
USER node
EXPOSE 3000
CMD ["npm", "start"]
