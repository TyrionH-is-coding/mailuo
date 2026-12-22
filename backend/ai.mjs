import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HttpError, check } from './errors.mjs';
import { prepare } from './research.mjs';

const disabled = [
  'shell_tool', 'shell_snapshot', 'shell_snapshot_v2', 'view_image', 'hooks', 'apps', 'plugins',
  'browser_use', 'browser_use_external', 'computer_use', 'image_generation', 'js_repl', 'code_mode',
  'multi_agent', 'multi_agent_v2', 'memories',
];
const unavailable = '本机 Codex 不可用，请检查安装和登录状态后重启服务。';
const failed = 'Codex 分析失败，请检查登录状态、网络和可用额度后重试。';
class NonTextResponse extends HttpError {
  constructor() { super(502, 'AI 返回了文本分析以外的操作请求，已中止。'); }
}

// Keep credentials and arbitrary configuration out of the child environment.
// The CLI itself uses its normal login store. No prompt text appears in argv.
function cliEnvironment() {
  const allow = ['PATH', 'HOME', 'CODEX_HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG', 'LC_ALL'];
  return Object.fromEntries(allow.filter(key => process.env[key]).map(key => [key, process.env[key]]));
}

function execute(env, cwd, schema, request, signal) {
  const args = [
    '--no-daemon', '-a', 'never', 'exec', '--ephemeral', '--skip-git-repo-check',
    '--sandbox', 'read-only', '--ignore-user-config', '--ignore-rules',
    ...disabled.flatMap(name => ['--disable', name]),
    '-c', 'web_search="disabled"', '-c', 'mcp_servers={}', '-c', 'project_doc_max_bytes=0',
    '-c', 'skills.include_instructions=false', '-c', 'skills.bundled.enabled=false',
    '-c', 'history.persistence="none"', '-c', 'sqlite_home=' + JSON.stringify(dirname(cwd)),
    '-c', 'analytics.enabled=false', '-c', 'feedback.enabled=false',
    '-c', 'shell_environment_policy.inherit="none"', '-c', 'model_reasoning_effort="low"',
    '-c', 'developer_instructions=' + JSON.stringify(request.instructions),
    '--json', '--output-schema', schema, '-',
  ];
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn('codex', args, {
      cwd, env, stdio: ['pipe', 'pipe', 'ignore'], detached: process.platform !== 'win32',
    });
    let buffer = '', result, failure;
    let outputBytes = 0;
    function stop(error) {
      if (failure) return;
      failure = error;
      if (!child.pid) return;
      // The npm wrapper starts a native child. Cancel the entire process group.
      try {
        if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {}
    }
    const abort = () => stop(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    child.once('error', () => stop(new HttpError(503, unavailable)));
    child.stdin.on('error', () => stop(new HttpError(502, failed)));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > 2 * 1024 * 1024) return stop(new HttpError(502, 'AI 输出过长，请缩小分析范围。'));
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const { type, item } = JSON.parse(line);
          if (item && !['agent_message', 'reasoning'].includes(item.type)) {
            return stop(new NonTextResponse());
          }
          if (type === 'item.completed' && item?.type === 'agent_message') result = item.text;
        } catch {
          return stop(new HttpError(502, failed));
        }
      }
    });
    child.once('close', code => {
      signal.removeEventListener('abort', abort);
      if (failure) return reject(failure);
      if (code !== 0 || !result) return reject(new HttpError(502, failed));
      try {
        resolve(JSON.parse(result));
      } catch {
        reject(new HttpError(502, 'AI 未返回有效的结构化结果，请重试。'));
      }
    });
    child.stdin.end(request.prompt);
  });
}

export function createAI() {
  const env = cliEnvironment();
  const available = spawnSync('codex', ['login', 'status'], {
    env, stdio: 'ignore', timeout: 5000, cwd: tmpdir(),
  }).status === 0;
  let active = 0;
  return {
    available,
    async run(input, signal) {
      const request = prepare(input);
      check(available, unavailable, 503);
      check(active < 2, '已有两项分析进行中，请稍后重试。', 429);
      const timeout = AbortSignal.timeout(120000);
      const cancel = AbortSignal.any([timeout, signal]);
      active++;
      let directory;
      try {
        directory = await mkdtemp(join(tmpdir(), 'research-map-'));
        const cwd = join(directory, 'empty');
        const schema = join(directory, 'schema.json');
        await mkdir(cwd, { mode: 0o700 });
        await writeFile(schema, JSON.stringify(request.schema), { mode: 0o600 });
        try {
          return request.validate(await execute(env, cwd, schema, request, cancel));
        } catch (error) {
          if (!(error instanceof NonTextResponse) || input.mode !== 'term' || cancel.aborted) throw error;
          // The rejected process has exited. Retry only the selected word in a
          // new session, with the same restrictions, timeout and event filter.
          const retry = {...request, instructions: request.instructions +
            '本次仅填写词典的 definition 字段。只凭已有知识释义。遇到不确定的词，直接说明需要补充语境。禁止检索、列计划、操作文件或调用工具。'};
          try {
            return retry.validate(await execute(env, cwd, schema, retry, cancel));
          } catch (again) {
            if (again instanceof NonTextResponse) throw new HttpError(502, '自动重试后仍未得到纯文本释义。可以自己填写，或稍后再试。');
            throw again;
          }
        }
      } catch (error) {
        if (cancel.aborted) {
          if (timeout.aborted) throw new HttpError(504, 'AI 分析超时，请稍后重试。');
          throw new HttpError(503, '本次 AI 分析已取消。');
        }
        throw error;
      } finally {
        active--;
        if (directory) await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
