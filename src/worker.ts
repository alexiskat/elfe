import type { Env } from './types';

export default {
  async fetch(_req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    return new Response('<!doctype html><h1>elfe</h1>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  },
};
