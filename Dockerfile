# ============================================================
# Imagem da aplicação para a VM da OCI (uma imagem para todas as cooperativas;
# cada uma roda o seu container com o seu .env).
# Gerada pelo GitHub Actions (.github/workflows/oci-imagem.yml).
# ============================================================

# --- frontend ---
FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY frontend/ ./
# API no mesmo endereço (/api), como na Vercel. Marca: valores da ATESA (frontend/.env).
ENV VITE_API_URL=/api \
    VITE_APP_NAME=ATESA \
    VITE_BRAND_PRIMARY_COLOR=#4a9e4f \
    VITE_BRAND_PRIMARY_DARK=#3a7e3f \
    VITE_BRAND_PRIMARY_LIGHT=#6bbf71 \
    VITE_BRAND_SECONDARY_COLOR=#7a7a7a \
    VITE_BRAND_BACKGROUND=#f2f2f2 \
    VITE_BRAND_LOGO=/atesa_logo.png
RUN npm run build

# --- dependências do backend (as mesmas que a Vercel instala: package.json da raiz) ---
FROM node:22-alpine AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
# npm install (como a Vercel): o package-lock.json da raiz não está em sincronia com o package.json
RUN npm install --omit=dev --no-audit --no-fund

# --- final ---
FROM node:22-alpine
ENV NODE_ENV=production TZ=America/Sao_Paulo PORT=3000
# Chromium: gera o PDF da ficha de adesão para a assinatura eletrônica (D4Sign), com o mesmo layout da impressão
RUN apk add --no-cache tzdata wget chromium font-liberation font-noto
ENV CHROMIUM_PATH=/usr/bin/chromium-browser
WORKDIR /app
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json ./
COPY api ./api
COPY backend ./backend
COPY server ./server
COPY --from=frontend /app/frontend/dist ./frontend/dist
ARG VERSAO=local
ENV VERSAO=$VERSAO
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server/oci.js"]
