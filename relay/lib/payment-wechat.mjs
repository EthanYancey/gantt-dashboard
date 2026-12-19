import crypto from 'node:crypto';
import { checkoutSubjectForPlan } from './billing-plans.mjs';

function requireString(value, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${field} is required.`);
  return text;
}

function signMerchantRequest({
  method,
  pathname,
  timestamp,
  nonce,
  body,
  privateKey,
}) {
  const message = `${method}\n${pathname}\n${timestamp}\n${nonce}\n${body}\n`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(message, 'utf8');
  signer.end();
  return signer.sign(privateKey, 'base64');
}

function verifyWechatSignature({
  publicKey,
  timestamp,
  nonce,
  signature,
  rawBody,
}) {
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${timestamp}\n${nonce}\n${rawBody}\n`, 'utf8');
  verifier.end();
  return verifier.verify(publicKey, Buffer.from(signature, 'base64'));
}

export function createWechatPayAdapter({
  appId,
  mchId,
  merchantSerialNo,
  merchantPrivateKey,
  apiV3Key,
  wechatPayPublicKey,
  wechatPayPublicKeySerial,
  notifyUrl,
  apiBase = 'https://api.mch.weixin.qq.com',
  now = () => new Date(),
  maxNotificationAgeSeconds = 300,
  randomBytes = crypto.randomBytes,
  fetchImpl = fetch,
} = {}) {
  const normalizedAppId = requireString(appId, 'appId');
  const normalizedMchId = requireString(mchId, 'mchId');
  const normalizedSerialNo = requireString(merchantSerialNo, 'merchantSerialNo');
  const privateKey = crypto.createPrivateKey(requireString(merchantPrivateKey, 'merchantPrivateKey'));
  const platformKey = crypto.createPublicKey(requireString(wechatPayPublicKey, 'wechatPayPublicKey'));
  const normalizedPlatformSerial = requireString(
    wechatPayPublicKeySerial,
    'wechatPayPublicKeySerial',
  );
  const normalizedNotifyUrl = requireString(notifyUrl, 'notifyUrl');
  const normalizedApiBase = requireString(apiBase, 'apiBase').replace(/\/+$/u, '');
  const normalizedApiV3Key = Buffer.from(requireString(apiV3Key, 'apiV3Key'), 'utf8');
  if (normalizedApiV3Key.length !== 32) {
    throw new Error('WeChat Pay API v3 key must be exactly 32 bytes.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl must be a function.');

  return {
    name: 'wechat',

    async createCheckout(order) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const plan = requireString(order?.plan, 'order.plan');
      const amountFen = Number(order?.amountFen);
      if (!Number.isInteger(amountFen) || amountFen < 0) {
        throw new Error('Invalid order amount.');
      }
      const currency = requireString(order?.currency, 'order.currency');
      if (currency !== 'CNY') throw new Error('WeChat Pay checkout requires CNY.');
      const pathname = '/v3/pay/transactions/native';
      const body = JSON.stringify({
        appid: normalizedAppId,
        mchid: normalizedMchId,
        description: checkoutSubjectForPlan(plan),
        out_trade_no: orderId,
        notify_url: normalizedNotifyUrl,
        amount: {
          total: amountFen,
          currency,
        },
      });
      const bytes = randomBytes(16);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 16) {
        throw new Error('WeChat Pay nonce source must return 16 bytes.');
      }
      const nonce = bytes.toString('base64url');
      const timestamp = String(Math.floor(new Date(now()).getTime() / 1000));
      const signature = signMerchantRequest({
        method: 'POST',
        pathname,
        timestamp,
        nonce,
        body,
        privateKey,
      });
      const authorization = 'WECHATPAY2-SHA256-RSA2048 '
        + `mchid="${normalizedMchId}",nonce_str="${nonce}",timestamp="${timestamp}",`
        + `serial_no="${normalizedSerialNo}",signature="${signature}"`;
      const response = await fetchImpl(`${normalizedApiBase}${pathname}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization,
          'content-type': 'application/json',
        },
        body,
      });
      const responseText = await response.text();
      const responseTimestamp = requireString(
        response.headers.get('wechatpay-timestamp'),
        'wechatpay-timestamp',
      );
      const responseNonce = requireString(
        response.headers.get('wechatpay-nonce'),
        'wechatpay-nonce',
      );
      const responseSignature = requireString(
        response.headers.get('wechatpay-signature'),
        'wechatpay-signature',
      );
      const responseSerial = requireString(
        response.headers.get('wechatpay-serial'),
        'wechatpay-serial',
      );
      if (responseSerial !== normalizedPlatformSerial) {
        throw new Error('WeChat Pay response public-key serial mismatch.');
      }
      if (!verifyWechatSignature({
        publicKey: platformKey,
        timestamp: responseTimestamp,
        nonce: responseNonce,
        signature: responseSignature,
        rawBody: responseText,
      })) {
        throw new Error('WeChat Pay response signature verification failed.');
      }
      let payload;
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new Error('WeChat Pay checkout response was not JSON.');
      }
      if (!response.ok || !payload?.code_url) {
        throw new Error('WeChat Pay checkout was rejected.');
      }
      return {
        qrPayload: payload.code_url,
      };
    },

    async refund({ order, amountFen, currency = 'CNY', refundId } = {}) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const total = Number(order?.amountFen);
      const refundAmount = Number(amountFen);
      if (
        !Number.isInteger(total) || total < 0
        || !Number.isInteger(refundAmount) || refundAmount < 0
        || refundAmount > total
      ) {
        throw new Error('Invalid WeChat refund amount.');
      }
      const normalizedCurrency = requireString(currency, 'currency');
      if (normalizedCurrency !== 'CNY') throw new Error('WeChat refund requires CNY.');
      const pathname = '/v3/refund/domestic/refunds';
      const body = JSON.stringify({
        out_trade_no: orderId,
        out_refund_no: requireString(refundId, 'refundId'),
        amount: {
          refund: refundAmount,
          total,
          currency: normalizedCurrency,
        },
      });
      const bytes = randomBytes(16);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 16) {
        throw new Error('WeChat Pay nonce source must return 16 bytes.');
      }
      const nonce = bytes.toString('base64url');
      const timestamp = String(Math.floor(new Date(now()).getTime() / 1000));
      const signature = signMerchantRequest({
        method: 'POST',
        pathname,
        timestamp,
        nonce,
        body,
        privateKey,
      });
      const response = await fetchImpl(`${normalizedApiBase}${pathname}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization: 'WECHATPAY2-SHA256-RSA2048 '
            + `mchid="${normalizedMchId}",nonce_str="${nonce}",timestamp="${timestamp}",`
            + `serial_no="${normalizedSerialNo}",signature="${signature}"`,
          'content-type': 'application/json',
        },
        body,
      });
      const responseText = await response.text();
      const responseSerial = requireString(response.headers.get('wechatpay-serial'), 'wechatpay-serial');
      if (responseSerial !== normalizedPlatformSerial) {
        throw new Error('WeChat Pay response public-key serial mismatch.');
      }
      if (!verifyWechatSignature({
        publicKey: platformKey,
        timestamp: requireString(response.headers.get('wechatpay-timestamp'), 'wechatpay-timestamp'),
        nonce: requireString(response.headers.get('wechatpay-nonce'), 'wechatpay-nonce'),
        signature: requireString(response.headers.get('wechatpay-signature'), 'wechatpay-signature'),
        rawBody: responseText,
      })) {
        throw new Error('WeChat Pay response signature verification failed.');
      }
      let payload;
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new Error('WeChat Pay refund response was not JSON.');
      }
      if (!response.ok) throw new Error('WeChat Pay refund was rejected.');
      const status = payload?.status === 'SUCCESS'
        ? 'succeeded'
        : payload?.status === 'PROCESSING' ? 'pending' : 'failed';
      return {
        status,
        providerRefundId: requireString(payload?.refund_id, 'refund_id', 256),
      };
    },

    async queryPayment({ order } = {}) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const pathWithQuery = `/v3/pay/transactions/out-trade-no/${encodeURIComponent(orderId)}`
        + `?mchid=${encodeURIComponent(normalizedMchId)}`;
      const bytes = randomBytes(16);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 16) {
        throw new Error('WeChat Pay nonce source must return 16 bytes.');
      }
      const nonce = bytes.toString('base64url');
      const timestamp = String(Math.floor(new Date(now()).getTime() / 1000));
      const signature = signMerchantRequest({
        method: 'GET',
        pathname: pathWithQuery,
        timestamp,
        nonce,
        body: '',
        privateKey,
      });
      const response = await fetchImpl(`${normalizedApiBase}${pathWithQuery}`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: 'WECHATPAY2-SHA256-RSA2048 '
            + `mchid="${normalizedMchId}",nonce_str="${nonce}",timestamp="${timestamp}",`
            + `serial_no="${normalizedSerialNo}",signature="${signature}"`,
        },
      });
      const responseText = await response.text();
      if (requireString(response.headers.get('wechatpay-serial'), 'wechatpay-serial') !== normalizedPlatformSerial) {
        throw new Error('WeChat Pay response public-key serial mismatch.');
      }
      if (!verifyWechatSignature({
        publicKey: platformKey,
        timestamp: requireString(response.headers.get('wechatpay-timestamp'), 'wechatpay-timestamp'),
        nonce: requireString(response.headers.get('wechatpay-nonce'), 'wechatpay-nonce'),
        signature: requireString(response.headers.get('wechatpay-signature'), 'wechatpay-signature'),
        rawBody: responseText,
      })) {
        throw new Error('WeChat Pay response signature verification failed.');
      }
      if (!response.ok) throw new Error('WeChat Pay query was rejected.');
      let payload;
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new Error('WeChat Pay query response was not JSON.');
      }
      if (payload.appid !== normalizedAppId || payload.mchid !== normalizedMchId) {
        throw new Error('WeChat Pay query merchant identity mismatch.');
      }
      if (payload.out_trade_no !== orderId) throw new Error('WeChat Pay query order mismatch.');
      const amount = payload.amount ?? {};
      if (!Number.isInteger(amount.total) || amount.total < 0) {
        throw new Error('WeChat Pay query amount is invalid.');
      }
      const succeeded = payload.trade_state === 'SUCCESS';
      const transactionId = String(payload.transaction_id ?? '');
      return {
        status: succeeded ? 'succeeded' : 'pending',
        eventId: `query:${transactionId || orderId}`,
        transactionId: requireString(transactionId, 'transaction_id'),
        amountFen: amount.total,
        currency: requireString(amount.currency, 'amount.currency').toUpperCase(),
      };
    },

    async queryRefund({ order, refundId } = {}) {
      const orderId = requireString(order?.orderId, 'order.orderId');
      const refundNo = requireString(refundId, 'refundId');
      const pathname = `/v3/refund/domestic/refunds/${encodeURIComponent(refundNo)}`;
      const bytes = randomBytes(16);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 16) {
        throw new Error('WeChat Pay nonce source must return 16 bytes.');
      }
      const nonce = bytes.toString('base64url');
      const timestamp = String(Math.floor(new Date(now()).getTime() / 1000));
      const signature = signMerchantRequest({
        method: 'GET',
        pathname,
        timestamp,
        nonce,
        body: '',
        privateKey,
      });
      const response = await fetchImpl(`${normalizedApiBase}${pathname}`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          authorization: 'WECHATPAY2-SHA256-RSA2048 '
            + `mchid="${normalizedMchId}",nonce_str="${nonce}",timestamp="${timestamp}",`
            + `serial_no="${normalizedSerialNo}",signature="${signature}"`,
        },
      });
      const responseText = await response.text();
      if (requireString(response.headers.get('wechatpay-serial'), 'wechatpay-serial') !== normalizedPlatformSerial) {
        throw new Error('WeChat Pay response public-key serial mismatch.');
      }
      if (!verifyWechatSignature({
        publicKey: platformKey,
        timestamp: requireString(response.headers.get('wechatpay-timestamp'), 'wechatpay-timestamp'),
        nonce: requireString(response.headers.get('wechatpay-nonce'), 'wechatpay-nonce'),
        signature: requireString(response.headers.get('wechatpay-signature'), 'wechatpay-signature'),
        rawBody: responseText,
      })) {
        throw new Error('WeChat Pay response signature verification failed.');
      }
      if (!response.ok) throw new Error('WeChat Pay refund query was rejected.');
      let payload;
      try {
        payload = JSON.parse(responseText);
      } catch {
        throw new Error('WeChat Pay refund query response was not JSON.');
      }
      if (payload.out_refund_no !== refundNo) throw new Error('WeChat Pay refund query id mismatch.');
      if (payload.out_trade_no !== orderId) throw new Error('WeChat Pay refund query order mismatch.');
      const amount = payload.amount ?? {};
      if (!Number.isInteger(amount.refund) || amount.refund < 0) {
        throw new Error('WeChat Pay refund query amount is invalid.');
      }
      const refundIdValue = requireString(payload.refund_id, 'refund_id', 256);
      return {
        status: payload.status === 'SUCCESS' ? 'succeeded' : 'pending',
        eventId: `query:${refundIdValue}`,
        providerRefundId: refundIdValue,
        amountFen: amount.refund,
        currency: requireString(amount.currency, 'amount.currency').toUpperCase(),
      };
    },

    verifyNotification({ rawBody, headers } = {}) {
      const timestamp = requireString(headers?.['wechatpay-timestamp'], 'wechatpay-timestamp');
      const nonce = requireString(headers?.['wechatpay-nonce'], 'wechatpay-nonce');
      const signature = requireString(headers?.['wechatpay-signature'], 'wechatpay-signature');
      const serial = requireString(headers?.['wechatpay-serial'], 'wechatpay-serial');
      if (serial !== normalizedPlatformSerial) {
        throw new Error('WeChat Pay notification public-key serial mismatch.');
      }
      const timestampSeconds = Number(timestamp);
      const nowSeconds = Math.floor(new Date(now()).getTime() / 1000);
      if (
        !Number.isFinite(timestampSeconds)
        || Math.abs(nowSeconds - timestampSeconds) > maxNotificationAgeSeconds
      ) {
        throw new Error('WeChat Pay notification timestamp is outside the allowed window.');
      }
      const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
      if (!verifyWechatSignature({
        publicKey: platformKey,
        timestamp,
        nonce,
        signature,
        rawBody: raw.toString('utf8'),
      })) {
        throw new Error('WeChat Pay notification signature verification failed.');
      }
      let notification;
      try {
        notification = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new Error('WeChat Pay notification is not valid JSON.');
      }
      const resource = notification?.resource;
      if (resource?.algorithm !== 'AEAD_AES_256_GCM') {
        throw new Error('WeChat Pay resource encryption is unsupported.');
      }
      let encrypted;
      try {
        encrypted = Buffer.from(requireString(resource.ciphertext, 'resource.ciphertext'), 'base64');
      } catch {
        throw new Error('WeChat Pay encrypted resource is invalid.');
      }
      if (encrypted.length < 17) {
        throw new Error('WeChat Pay encrypted resource is invalid.');
      }
      let transaction;
      try {
        const decipher = crypto.createDecipheriv(
          'aes-256-gcm',
          normalizedApiV3Key,
          Buffer.from(requireString(resource.nonce, 'resource.nonce'), 'utf8'),
        );
        if (resource.associated_data != null) {
          decipher.setAAD(Buffer.from(String(resource.associated_data), 'utf8'));
        }
        decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
        const plaintext = Buffer.concat([
          decipher.update(encrypted.subarray(0, encrypted.length - 16)),
          decipher.final(),
        ]).toString('utf8');
        transaction = JSON.parse(plaintext);
      } catch {
        throw new Error('WeChat Pay resource decryption failed.');
      }
      if (transaction.appid !== normalizedAppId || transaction.mchid !== normalizedMchId) {
        throw new Error('WeChat Pay merchant identity mismatch.');
      }
      const amount = transaction.amount ?? {};
      if (!Number.isInteger(amount.total) || amount.total < 0) {
        throw new Error('WeChat Pay amount is invalid.');
      }
      return {
        eventId: requireString(notification.id, 'notification.id'),
        orderId: requireString(transaction.out_trade_no, 'transaction.out_trade_no'),
        transactionId: requireString(transaction.transaction_id, 'transaction.transaction_id'),
        amountFen: amount.total,
        currency: requireString(amount.currency, 'transaction.amount.currency').toUpperCase(),
        status: transaction.trade_state === 'SUCCESS' ? 'succeeded' : 'failed',
      };
    },
  };
}
