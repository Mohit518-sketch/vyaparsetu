# --- build the React client ---
FROM node:20-alpine AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm install
COPY client ./
RUN npm run build

# --- API + built client ---
FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package*.json server/
RUN cd server && npm install --omit=dev
COPY server server
COPY --from=client /app/client/dist client/dist
WORKDIR /app/server
EXPOSE 5000
CMD ["node", "src/index.js"]
