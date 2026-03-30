import {
  PROVIDER_NAMES,
  initiateProviderCharge,
  pollProviderStatus,
  isPollingProvider,
} from './providerRegistry.js'

export const createWorker = ({ repo, config, fetchImpl }) => {
  let timer = null
  let running = false

  const runTick = async () => {
    if (running) return
    running = true
    try {
      await processPendingInits()
      await processPollDue()
    } finally {
      running = false
    }
  }

  const processPendingInits = async () => {
    const pending = repo.listPendingInit(8)
    if (pending.length > 0) {
      console.log(`[PaymentsWorker] pending initiations`, {
        count: pending.length,
      })
    }
    for (const charge of pending) {
      await initiateOne(charge)
    }
  }

  const initiateOne = async (charge) => {
    const body = {
      requestId: charge.requestId,
      amount: charge.amount,
      phoneNumber: charge.phoneNumber,
      currency: charge.currency,
    }
    const baseUrl =
      charge.provider === PROVIDER_NAMES.ALPHA
        ? config.providerAlphaBase
        : config.providerBetaBase
    try {
      console.log(`[PaymentsWorker] initiate start`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
      })
      const { providerRef } = await initiateProviderCharge(
        fetchImpl,
        { baseUrl },
        body,
      )
      const now = Date.now()
      const nextPollAt = isPollingProvider(charge.provider) ? now : null
      const marked = repo.markInitiated(charge.id, providerRef, nextPollAt)
      console.log(`[PaymentsWorker] initiate done`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
        providerRef,
        nextPollAt,
        marked,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.error(`[PaymentsWorker] initiate failed`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
        error: msg,
      })
      repo.failInitiation(charge.id, msg)
    }
  }

  const processPollDue = async () => {
    const now = Date.now()
    const due = repo.listPollDue(now, 8)
    if (due.length > 0) {
      console.log(`[PaymentsWorker] poll due`, { count: due.length })
    }
    for (const charge of due) {
      await pollOne(charge, now)
    }
  }

  const pollOne = async (charge, now) => {
    if (!isPollingProvider(charge.provider)) {
      return
    }

    if (
      charge.initiatedAt != null &&
      now - charge.initiatedAt > config.betaPollDeadlineMs
    ) {
      console.warn(`[PaymentsWorker] poll timeout`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        initiatedAt: charge.initiatedAt,
        provider: charge.provider,
      })
      repo.failPollTimeout(charge.id, 'Polling timed out')
      return
    }
    let status
    try {
      console.log(`[PaymentsWorker] poll start`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        attempt: charge.pollAttempt,
        provider: charge.provider,
      })
      status = await pollProviderStatus(
        fetchImpl,
        {
          baseUrl: config.providerBetaBase,
        },
        charge.providerRef,
      )
    } catch {
      console.warn(`[PaymentsWorker] poll error`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        attempt: charge.pollAttempt,
        provider: charge.provider,
      })
      scheduleNextPoll(charge, now)
      return
    }
    if (status === 'successful' || status === 'failed') {
      const updated = repo.completePoll(charge.id, status)
      console.log(`[PaymentsWorker] poll terminal`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        status,
        updated,
        provider: charge.provider,
      })
      return
    }
    scheduleNextPoll(charge, now)
  }

  const scheduleNextPoll = (charge, now) => {
    const nextAttempt = charge.pollAttempt + 1
    const exp = Math.min(nextAttempt - 1, 12)
    const delay = Math.min(
      config.betaPollMaxMs,
      config.betaPollBaseMs * 2 ** exp,
    )
    console.log(`[PaymentsWorker] poll schedule`, {
      id: charge.id,
      requestId: charge.requestId,
      providerRef: charge.providerRef,
      nextAttempt,
      delayMs: delay,
    })
    repo.reschedulePoll(charge.id, nextAttempt, now + delay)
  }

  return {
    start() {
      if (timer) return
      timer = setInterval(() => {
        runTick().catch(() => {})
      }, config.workerIntervalMs)
      runTick().catch(() => {})
    },
    stop() {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    },
    runTick,
  }
}
