import type { NextConfig } from 'next';

/**
 * `output: 'standalone'` включается только для сборки образа: она даёт тонкий
 * runtime-слой в Dockerfile, но при этом `next start` с ней не работает
 * (Next.js предупреждает об этом и предлагает запускать server.js напрямую).
 * Локальной сборке и e2e-тестам нужен именно `next start`, поэтому режим
 * включается переменной окружения, которую выставляет Dockerfile.
 */
const isDockerBuild = process.env['NEXT_OUTPUT_STANDALONE'] === '1';

const nextConfig: NextConfig = {
  ...(isDockerBuild ? { output: 'standalone' as const } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // Драйвер pg держит нативные соединения — бандлить его в серверный чанк нельзя.
  serverExternalPackages: ['pg'],
};

export default nextConfig;
