import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const port = Number(process.env.PORT || 3000);
const botToken = process.env.CLIENT_BOT_TOKEN || '';
let botUsername = (process.env.CLIENT_BOT_USERNAME || '').replace(/^@/, '');
const adminChatId = process.env.TELEGRAM_ADMIN_ID || '';
const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || createHash('sha256')
  .update(`kira-kp-webhook:${botToken}`)
  .digest('hex');
const publicBaseUrl = (process.env.PUBLIC_BASE_URL || 'https://events.kira-sekira.ru').replace(/\/$/, '');
const kpPdfUrl = process.env.KP_PDF_URL || `${publicBaseUrl}/files/KP_Kira_Schmidt_Korporativy.pdf`;

const isConfigured = () => Boolean(botToken && botUsername && webhookSecret && kpPdfUrl);

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 32_000) throw new Error('payload_too_large');
  }
  return JSON.parse(raw || '{}');
}

async function telegram(method, payload) {
  if (!botToken) throw new Error('bot_not_configured');
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || method);
  return result.result;
}

function clean(value, max = 300) {
  return String(value ?? '').trim().slice(0, max);
}

function validateInquiry(body) {
  const hours = Number(body.hours);
  if (!clean(body.name, 100) || !clean(body.contact, 200)) return false;
  if (![2, 4, 6].includes(hours)) return false;
  if (!['telegram', 'max'].includes(body.messenger)) return false;
  return body.privacyConsent === true;
}

function inquiryText(body) {
  const prices = { 2: '22 000 ₽', 4: '38 000 ₽', 6: '50 000 ₽' };
  return [
    'Новая заявка на коммерческое предложение',
    '',
    `Имя: ${clean(body.name, 100)}`,
    `Пакет: ${Number(body.hours)} часа — ${prices[Number(body.hours)]}`,
    `Дата: ${clean(body.date, 40) || 'не определена'}`,
    `Площадка: ${clean(body.venue, 200) || 'не указана'}`,
    `Канал получения КП: ${body.messenger === 'telegram' ? 'Telegram' : 'Max'}`,
    `Контакт: ${clean(body.contact, 200)}`,
  ].join('\n');
}

async function handleInquiry(req, res) {
  if (req.method === 'GET') {
    return json(res, 200, { configured: isConfigured(), botUsername: isConfigured() ? botUsername : null });
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });

  const body = await readJson(req);
  if (!validateInquiry(body)) return json(res, 400, { error: 'invalid_inquiry' });
  if (!isConfigured()) return json(res, 503, { error: 'bot_not_configured' });

  if (adminChatId) {
    await telegram('sendMessage', { chat_id: adminChatId, text: inquiryText(body) });
  }

  return json(res, 200, {
    ok: true,
    delivery: body.messenger === 'telegram' ? 'bot' : 'manual',
    botUrl: body.messenger === 'telegram' ? `https://t.me/${botUsername}?start=kp` : null,
  });
}

async function handleWebhook(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
  if (!isConfigured()) return json(res, 503, { error: 'bot_not_configured' });
  if (req.headers['x-telegram-bot-api-secret-token'] !== webhookSecret) {
    return json(res, 401, { error: 'invalid_secret' });
  }

  const update = await readJson(req);
  const message = update.message;
  if (!message?.chat?.id) return json(res, 200, { ok: true });

  const text = clean(message.text, 200);
  if (text.startsWith('/start')) {
    await telegram('sendDocument', {
      chat_id: message.chat.id,
      document: kpPdfUrl,
      caption: 'Коммерческое предложение на фотосъёмку корпоратива. Если захотите уточнить детали, ответьте на это сообщение.',
    });
  } else {
    await telegram('sendMessage', {
      chat_id: message.chat.id,
      text: 'Нажмите «Старт» или отправьте /start, чтобы получить коммерческое предложение.',
    });
  }
  return json(res, 200, { ok: true });
}

async function configureWebhook() {
  if (!botToken) {
    console.warn('Telegram KP bot is not configured; API remains unavailable.');
    return;
  }
  if (!botUsername) {
    const bot = await telegram('getMe', {});
    botUsername = bot.username || '';
  }
  if (!isConfigured()) throw new Error('Telegram bot username is unavailable.');
  await telegram('setMyName', { name: 'Кира Шмидт — коммерческое предложение' });
  await telegram('setMyShortDescription', {
    short_description: 'КП на фотосъёмку корпоративов в Москве',
  });
  await telegram('setMyDescription', {
    description: 'Отправляю коммерческое предложение Киры Шмидт на фотосъёмку корпоративов в Москве.',
  });
  await telegram('setWebhook', {
    url: `${publicBaseUrl}/api/telegram/webhook`,
    secret_token: webhookSecret,
    allowed_updates: ['message'],
    drop_pending_updates: false,
  });
  console.log('Telegram webhook configured.');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/health') return json(res, 200, { ok: true, configured: isConfigured() });
    if (url.pathname === '/api/inquiry') return await handleInquiry(req, res);
    if (url.pathname === '/api/telegram/webhook') return await handleWebhook(req, res);
    return json(res, 404, { error: 'not_found' });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: 'internal_error' });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Telegram KP bot listening on ${port}`);
  configureWebhook().catch((error) => console.error('Webhook setup failed:', error));
});

