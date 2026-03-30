import {
  PROVIDER_NAMES,
  initiateProviderCharge,
  pollProviderBeta,
} from './providerRegistry.js';

export const createWorker = ({ repo, config, fetchImpl }) => {
  let timer = null;
  let running = false;

  const runTick = async () => {
    if (running) return;
    running = true;
    try {
      console.log(`[PaymentsWorker] tick start`)
      await processPendingInits();
      await processBetaDue();
    } finally {
      console.log(`[PaymentsWorker] tick end`)
      running = false;
    }
  };

  const processPendingInits = async () => {
    const pending = repo.listPendingInit(8);
    if (pending.length > 0) {
      console.log(`[PaymentsWorker] pending initiations`, { count: pending.length })
    }
    for (const charge of pending) {
      await initiateOne(charge);
    }
  };

  const initiateOne = async (charge) => {
    const body = {
      requestId: charge.requestId,
      amount: charge.amount,
      phoneNumber: charge.phoneNumber,
      currency: charge.currency,
    };
    const baseUrl =
      charge.provider === PROVIDER_NAMES.ALPHA
        ? config.providerAlphaBase
        : config.providerBetaBase;
    try {
      console.log(`[PaymentsWorker] initiate start`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
      })
      const { providerRef } = await initiateProviderCharge(fetchImpl, { baseUrl }, body);
      const now = Date.now();
      const nextPollAt =
        charge.provider === PROVIDER_NAMES.BETA ? now : null;
      const marked = repo.markInitiated(charge.id, providerRef, nextPollAt);
      console.log(`[PaymentsWorker] initiate done`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
        providerRef,
        nextPollAt,
        marked,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[PaymentsWorker] initiate failed`, {
        id: charge.id,
        requestId: charge.requestId,
        provider: charge.provider,
        error: msg,
      })
      repo.failInitiation(charge.id, msg);
    }
  };

  const processBetaDue = async () => {
    const now = Date.now();
    const due = repo.listBetaDue(now, 8);
    if (due.length > 0) {
      console.log(`[PaymentsWorker] beta due`, { count: due.length })
    }
    for (const charge of due) {
      await pollOneBeta(charge, now);
    }
  };

  const pollOneBeta = async (charge, now) => {
    if (
      charge.initiatedAt != null &&
      now - charge.initiatedAt > config.betaPollDeadlineMs
    ) {
      console.warn(`[PaymentsWorker] beta timeout`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        initiatedAt: charge.initiatedAt,
      })
      repo.failBetaTimeout(charge.id, 'Polling timed out');
      return;
    }
    let status;
    try {
      console.log(`[PaymentsWorker] beta poll start`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        attempt: charge.pollAttempt,
      })
      status = await pollProviderBeta(fetchImpl, {
        baseUrl: config.providerBetaBase,
      }, charge.providerRef);
    } catch {
      console.warn(`[PaymentsWorker] beta poll error`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        attempt: charge.pollAttempt,
      })
      scheduleNextPoll(charge, now);
      return;
    }
    if (status === 'successful' || status === 'failed') {
      const updated = repo.completeBeta(charge.id, status);
      console.log(`[PaymentsWorker] beta poll terminal`, {
        id: charge.id,
        requestId: charge.requestId,
        providerRef: charge.providerRef,
        status,
        updated,
      })
      return;
    }
    scheduleNextPoll(charge, now);
  };

  const scheduleNextPoll = (charge, now) => {
    const nextAttempt = charge.pollAttempt + 1;
    const exp = Math.min(nextAttempt - 1, 12);
    const delay = Math.min(
      config.betaPollMaxMs,
      config.betaPollBaseMs * 2 ** exp,
    );
    console.log(`[PaymentsWorker] beta poll schedule`, {
      id: charge.id,
      requestId: charge.requestId,
      providerRef: charge.providerRef,
      nextAttempt,
      delayMs: delay,
    })
    repo.rescheduleBetaPoll(charge.id, nextAttempt, now + delay);
  };

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => {
        runTick().catch(() => {});
      }, config.workerIntervalMs);
      runTick().catch(() => {});
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    runTick,
  };
}
