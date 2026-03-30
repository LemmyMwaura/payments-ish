import express from 'express'
import { isValidProviderName } from './providerRegistry.js'

export const createApp = ({ repo }) => {
  const app = express()
  app.use(express.json())

  app.use((req, res, next) => {
    const start = Date.now()
    res.on('finish', () => {
      const ms = Date.now() - start
      console.log(`[PaymentsService] ${req.method} ${req.path}`, {
        statusCode: res.statusCode,
        durationMs: ms,
      })
    })
    next()
  })

  app.post('/charges', (req, res) => {
    const { amount, phoneNumber, currency, provider, requestId } =
      req.body || {}
    if (
      requestId == null ||
      typeof requestId !== 'string' ||
      requestId.length === 0
    ) {
      return res.status(400).json({ error: 'requestId is required' })
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      return res.status(400).json({ error: 'amount must be a finite number' })
    }
    if (phoneNumber == null || typeof phoneNumber !== 'string') {
      return res.status(400).json({ error: 'phoneNumber is required' })
    }
    if (
      currency == null ||
      typeof currency !== 'string' ||
      currency.length !== 3
    ) {
      return res.status(400).json({ error: 'currency must be a 3-letter code' })
    }
    if (!isValidProviderName(provider)) {
      return res.status(400).json({
        error: 'provider must be PROVIDER_ALPHA or PROVIDER_BETA',
      })
    }

    console.log(`[PaymentsService] POST /charges`, {
      requestId,
      provider,
      amount,
      phoneNumber,
      currency,
    })
    const result = repo.createPendingCharge({
      requestId,
      amount,
      phoneNumber,
      currency,
      provider,
    })
    const charge = result.charge
    const payload = toPublicCharge(charge)
    console.log(`[PaymentsService] POST /charges result`, {
      requestId,
      id: payload.id,
      created: result.created,
      status: payload.status,
      provider: payload.provider,
    })
    res.status(result.created ? 201 : 200).json(payload)
  })

  app.get('/charges/:id', (req, res) => {
    const charge = repo.getById(req.params.id)
    if (!charge) {
      return res.status(404).json({ error: 'Not found' })
    }
    console.log(`[PaymentsService] GET /charges/:id`, {
      id: charge.id,
      requestId: charge.requestId,
      status: charge.status,
      provider: charge.provider,
    })
    res.json(toPublicCharge(charge))
  })

  app.post('/webhooks/provider-alpha', (req, res) => {
    const { providerRef, status } = req.body || {}
    if (providerRef == null || typeof providerRef !== 'string') {
      return res.status(400).json({ error: 'providerRef is required' })
    }
    if (status !== 'successful' && status !== 'failed') {
      return res
        .status(400)
        .json({ error: 'status must be successful or failed' })
    }
    console.log(`[PaymentsService] POST /webhooks/provider-alpha`, {
      providerRef,
      status,
    })
    const applied = repo.applyWebhookStatus(providerRef, status)
    console.log(`[PaymentsService] POST /webhooks/provider-alpha result`, {
      providerRef,
      status,
      applied,
    })
    res.status(applied ? 200 : 202).json({ ok: true, applied })
  })

  return app
}

const toPublicCharge = (c) => {
  return {
    id: c.id,
    requestId: c.requestId,
    status: c.status,
    amount: c.amount,
    phoneNumber: c.phoneNumber,
    currency: c.currency,
    provider: c.provider,
    providerRef: c.providerRef,
    errorMessage: c.errorMessage,
  }
}
