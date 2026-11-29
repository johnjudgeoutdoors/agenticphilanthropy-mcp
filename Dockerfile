FROM node:22-slim AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:22-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY content ./content
COPY scripts ./scripts
# Load IRS Pub 78 and revocation data at build time. Remove this line to skip it.
RUN bash scripts/fetch-irs-data.sh || echo "IRS data not loaded; check_eligibility will use subsection only"
ENV PORT=3000 NODE_OPTIONS=--max-old-space-size=1024
EXPOSE 3000
CMD ["node", "dist/http.js"]
