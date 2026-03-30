const num = (v, d) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}

export const loadConfig = () => {
  return {
    port: num(process.env.PORT, 3000),
    dbPath: process.env.DB_PATH || './data/payments.db',
    providerAlphaBase:
      process.env.PROVIDER_ALPHA_URL || 'http://127.0.0.1:4001',
    providerBetaBase: process.env.PROVIDER_BETA_URL || 'http://127.0.0.1:4002',
    workerIntervalMs: num(process.env.WORKER_INTERVAL_MS, 200),
    betaPollBaseMs: num(process.env.BETA_POLL_BASE_MS, 250),
    betaPollMaxMs: num(process.env.BETA_POLL_MAX_MS, 8000),
    betaPollDeadlineMs: num(process.env.BETA_POLL_DEADLINE_MS, 90_000),
  }
}
