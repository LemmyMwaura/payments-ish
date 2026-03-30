import { randomUUID } from 'crypto'

const nowMs = () => Date.now()

export const createChargeRepository = (db) => {
  const insert = db.prepare(`
    INSERT INTO charges (
      id, request_id, amount, phone_number, currency, provider, status,
      provider_ref, error_message, initiated_at, next_poll_at, poll_attempt,
      created_at, updated_at
    ) VALUES (
      @id, @request_id, @amount, @phone_number, @currency, @provider, @status,
      NULL, NULL, NULL, NULL, 0,
      @created_at, @updated_at
    )
  `)

  const selectByRequestId = db.prepare(
    `SELECT * FROM charges WHERE request_id = ?`,
  )

  const selectById = db.prepare(`SELECT * FROM charges WHERE id = ?`)

  const selectPendingInit = db.prepare(`
    SELECT * FROM charges
    WHERE status = 'pending' AND provider_ref IS NULL
    ORDER BY created_at ASC
    LIMIT ?
  `)

  const selectBetaDue = db.prepare(`
    SELECT * FROM charges
    WHERE provider = 'PROVIDER_BETA'
      AND status = 'pending'
      AND provider_ref IS NOT NULL
      AND next_poll_at IS NOT NULL
      AND next_poll_at <= ?
    ORDER BY next_poll_at ASC
    LIMIT ?
  `)

  const updateAfterInit = db.prepare(`
    UPDATE charges SET
      provider_ref = @provider_ref,
      initiated_at = @initiated_at,
      next_poll_at = @next_poll_at,
      updated_at = @updated_at
    WHERE id = @id AND provider_ref IS NULL
  `)

  const updateStatusByProviderRef = db.prepare(`
    UPDATE charges SET
      status = @status,
      updated_at = @updated_at,
      next_poll_at = NULL
    WHERE provider_ref = @provider_ref
      AND status = 'pending'
  `)

  const updateBetaPollSchedule = db.prepare(`
    UPDATE charges SET
      poll_attempt = @poll_attempt,
      next_poll_at = @next_poll_at,
      updated_at = @updated_at
    WHERE id = @id
  `)

  const updateBetaTerminal = db.prepare(`
    UPDATE charges SET
      status = @status,
      next_poll_at = NULL,
      updated_at = @updated_at
    WHERE id = @id AND status = 'pending'
  `)

  const updateBetaTimeout = db.prepare(`
    UPDATE charges SET
      status = 'failed',
      error_message = @error_message,
      next_poll_at = NULL,
      updated_at = @updated_at
    WHERE id = @id AND status = 'pending'
  `)

  const updateInitFailure = db.prepare(`
    UPDATE charges SET
      status = 'failed',
      error_message = @error_message,
      updated_at = @updated_at
    WHERE id = @id AND provider_ref IS NULL
  `)

  const rowToCharge = (row) => {
    if (!row) return null
    return {
      id: row.id,
      requestId: row.request_id,
      amount: row.amount,
      phoneNumber: row.phone_number,
      currency: row.currency,
      provider: row.provider,
      status: row.status,
      providerRef: row.provider_ref,
      errorMessage: row.error_message,
      initiatedAt: row.initiated_at,
      nextPollAt: row.next_poll_at,
      pollAttempt: row.poll_attempt,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  return {
    createPendingCharge: (input) => {
      const ts = nowMs()
      const id = randomUUID()
      try {
        insert.run({
          id,
          request_id: input.requestId,
          amount: input.amount,
          phone_number: input.phoneNumber,
          currency: input.currency,
          provider: input.provider,
          status: 'pending',
          created_at: ts,
          updated_at: ts,
        })
        return { created: true, charge: rowToCharge(selectById.get(id)) }
      } catch (e) {
        if (e && e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          const existing = selectByRequestId.get(input.requestId)
          return { created: false, charge: rowToCharge(existing) }
        }
        throw e
      }
    },

    getById: (id) => rowToCharge(selectById.get(id)),

    getByRequestId: (requestId) =>
      rowToCharge(selectByRequestId.get(requestId)),

    listPendingInit: (limit) => selectPendingInit.all(limit).map(rowToCharge),

    listBetaDue: (now, limit) => selectBetaDue.all(now, limit).map(rowToCharge),

    markInitiated: (chargeId, providerRef, nextPollAt) => {
      const ts = nowMs()
      const info = updateAfterInit.run({
        id: chargeId,
        provider_ref: providerRef,
        initiated_at: ts,
        next_poll_at: nextPollAt,
        updated_at: ts,
      })
      return info.changes > 0
    },

    applyWebhookStatus: (providerRef, status) => {
      const ts = nowMs()
      const info = updateStatusByProviderRef.run({
        provider_ref: providerRef,
        status,
        updated_at: ts,
      })
      return info.changes > 0
    },

    rescheduleBetaPoll: (chargeId, pollAttempt, nextPollAt) => {
      const ts = nowMs()
      updateBetaPollSchedule.run({
        id: chargeId,
        poll_attempt: pollAttempt,
        next_poll_at: nextPollAt,
        updated_at: ts,
      })
    },

    completeBeta: (chargeId, status) => {
      const ts = nowMs()
      const info = updateBetaTerminal.run({
        id: chargeId,
        status,
        updated_at: ts,
      })
      return info.changes > 0
    },

    failBetaTimeout: (chargeId, message) => {
      const ts = nowMs()
      const info = updateBetaTimeout.run({
        id: chargeId,
        error_message: message,
        updated_at: ts,
      })
      return info.changes > 0
    },

    failInitiation: (chargeId, message) => {
      const ts = nowMs()
      const info = updateInitFailure.run({
        id: chargeId,
        error_message: message,
        updated_at: ts,
      })
      return info.changes > 0
    },
  }
}
