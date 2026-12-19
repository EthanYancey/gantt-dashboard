import crypto from 'node:crypto';
import { checkoutSubjectForPlan } from './billing-plans.mjs';

function requireString(value, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${field} is required.`);
  return text;
}

function formatTimestamp(date) {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) throw new Error('Invalid Alipay timestamp.');
  const beijing = new Date(value.getTime() + 8 * 60 * 60 * 1000);
  const pad = (part) => String(part).padStart(2, '0');
  return `${beijing.getUTCFullYear()}-${pad(beijing.getUTCMonth() + 1)}-${pad(beijing.getUTCDate())}`
    + ` ${pad(beijing.getUTCHours())}:${pad(beijing.getUTCMinutes())}:${pad(beijing.getUTCSeconds())}`;
}

function yuanFromFen(value) {
  if (!Number.isInteger(value) || value < 0) throw new Error('Invalid order amount.');
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

function fenFromYuan(value) {
  const text = String(value ?? '').trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error('Invalid Alipay amount.');
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const fen = whole * 100 + fraction;
  if (!Number.isSafeInteger(fen)) throw new Error('Alipay amount is out of range.');
  return fen;
}

function canonicalizeParams(params, { includeSignType = false } = {}) {
  return Object.entries(params)
    .filter(([key, value]) => key !== 'sign'
      && (includeSignType || key !== 'sign_type')
      && value !== '')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

function canonicalizeRequestParams(params) {
  return canonicalizeParams(params, { includeSignType: true });
}

function responseCharset(response) {
  const header = String(response?.headers?.get?.('content-type') ?? '');
  const match = /charset\s*=\s*([^;]+)/i.exec(header);
  return (match?.[1] ?? 'utf-8').trim().toLowerCase();
}

function decodeResponse(raw, charset) {
  const label = ['gbk', 'gb2312', 'gb18030'].includes(charset) ? 'gbk' : 'utf-8';
  try {
    return new TextDecoder(label).decode(raw);
  } catch {
    return raw.toString('utf8');
  }
}

function extractRawObjectBytes(raw, key, { gbk = false } = {}) {
  const marker = Buffer.from(JSON.stringify(key), 'ascii');
  const markerIndex = raw.indexOf(marker);
  if (markerIndex < 0) throw new Error('Alipay response node is missing.');
  const colon = raw.indexOf(0x3a, markerIndex + marker.length);
  let start = colon + 1;
  while (start < raw.length && [0x09, 0x0a, 0x0d, 0x20].includes(raw[start])) start += 1;
  if (raw[start] !== 0x7b) throw new Error('Alipay response node is invalid.');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const byte = raw[index];
    if (gbk && byte >= 0x81 && byte <= 0xfe && index + 1 < raw.length) {
      index += 1;
      continue;
    }
    if (escaped) {
      escaped = false;
      continue;
    }
    if (byte === 0x5c) {
      escaped = true;
      continue;
    }
    if (byte === 0x22) {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (byte === 0x7b) depth += 1;
    if (byte === 0x7d) {
      depth -= 1;
      if (depth === 0) return raw.subarray(start, index + 1);
    }
  }
  throw new Error('Alipay response node is truncated.');
}

async function readResponse(response) {
  const raw = Buffer.from(await response.arrayBuffer());
  const charset = responseCharset(response);
  const text = decodeResponse(raw, charset);
  const gbk = ['gbk', 'gb2312', 'gb18030'].includes(charset);
  return { raw, text, gbk };
}

export function createAlipayAdapter({
  appId,
  sellerId,
  merchantPrivateKey,
  alipayPublicKey,
  gateway = 'https://openapi.alipay.com/gateway.do',
  notifyUrl,
  returnUrl,
  now = () => new Date(),
  fetchImpl = fetch,
} = {}) {
  const normalizedAppId = requireString(appId, 'appId');
  const normalizedSellerId = requireString(sellerId, 'sellerId');
  const privateKey = crypto.createPrivateKey(requireString(merchantPrivateKey, 'merchantPrivateKey'));
  const publicKey = crypto.createPublicKey(requireString(alipayPublicKey, 'alipayPublicKey'));
  const normalizedGateway = requireString(gateway, 'gateway');
  const normalizedNotifyUrl = requireString(notifyUrl, 'notifyUrl');
  const normalizedReturnUrl = requireString(returnUrl, 'returnUrl');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl must be a function.');

  return {
    name: 'alipay',

    createCheckout(order) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const plan = requireString(order?.plan, 'order.plan');
      const amountFen = Number(order?.amountFen);
      const currency = requireString(order?.currency, 'order.currency');
      if (currency !== 'CNY') throw new Error('Alipay checkout requires CNY.');
      const bizContent = JSON.stringify({
        out_trade_no: orderId,
        total_amount: yuanFromFen(amountFen),
        subject: checkoutSubjectForPlan(plan),
        product_code: 'FAST_INSTANT_TRADE_PAY',
      });
      const params = {
        app_id: normalizedAppId,
        method: 'alipay.trade.page.pay',
        format: 'JSON',
        charset: 'utf-8',
        sign_type: 'RSA2',
        timestamp: formatTimestamp(now()),
        version: '1.0',
        notify_url: normalizedNotifyUrl,
        return_url: normalizedReturnUrl,
        biz_content: bizContent,
      };
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(canonicalizeRequestParams(params), 'utf8');
      signer.end();
      params.sign = signer.sign(privateKey, 'base64');
      const url = new URL(normalizedGateway);
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
      return {
        checkoutUrl: url.toString(),
        query: params,
      };
    },

    verifyNotification({ rawBody, headers } = {}) {
      const contentType = String(headers?.['content-type'] ?? '').split(';', 1)[0].trim();
      if (contentType !== 'application/x-www-form-urlencoded') {
        throw new Error('Alipay notification content type is invalid.');
      }
      const params = Object.fromEntries(new URLSearchParams(rawBody.toString('utf8')));
      if (params.sign_type !== 'RSA2' || !params.sign) {
        throw new Error('Alipay notification signature is missing.');
      }
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(canonicalizeParams(params), 'utf8');
      verifier.end();
      const valid = verifier.verify(publicKey, Buffer.from(params.sign, 'base64'));
      if (!valid) {
        throw new Error('Alipay notification signature verification failed.');
      }
      if (params.app_id !== normalizedAppId) {
        throw new Error('Alipay notification app id mismatch.');
      }
      if (params.seller_id !== normalizedSellerId) {
        throw new Error('Alipay notification seller id mismatch.');
      }
      const success = params.trade_status === 'TRADE_SUCCESS'
        || params.trade_status === 'TRADE_FINISHED';
      return {
        eventId: requireString(params.notify_id || params.trade_no, 'notify_id'),
        orderId: requireString(params.out_trade_no, 'out_trade_no'),
        transactionId: requireString(params.trade_no, 'trade_no'),
        amountFen: fenFromYuan(params.total_amount),
        currency: 'CNY',
        status: success ? 'succeeded' : 'failed',
      };
    },

    async refund({ order, amountFen, currency = 'CNY', refundId } = {}) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const refundAmount = Number(amountFen);
      const orderAmount = Number(order?.amountFen);
      if (
        !Number.isInteger(refundAmount) || refundAmount < 0
        || !Number.isInteger(orderAmount) || refundAmount > orderAmount
      ) {
        throw new Error('Invalid Alipay refund amount.');
      }
      if (String(currency) !== 'CNY') throw new Error('Alipay refund requires CNY.');
      const params = {
        app_id: normalizedAppId,
        method: 'alipay.trade.refund',
        format: 'JSON',
        charset: 'utf-8',
        sign_type: 'RSA2',
        timestamp: formatTimestamp(now()),
        version: '1.0',
        biz_content: JSON.stringify({
          out_trade_no: orderId,
          refund_amount: yuanFromFen(refundAmount),
          out_request_no: requireString(refundId, 'refundId'),
        }),
      };
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(canonicalizeRequestParams(params), 'utf8');
      signer.end();
      params.sign = signer.sign(privateKey, 'base64');
      const response = await fetchImpl(normalizedGateway, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
      const { raw, text, gbk } = await readResponse(response);
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Alipay refund response was not JSON.');
      }
      const nodeRaw = extractRawObjectBytes(raw, 'alipay_trade_refund_response', { gbk });
      if (!parsed?.sign) throw new Error('Alipay refund response signature is missing.');
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(nodeRaw);
      verifier.end();
      if (!verifier.verify(publicKey, Buffer.from(parsed.sign, 'base64'))) {
        throw new Error('Alipay refund response signature verification failed.');
      }
      if (!response.ok) throw new Error('Alipay refund was rejected.');
      const node = parsed.alipay_trade_refund_response;
      if (node?.code !== '10000') {
        const error = new Error('Alipay refund was rejected.');
        error.providerCode = String(node?.sub_code || node?.code || 'alipay_refund_rejected');
        throw error;
      }
      if (node.out_trade_no !== orderId) throw new Error('Alipay refund order mismatch.');
      if (fenFromYuan(node.refund_fee) !== refundAmount) {
        throw new Error('Alipay refund amount mismatch.');
      }
      return {
        status: 'succeeded',
        providerRefundId: requireString(refundId, 'refundId'),
      };
    },

    async queryPayment({ order } = {}) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const params = {
        app_id: normalizedAppId,
        method: 'alipay.trade.query',
        format: 'JSON',
        charset: 'utf-8',
        sign_type: 'RSA2',
        timestamp: formatTimestamp(now()),
        version: '1.0',
        biz_content: JSON.stringify({ out_trade_no: orderId }),
      };
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(canonicalizeRequestParams(params), 'utf8');
      signer.end();
      params.sign = signer.sign(privateKey, 'base64');
      const response = await fetchImpl(normalizedGateway, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
      const { raw, text, gbk } = await readResponse(response);
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Alipay query response was not JSON.');
      }
      const nodeRaw = extractRawObjectBytes(raw, 'alipay_trade_query_response', { gbk });
      if (!parsed?.sign) throw new Error('Alipay query response signature is missing.');
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(nodeRaw);
      verifier.end();
      if (!verifier.verify(publicKey, Buffer.from(parsed.sign, 'base64'))) {
        throw new Error('Alipay query response signature verification failed.');
      }
      if (!response.ok) throw new Error('Alipay query was rejected.');
      const node = parsed.alipay_trade_query_response;
      if (node?.code !== '10000') throw new Error('Alipay query was rejected.');
      if (node.out_trade_no !== orderId) throw new Error('Alipay query order mismatch.');
      const succeeded = node.trade_status === 'TRADE_SUCCESS'
        || node.trade_status === 'TRADE_FINISHED';
      const transactionId = String(node.trade_no ?? '');
      const amountFen = node.total_amount == null ? 0 : fenFromYuan(node.total_amount);
      return {
        status: succeeded ? 'succeeded' : 'pending',
        eventId: `query:${transactionId || orderId}`,
        transactionId,
        amountFen,
        currency: 'CNY',
      };
    },
  };
}
