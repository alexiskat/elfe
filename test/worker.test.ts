import { it, expect } from 'vitest';
import worker from '../src/worker';
import type { Env } from '../src/types';

it('GET / returns 200 html', async () => {
  const res = await worker.fetch(new Request('https://elfe.cc/'), {} as Env, {} as ExecutionContext);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/html');
});
