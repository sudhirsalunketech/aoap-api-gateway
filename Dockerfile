# --- Build Stage ---
FROM node:22.19.0-alpine AS build

# Accept version for the data layer .tgz file
ARG DATA_LAYER_VERSION

WORKDIR /usr/src/app

RUN apk add --no-cache libc6-compat

# Copy only necessary files to reduce context
COPY package*.json ./
COPY aoap-aoap-data-layer-${DATA_LAYER_VERSION}.tgz /usr/src/aoap-data-layer/

RUN npm install

COPY . .

# Build the app (compiles TypeScript to dist/)
RUN npm run build

# --- Production Stage ---
FROM node:22.19.0-alpine AS production

ARG DATA_LAYER_VERSION

WORKDIR /usr/src/app

RUN apk add --no-cache libc6-compat

# Set environment for production
ENV NODE_ENV=production

# Install only production dependencies
COPY --chown=node:node package*.json ./
COPY --chown=node:node aoap-aoap-data-layer-${DATA_LAYER_VERSION}.tgz /usr/src/aoap-data-layer/
COPY --chown=node:node keys/public.key /usr/src/app/keys/
COPY --chown=node:node config/* /usr/src/app/config/

RUN npm ci --only=production

# Copy build output and required node_modules from build stage
COPY --chown=node:node --from=build /usr/src/app/dist ./dist
COPY --chown=node:node --from=build /usr/src/app/node_modules ./node_modules

# Create logs directory with proper permissions for node user
RUN mkdir -p logs && chown -R node:node logs

USER node

CMD ["node", "dist/main.js"]
