// Explicit opt-in. Only these invented observations are submitted to the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const notes = [
  { id: 'n1', type: '假设', text: '两种灯光下，橙色提示卡都更容易被看见。' },
  { id: 'n2', type: '结果', text: '白光下，橙卡比灰卡多被看见 3 次。', parentId: 'n1' },
  { id: 'n3', type: '反例', text: '黄光下，橙卡比灰卡少被看见 2 次。', parentId: 'n1' },
  { id: 'n4', type: '决定', text: '两组方向相反，因此按灯光分别报告。', parentId: 'n3' },
];
const project = { name: '虚构练习', question: '橙卡在不同光线下都更显眼吗？' };

test('已登录的 Codex 能处理虚构笔记，返回可溯源的中文结果', {
  skip: process.env.RUN_CODEX_TEST !== '1',
}, async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'research-live-'));
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    await rm(dataDir, { recursive: true, force: true });
  });
  const [message] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  const url = message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url);
  const read = async () => (await fetch(url + '/api/state')).json();
  assert.deepEqual(await read(), { revision: 0, projects: [], aiAvailable: true }, '需要登录 Codex');
  for (const mode of ['map', 'ask', 'why']) {
    await t.test(mode, async () => {
      const response = await fetch(url + '/api/ai', {
        method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode, notes, project,
          ...(mode === 'ask' && { question: '两组方向一致吗？' }),
          ...(mode === 'why' && { focusId: 'n4' }),
        }),
        signal: AbortSignal.timeout(125000),
      });
      const result = await response.json();
      assert.equal(response.status, 200, result.error);
      const refs = mode === 'map' ? result.steps.flatMap(step => step.refs) : result.refs;
      assert.ok(refs.includes('n2') && refs.includes('n3'), '应能追溯两条相反的结果');
      assert.match(result.summary || result.answer, /[\p{Script=Han}]/u);
      t.diagnostic(JSON.stringify(result));
    });
  }
  assert.deepEqual(await read(), { revision: 0, projects: [], aiAvailable: true });
});
