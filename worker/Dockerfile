FROM node:22-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY transcode.js ./

ENV NODE_ENV=production
CMD ["node", "transcode.js"]
