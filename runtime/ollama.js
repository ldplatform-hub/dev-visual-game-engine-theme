// 本地 Ollama 客户端。只走本机，不连云端。
// 用法：node runtime/ollama.js "你好"

const DEFAULT_ENDPOINT = 'http://127.0.0.1:11434';
const DEFAULT_MODEL = 'qwen2.5-coder:7b';

/**
 * 以流式关闭的方式调用 /api/chat。
 * @param {object} opts
 * @param {Array<{role:string, content:string}>} opts.messages
 * @param {string} [opts.model]
 * @param {string} [opts.endpoint]
 * @param {number} [opts.temperature]
 */
async function chat({ messages, model = DEFAULT_MODEL, endpoint = DEFAULT_ENDPOINT, temperature = 0.2 }) {
  const res = await fetch(`${endpoint}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: false, options: { temperature } }),
  });

  if (!res.ok) {
    throw new Error(`Ollama 返回 ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  return data.message?.content ?? '';
}

/**
 * 用 agent 的边界提示词组装系统消息。
 * 同一模型，不同边界 —— 这就是区分 Agent 的唯一手段。
 * @param {{boundaryText: string}} agent
 * @param {string} userText
 */
function buildMessages(agent, userText) {
  return [
    { role: 'system', content: agent.boundaryText },
    { role: 'user', content: userText },
  ];
}

async function listModels(endpoint = DEFAULT_ENDPOINT) {
  const res = await fetch(`${endpoint}/api/tags`);
  if (!res.ok) throw new Error(`Ollama 返回 ${res.status}`);
  const data = await res.json();
  return (data.models ?? []).map((m) => m.name);
}

module.exports = { chat, buildMessages, listModels, DEFAULT_ENDPOINT, DEFAULT_MODEL };

if (require.main === module) {
  const text = process.argv.slice(2).join(' ') || '你好，用一句中文回答。';
  chat({ messages: [{ role: 'user', content: text }] })
    .then((out) => console.log(out))
    .catch((err) => {
      console.error('调用失败：', err.message);
      console.error('先确认 `ollama serve` 已启动，模型名在 runtime/agents.json 里。');
      process.exitCode = 1;
    });
}
