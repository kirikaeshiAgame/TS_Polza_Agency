# Многоступенчатая сборка: в финальный образ не попадают ни devDependencies,
# ни исходники, ни тулчейн — только собранный сервер и его runtime-зависимости.

# --- Ступень 1: зависимости --------------------------------------------------
FROM node:22-alpine AS deps

WORKDIR /app

# Копируются только манифесты: слой с npm ci переиспользуется до тех пор,
# пока не изменится package-lock.json. Правка кода не тянет переустановку.
COPY package.json package-lock.json ./
RUN npm ci

# --- Ступень 2: сборка -------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
# Включает output: 'standalone' — см. next.config.ts.
ENV NEXT_OUTPUT_STANDALONE=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# --- Ступень 3: runtime ------------------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Приложение работает под непривилегированным пользователем: root в контейнере
# не нужен ни для чего, а последствия компрометации процесса ограничивает.
RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

# standalone-сборка уже содержит только те модули, которые реально нужны
# в рантайме, — отдельный npm ci --omit=dev здесь не требуется.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs

EXPOSE 3000

# Проверка живости для docker compose и оркестраторов: страница обращается
# к базе, поэтому успешный ответ означает, что жив весь путь до Postgres.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/companies?pageSize=1').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
