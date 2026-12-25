import assert from 'node:assert/strict';
import test from 'node:test';
import OpenAI from 'openai';
import { CHAT_LIMITS, createChatHandler, createRateLimiter, parseChatBody, withModelFallback, type ChatStream } from '../server/chat/handler';
import { KNOWLEDGE } from '../server/chat/knowledge';
import { DESCRIBED_REPOS, newProjectsSection, technologyIndex } from '../server/chat/projects';
import { REPO_STACKS } from '../src/data/repoStacks';
import { buildTurns, linkify } from '../src/lib/chat';

const ORIGIN = 'https://kavisha.online';

function post(body: unknown, headers: Record<string, string> = { origin: ORIGIN }) {
  return new Request(`${ORIGIN}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const ask = (content = 'What has he built?') => ({ messages: [{ role: 'user', content }] });

// A stand-in for the model stream: yields text, then how the answer ended.
function fakeStream(texts: string[], reason: 'stop' | 'refusal' | 'length' = 'stop', failAfter?: number) {
  let aborted = false;
  const stream: ChatStream = {
    async *[Symbol.asyncIterator]() {
      for (const [i, text] of texts.entries()) {
        if (failAfter === i) throw new Error('network down');
        yield { type: 'text', text };
      }
      yield { type: 'end', reason };
    },
    abort: () => {
      aborted = true;
    },
  };
  return { stream, wasAborted: () => aborted };
}

function handlerWith(stream: ChatStream | null, allow = () => true) {
  return createChatHandler({ startStream: () => stream, allow });
}

test('parseChatBody accepts an alternating conversation ending on the visitor', () => {
  const result = parseChatBody({
    messages: [
      { role: 'user', content: ' Hi ' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'Projects?' },
    ],
  });
  assert.deepEqual(result, {
    turns: [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'Projects?' },
    ],
  });
});

test('parseChatBody rejects malformed conversations', () => {
  const bad = [
    null,
    {},
    { messages: 'hi' },
    { messages: [] },
    { messages: [{ role: 'system', content: 'x' }] },
    { messages: [{ role: 'user', content: 42 }] },
    { messages: [{ role: 'user', content: '   ' }] },
    { messages: [{ role: 'user', content: 'x'.repeat(CHAT_LIMITS.maxUserChars + 1) }] },
    { messages: [{ role: 'assistant', content: 'hi' }, { role: 'user', content: 'x' }] },
    { messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }] },
    { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] },
  ];
  for (const body of bad) assert.ok('error' in parseChatBody(body), JSON.stringify(body));
});

test('parseChatBody keeps only the latest turns, starting on a visitor message', () => {
  const messages = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  const result = parseChatBody({ messages });
  assert.ok('turns' in result);
  assert.ok(result.turns.length <= CHAT_LIMITS.maxTurns);
  assert.equal(result.turns[0].role, 'user');
  assert.equal(result.turns.at(-1)?.content, 'm14');
});

test('createRateLimiter allows a burst, then blocks until the window passes', () => {
  let now = 0;
  const allow = createRateLimiter(2, 1000, () => now);
  assert.equal(allow('a'), true);
  assert.equal(allow('a'), true);
  assert.equal(allow('a'), false);
  assert.equal(allow('b'), true);
  now = 1000;
  assert.equal(allow('a'), true);
});

test('the handler rejects bad requests before calling the model', async () => {
  let called = false;
  const handler = createChatHandler({
    startStream: () => {
      called = true;
      return null;
    },
    allow: () => true,
  });
  const cases: [Request, number][] = [
    [new Request(`${ORIGIN}/api/chat`), 405],
    [post(ask(), {}), 403],
    [post(ask(), { origin: 'https://evil.example' }), 403],
    [post('{not json'), 400],
    [post({ messages: [] }), 400],
    [post('x'.repeat(CHAT_LIMITS.maxBodyBytes + 1)), 413],
  ];
  for (const [request, status] of cases) assert.equal((await handler(request)).status, status);
  assert.equal(called, false);
});

test('the handler returns 429 when the visitor is over the limit', async () => {
  const response = await handlerWith(null, () => false)(post(ask()));
  assert.equal(response.status, 429);
});

test('the handler returns 503 when no API key is configured', async (t) => {
  t.mock.method(console, 'error', () => {});
  const response = await handlerWith(null)(post(ask()));
  assert.equal(response.status, 503);
  assert.match(((await response.json()) as { error: string }).error, /unavailable/);
});

test('the handler streams the answer as plain text', async () => {
  const { stream } = fakeStream(['Kavisha built ', 'Mazora Network.']);
  const response = await handlerWith(stream)(post(ask()));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/plain/);
  assert.equal(await response.text(), 'Kavisha built Mazora Network.');
});

test('the handler replaces a refusal with a friendly redirect', async () => {
  const { stream } = fakeStream([], 'refusal');
  const text = await (await handlerWith(stream)(post(ask()))).text();
  assert.match(text, /can't help with that/);
});

test('the handler marks an answer cut off at the length limit', async () => {
  const { stream } = fakeStream(['A long answer'], 'length');
  assert.equal(await (await handlerWith(stream)(post(ask()))).text(), 'A long answer…');
});

test('the handler ends a failed stream with the fallback message', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { stream } = fakeStream(['Partial ', 'answer'], 'stop', 1);
  const text = await (await handlerWith(stream)(post(ask()))).text();
  assert.match(text, /^Partial \n\nSorry, the assistant is unavailable/);
});

test('buildTurns sends completed exchanges and drops failed ones', () => {
  const turns = buildTurns(
    [
      { role: 'user', content: 'Q1' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'Q2' },
      { role: 'assistant', content: 'Oops', failed: true },
    ],
    'Q3',
  );
  assert.deepEqual(turns, [
    { role: 'user', content: 'Q1' },
    { role: 'assistant', content: 'A1' },
    { role: 'user', content: 'Q3' },
  ]);
});

test('buildTurns caps the history and starts on a visitor message', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }) as const);
  const turns = buildTurns(history, 'last');
  assert.ok(turns.length <= 12);
  assert.equal(turns[0].role, 'user');
  assert.equal(turns.at(-1)?.content, 'last');
});

test('linkify turns URLs and emails into links, leaving punctuation out', () => {
  assert.deepEqual(linkify('See https://kavisha.online. Or email a.b@gmail.com!'), [
    { type: 'text', text: 'See ' },
    { type: 'link', text: 'https://kavisha.online', href: 'https://kavisha.online' },
    { type: 'text', text: '. Or email ' },
    { type: 'link', text: 'a.b@gmail.com', href: 'mailto:a.b@gmail.com' },
    { type: 'text', text: '!' },
  ]);
  assert.deepEqual(linkify('No links here'), [{ type: 'text', text: 'No links here' }]);
});

const apiError = (status: number, code: string) =>
  OpenAI.APIError.generate(status, { error: { code, message: code } }, undefined, new Headers());

test('withModelFallback moves to the next model only when one is retired', async (t) => {
  t.mock.method(console, 'error', () => {});
  const tried: string[] = [];
  const answer = await withModelFallback(['old', 'old', 'new', 'unused'], async (model) => {
    tried.push(model);
    if (model === 'old') throw apiError(404, 'model_not_found');
    return model;
  });
  assert.equal(answer, 'new');
  assert.deepEqual(tried, ['old', 'new']);
});

test('withModelFallback does not retry other errors, and reports the last retired model', async (t) => {
  t.mock.method(console, 'error', () => {});
  let calls = 0;
  const failWith = (status: number, code: string) => async () => {
    calls += 1;
    throw apiError(status, code);
  };
  await assert.rejects(withModelFallback(['a', 'b'], failWith(429, 'insufficient_quota')), { status: 429 });
  assert.equal(calls, 1);
  await assert.rejects(withModelFallback(['a', 'b'], failWith(404, 'model_not_found')), { status: 404 });
  assert.equal(calls, 3);
});

test('the chatbot learns about a new repo from the daily snapshot, without repeating described ones', () => {
  const section = newProjectsSection(
    [
      { name: 'Brakmasra', description: 'Storefront', homepage: null },
      { name: 'new-idea_app', description: 'A new idea.', homepage: 'https://new.example/' },
      { name: 'quiet', description: null, homepage: null },
    ],
    { 'new-idea_app': { allLanguages: ['Go', 'CSS'] } },
  );
  assert.doesNotMatch(section, /Brakmasra/);
  assert.match(section, /- new idea app \(https:\/\/new\.example\/\): A new idea\. Languages: Go, CSS\./);
  assert.match(section, /- quiet: no description published yet\.$/);
  assert.equal(newProjectsSection([]), '');
});

test("each described repo has a knowledge entry that lists the site's stack for it", () => {
  const lines = KNOWLEDGE.split('\n');
  for (const [repo, title] of Object.entries(DESCRIBED_REPOS)) {
    const entry = lines.find((line) => line.startsWith(`- ${title}`))?.toLowerCase();
    assert.ok(entry, `no knowledge entry for ${repo}`);
    const missing = (REPO_STACKS[repo] ?? []).filter((tech) => !entry.includes(tech.toLowerCase()));
    assert.deepEqual(missing, [], `${title} is missing tech in knowledge.ts`);
  }
});

test('technologyIndex lists each technology with the projects that use it', () => {
  const index = technologyIndex(
    [{ name: 'Brakmasra' }, { name: 'new-idea_app', homepage: 'https://new-idea.vercel.app/' }],
    { brakmasra: ['Next.js'] },
    { brakmasra: { allLanguages: ['TypeScript', 'Shell'] }, 'new-idea_app': { allLanguages: ['TypeScript', 'Jupyter Notebook'] } },
  );
  assert.deepEqual(index.trim().split('\n'), [
    '## Projects by technology',
    '- Jupyter: new idea app',
    '- Next.js: Brakmasra',
    '- React: Brakmasra',
    '- TypeScript: Brakmasra; new idea app',
    '- Vercel: new idea app',
  ]);
  assert.equal(technologyIndex([]), '');
});
