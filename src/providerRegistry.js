/**
 * Adding a provider: implement initiate(), register name here.
 * Alpha finalizes via webhook; Beta uses pollBeta() from the worker.
 */
export const PROVIDER_NAMES = Object.freeze({
  ALPHA: 'PROVIDER_ALPHA',
  BETA: 'PROVIDER_BETA',
})

export const ALLOWED_PROVIDERS = Object.freeze([
  PROVIDER_NAMES.ALPHA,
  PROVIDER_NAMES.BETA,
])

const POLLING_PROVIDERS = new Set([PROVIDER_NAMES.BETA])

export const isValidProviderName = (name) => {
  return name === PROVIDER_NAMES.ALPHA || name === PROVIDER_NAMES.BETA
}

export const isPollingProvider = (name) => POLLING_PROVIDERS.has(name)

export const initiateProviderCharge = async (fetchImpl, { baseUrl }, body) => {
  const res = await fetchImpl(`${baseUrl}/charge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Provider response not JSON (${res.status})`)
  }
  if (!res.ok) {
    throw new Error(data?.error || `Provider error ${res.status}`)
  }
  if (!data.providerRef) {
    throw new Error('Provider response missing providerRef')
  }
  return { providerRef: data.providerRef, rawStatus: data.status }
}

export const pollProviderStatus = async (
  fetchImpl,
  { baseUrl },
  providerRef,
) => {
  const res = await fetchImpl(`${baseUrl}/status/${providerRef}`, {
    method: 'GET',
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Provider status not JSON (${res.status})`)
  }
  if (!res.ok) {
    throw new Error(data?.error || `Provider status error ${res.status}`)
  }
  return data.status
}
