// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationList } from './NotificationList';
import { AppSettings } from '../types';

/** Nodes send ids this large, as strings. */
const BASE_ID = 91103174001164298n;
const PAGE = 40;

const pageJson = (who: string, from: number, count: number) =>
  `[${Array.from({ length: count }, (_, i) => {
    const n = from + i;
    const date = new Date(Date.now() - n * 1000).toISOString().slice(0, 19);
    return `{"id":"${BASE_ID - BigInt(n) * 1000n}","type":"mention","score":50,"date":"${date}","msg":"@${who}-${n} mentioned you","url":"@${who}-${n}/p"}`;
  }).join(',')}]`;

type Pending = { account: string; lastId?: string; reply: (json: string) => Promise<void> };

describe('NotificationList paging', () => {
  let pending: Pending[];
  let intersect: () => void;
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    pending = [];
    intersect = () => {};
    vi.stubGlobal('chrome', { storage: { local: { set: vi.fn() } } });
    vi.stubGlobal('IntersectionObserver', class {
      private fire: () => void;
      constructor(cb: any) { this.fire = () => cb([{ isIntersecting: true }]); }
      observe() { intersect = this.fire; }
      disconnect() { if (intersect === this.fire) intersect = () => {}; }
    });
    vi.stubGlobal('fetch', (_url: string, init: any) => {
      const { method, params } = JSON.parse(init.body);
      const response = (json: string) => ({ ok: true, status: 200, json: async () => JSON.parse(`{"result":${json}}`) });
      if (method !== 'bridge.account_notifications') return Promise.resolve(response('[]'));
      return new Promise(resolve => pending.push({
        account: params.account,
        lastId: params.last_id,
        reply: json => act(async () => { resolve(response(json)); await new Promise(r => setTimeout(r, 0)); }),
      }));
    });
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const render = (username: string) => act(async () => {
    root.render(<NotificationList username={username} settings={{} as AppSettings} allFrontends={[]} />);
  });
  const authors = () => host.textContent!.match(/@[a-z]+-\d+/g) ?? [];

  it('lists each notification once however the first responses are ordered', async () => {
    await render('alice');
    // Newest request answered first: the order that used to double every row.
    while (pending.length) await pending.pop()!.reply(pageJson('x', 0, PAGE));
    expect(authors()).toHaveLength(PAGE);
    expect(new Set(authors()).size).toBe(PAGE);
  });

  it('requests the first page only once on mount', async () => {
    await render('alice');
    await act(async () => intersect());
    expect(pending.map(p => p.lastId)).toEqual([undefined]);
  });

  it('still loads older pages, dropping a row the node repeats', async () => {
    await render('alice');
    await pending.shift()!.reply(pageJson('x', 0, PAGE));
    await act(async () => intersect());
    expect(pending).toHaveLength(1);
    expect(pending[0].lastId).toBe(String(BASE_ID - BigInt(PAGE - 1) * 1000n));
    await pending.shift()!.reply(pageJson('x', PAGE - 1, 10));
    expect(authors()).toHaveLength(PAGE + 9);
    expect(new Set(authors()).size).toBe(PAGE + 9);
  });

  it('keeps different notifications whose numeric ids round to the same value', async () => {
    const numeric = (json: string) => json.replace(/"id":"\d+"/g, `"id":${BASE_ID}`);
    await render('alice');
    await pending.shift()!.reply(numeric(pageJson('x', 0, PAGE)));
    await act(async () => intersect());
    await pending.shift()!.reply(numeric(pageJson('x', PAGE, 4)));
    expect(new Set(authors()).size).toBe(PAGE + 4);
  });

  it('can still page after switching account while an older page was loading', async () => {
    await render('alice');
    await pending.shift()!.reply(pageJson('alice', 0, PAGE));
    await act(async () => intersect());
    await render('bob');
    await pending.find(p => p.account === 'bob')!.reply(pageJson('bob', 0, PAGE));
    await act(async () => intersect());
    expect(pending.filter(p => p.account === 'bob')).toHaveLength(2);
  });

  it('ignores a slow response for the previous account', async () => {
    await render('alice');
    await render('bob');
    const [alice, bob] = ['alice', 'bob'].map(a => pending.filter(p => p.account === a).pop()!);
    await bob.reply(pageJson('bob', 0, 5));
    await alice.reply(pageJson('alice', 0, 5));
    expect(authors()).toHaveLength(5);
    expect(authors().every(a => a.startsWith('@bob-'))).toBe(true);
  });
});
