/**
 * Adding a provider: implement initiate(), register name here.
 * Alpha finalizes via webhook; Beta uses pollBeta() from the worker.
 */
export const PROVIDER_NAMES = Object.freeze({
  ALPHA: 'PROVIDER_ALPHA',
  BETA: 'PROVIDER_BETA',
})

export const isValidProviderName = (name) => {
  return name === PROVIDER_NAMES.ALPHA || name === PROVIDER_NAMES.BETA
}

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

export const pollProviderBeta = async (fetchImpl, { baseUrl }, providerRef) => {
  const res = await fetchImpl(`${baseUrl}/status/${providerRef}`, {
    method: 'GET',
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`Beta status not JSON (${res.status})`)
  }
  if (!res.ok) {
    throw new Error(data?.error || `Beta status error ${res.status}`)
  }
  return data.status
}
