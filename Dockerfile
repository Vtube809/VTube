FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY server ./server
COPY index.html app.css app.js portal.css creator.html creator.js admin.html admin.js supabase-client.js supabase-config.js manifest.webmanifest sw.js ./
COPY vtube-logo-transparent.png vtube-icon-192-transparent.png vtube-icon-512-transparent.png vtube-master-logo.png vtube-icon-192.png vtube-icon-512.png ./

USER node
EXPOSE 8080

CMD ["node", "server/index.js"]
