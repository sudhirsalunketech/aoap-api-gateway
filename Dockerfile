# --- Build Stage ---
FROM node:22.19.0-alpine AS build

WORKDIR /usr/src/app

RUN apk add --no-cache libc6-compat

# Copy only necessary files to reduce context
COPY package*.json ./
COPY aoap-aoap-data-layer-0.0.1.tgz /usr/src/aoap-data-layer/

RUN npm install

COPY . .

# Build the app (compiles TypeScript to dist/)
RUN npm run build

# --- Production Stage ---
FROM node:22.19.0-alpine AS production

WORKDIR /usr/src/app

RUN apk add --no-cache libc6-compat

# Set environment for production
ENV NODE_ENV=production

# Install only production dependencies
COPY package*.json ./
COPY aoap-aoap-data-layer-0.0.1.tgz /usr/src/aoap-data-layer/

RUN npm ci --only=production

# Copy build output and required node_modules from build stage
COPY --from=build /usr/src/app/dist ./dist
COPY --from=build /usr/src/app/node_modules ./node_modules

RUN chown -R node /usr/src/app
USER node

CMD ["node", "dist/main.js"]
