FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json ./package.json
RUN npm install --omit=dev
COPY server/evolution.js ./evolution.js
COPY server/index.js ./index.js
EXPOSE 3000
CMD ["node", "index.js"]
