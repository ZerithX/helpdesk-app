# Major version Node disamakan dengan runner CI (Node 24), supaya tes di CI dan image memakai runtime yang sama.

# Tahap 1: kompilasi TypeScript -> dist/ (butuh devDependencies seperti typescript).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Tahap 2: image runtime hanya berisi dependency produksi + hasil build + file migrasi.
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# User bawaan image node (bukan root).
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
