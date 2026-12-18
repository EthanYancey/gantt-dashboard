import crypto from 'node:crypto';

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

function canonicalizeParams(params) {
  return Object.entries(params)
    .filter(([key, value]) => key !== 'sign' && key !== 'sign_type' && value !== '')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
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
} = {}) {
  const normalizedAppId = requireString(appId, 'appId');
  const normalizedSellerId = requireString(sellerId, 'sellerId');
  const privateKey = crypto.createPrivateKey(requireString(merchantPrivateKey, 'merchantPrivateKey'));
  const publicKey = crypto.createPublicKey(requireString(alipayPublicKey, 'alipayPublicKey'));
  const normalizedGateway = requireString(gateway, 'gateway');
  const normalizedNotifyUrl = requireString(notifyUrl, 'notifyUrl');
  const normalizedReturnUrl = requireString(returnUrl, 'returnUrl');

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
        subject: `Gantt Dashboard ${plan} subscription`,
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
      signer.update(canonicalizeParams(params), 'utf8');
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
  };
}
