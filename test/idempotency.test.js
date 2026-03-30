import { test } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { openDatabase } from '../src/db.js';
import { createChargeRepository } from '../src/chargeRepository.js';
import { createApp } from '../src/app.js';
import { createWorker } from '../src/worker.js';

test('same requestId does not call provider /charge twice', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'payments-'));
  const dbPath = path.join(dir, 'test.db');
  const db = openDatabase(dbPath);
  const repo = createChargeRepository(db);

  let chargePosts = 0;
  const mockFetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/charge') && init?.method === 'POST') {
      chargePosts += 1;
      return new Response(
        JSON.stringify({ providerRef: 'prov-ref-test', status: 'pending' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('not found', { status: 404 });
  };

  const config = {
    providerAlphaBase: 'http://mock.local:4001',
    providerBetaBase: 'http://mock.local:4002',
    workerIntervalMs: 10_000,
    betaPollBaseMs: 50,
    betaPollMaxMs: 100,
    betaPollDeadlineMs: 5000,
  };

  const app = createApp({ repo });
  const worker = createWorker({ repo, config, fetchImpl: mockFetch });

  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const { port } = server.address();

  try {
    const body = {
      amount: 10,
      phoneNumber: '+254700000000',
      currency: 'KES',
      provider: 'PROVIDER_ALPHA',
      requestId: 'idempotency-key-1',
    };
    const r1 = await fetch(`http://127.0.0.1:${port}/charges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.strictEqual(r1.status, 201);

    const r2 = await fetch(`http://127.0.0.1:${port}/charges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.strictEqual(r2.status, 200);

    await worker.runTick();

    assert.strictEqual(
      chargePosts,
      1,
      'duplicate requestId must not trigger a second provider charge',
    );

    const j1 = await r1.json();
    const j2 = await r2.json();
    assert.strictEqual(j1.id, j2.id);
    assert.strictEqual(j1.requestId, j2.requestId);
  } finally {
    server.close();
    worker.stop();
    db.close();
  }
});
