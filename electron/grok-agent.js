/**
 * xAI Grok fallback when CURSOR_API_KEY is a grok_* token (from console.x.ai).
 * Chat-only: no local tools / file edits like @cursor/sdk.
 */

const XAI_BASE = 'https://api.x.ai/v1';
const DEFAULT_MODEL = 'grok-4-fast-non-reasoning';

async function validateGrokApiKey(apiKey) {
  const key = String(apiKey || '').trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let res;
    try {
      res = await fetch(`${XAI_BASE}/api-key`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const bodyText = await res.text().catch(() => '');
    let body;
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = {};
    }
    const apiErr = body?.error;
    const isBadKey =
      res.status === 401 ||
      res.status === 403 ||
      (res.status === 400 && /incorrect api key/i.test(String(apiErr))) ||
      body?.code === 'invalid-argument';

    if (isBadKey) {
      return {
        ok: false,
        error:
          'Ключ не принят api.x.ai. Создайте новый на console.x.ai → API Keys (не путать с ключами Cursor/OpenAI). Вставьте в .env как CURSOR_API_KEY=grok_…',
      };
    }
    if (!res.ok) {
      return { ok: false, error: `xAI ответил ${res.status}. ${apiErr || 'Попробуйте позже.'}` };
    }
    return { ok: true, message: 'Ключ Grok рабочий — режим xAI (без автоправок файлов)' };
  } catch (err) {
    const msg = err?.message || String(err);
    if (/abort/i.test(msg)) {
      return { ok: false, error: 'Таймаут проверки Grok. Проверьте интернет.' };
    }
    return { ok: false, error: 'Не удалось проверить Grok API. Проверьте сеть / VPN.' };
  }
}

/**
 * @param {{ apiKey: string, prompt: string, sendLog: (t: string) => void, isCancelled: () => boolean, model?: string }} opts
 */
async function runGrokAgentCore(opts) {
  const { apiKey, prompt, sendLog, isCancelled } = opts;
  const model =
    opts.model ||
    (process.env.GROK_MODEL && String(process.env.GROK_MODEL).trim()) ||
    DEFAULT_MODEL;

  sendLog(`🤖 Grok / xAI · модель ${model}\n`);
  sendLog(
    '⚠️ Режим Grok: ответ текстом в лог. Автоправки файлов и инструменты — только с ключом Cursor (crsr_).\n\n',
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 600000);

  try {
    const res = await fetch(`${XAI_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content:
              'Ты Dev Agent: senior инженер. Отвечай по-русски, структурированно. Если не можешь изменить файлы — дай чёткий план и примеры кода.',
          },
          { role: 'user', content: prompt },
        ],
        stream: false,
      }),
      signal: controller.signal,
    });

    if (isCancelled()) {
      return { ok: false, error: 'Остановлено', log: '' };
    }

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = body?.error?.message || body?.error || `HTTP ${res.status}`;
      if (/incorrect api key/i.test(String(errMsg))) {
        return {
          ok: false,
          error:
            'Grok API: неверный ключ. Возьмите новый на https://console.x.ai → API Keys и замените строку в .env.',
        };
      }
      return { ok: false, error: `Grok API: ${errMsg}` };
    }

    const text = body?.choices?.[0]?.message?.content;
    if (text) sendLog(text);
    else sendLog('\n(Пустой ответ от модели)\n');

    return { ok: true, log: text || '' };
  } catch (err) {
    if (isCancelled()) {
      return { ok: false, error: 'Остановлено', log: '' };
    }
    const msg = err?.message || String(err);
    return {
      ok: false,
      error: /abort/i.test(msg) ? 'Таймаут запроса к Grok (10 мин)' : `Grok: ${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { validateGrokApiKey, runGrokAgentCore, DEFAULT_MODEL };