function text(env, key, fallback = '') {
  return String(env[key] ?? fallback).trim();
}

function required(env, key) {
  const value = text(env, key);
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

function assertAllOrNone(env, keys, label) {
  const present = keys.filter((key) => text(env, key));
  if (present.length !== 0 && present.length !== keys.length) {
    throw new Error(`${label} configuration is incomplete.`);
  }
  return present.length === keys.length;
}

export function loadRelayRuntimeConfig(env = process.env) {
  const host = text(env, 'GANTT_RELAY_HOST', '127.0.0.1');
  if (!['127.0.0.1', '::1'].includes(host)) {
    throw new Error('GANTT_RELAY_HOST must be a loopback address.');
  }
  const port = Number(text(env, 'GANTT_RELAY_PORT', '8787'));
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('GANTT_RELAY_PORT must be a valid TCP port.');
  }
  const databasePath = text(env, 'GANTT_RELAY_DB', '/var/lib/gantt-relay/relay.sqlite');
  const nodeEnv = text(env, 'NODE_ENV', 'development').toLowerCase();
  const billingCodeSecret = text(env, 'GANTT_BILLING_CODE_SECRET');
  if (nodeEnv === 'production' && !billingCodeSecret) {
    throw new Error('GANTT_BILLING_CODE_SECRET is required in production.');
  }
  const refundAlertEmail = text(env, 'GANTT_REFUND_ALERT_EMAIL');
  if (refundAlertEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(refundAlertEmail)) {
    throw new Error('GANTT_REFUND_ALERT_EMAIL must be a valid email address.');
  }
  const publicBaseUrl = text(env, 'GANTT_PUBLIC_URL', 'https://seekskills.online');
  let normalizedPublicBaseUrl;
  try {
    const parsed = new URL(publicBaseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
    normalizedPublicBaseUrl = parsed.toString().replace(/\/+$/u, '');
  } catch {
    throw new Error('GANTT_PUBLIC_URL must be an absolute HTTP(S) URL.');
  }

  let mail = null;
  const mailProvider = text(env, 'GANTT_MAIL_PROVIDER').toLowerCase();
  if (mailProvider === 'resend') {
    mail = {
      provider: 'resend',
      apiKey: required(env, 'GANTT_RESEND_API_KEY'),
      fromAddress: required(env, 'GANTT_MAIL_FROM'),
      fromName: text(env, 'GANTT_MAIL_FROM_NAME', 'Gantt Dashboard'),
    };
  } else if (mailProvider === 'directmail') {
    mail = {
      provider: 'directmail',
      accessKeyId: required(env, 'GANTT_DIRECTMAIL_ACCESS_KEY_ID'),
      accessKeySecret: required(env, 'GANTT_DIRECTMAIL_ACCESS_KEY_SECRET'),
      accountName: required(env, 'GANTT_DIRECTMAIL_ACCOUNT_NAME'),
      fromAlias: text(env, 'GANTT_DIRECTMAIL_FROM_ALIAS', 'Gantt Dashboard'),
      fromAddress: text(env, 'GANTT_MAIL_FROM', required(env, 'GANTT_DIRECTMAIL_ACCOUNT_NAME')),
    };
  } else if (mailProvider) {
    throw new Error('Unsupported GANTT_MAIL_PROVIDER.');
  }

  const paymentProviders = {};
  const alipayKeys = [
    'GANTT_ALIPAY_APP_ID',
    'GANTT_ALIPAY_SELLER_ID',
    'GANTT_ALIPAY_PRIVATE_KEY_FILE',
    'GANTT_ALIPAY_PUBLIC_KEY_FILE',
  ];
  if (assertAllOrNone(env, alipayKeys, 'Alipay')) {
    paymentProviders.alipay = {
      appId: text(env, 'GANTT_ALIPAY_APP_ID'),
      sellerId: text(env, 'GANTT_ALIPAY_SELLER_ID'),
      merchantPrivateKeyFile: text(env, 'GANTT_ALIPAY_PRIVATE_KEY_FILE'),
      alipayPublicKeyFile: text(env, 'GANTT_ALIPAY_PUBLIC_KEY_FILE'),
      gateway: text(env, 'GANTT_ALIPAY_GATEWAY', 'https://openapi.alipay.com/gateway.do'),
      notifyUrl: text(env, 'GANTT_ALIPAY_NOTIFY_URL', 'https://seekskills.online/api/webhooks/alipay'),
      returnUrl: text(env, 'GANTT_ALIPAY_RETURN_URL', 'https://seekskills.online/billing/?payment=return'),
    };
  }
  const wechatKeys = [
    'GANTT_WECHAT_APP_ID',
    'GANTT_WECHAT_MCH_ID',
    'GANTT_WECHAT_MERCHANT_SERIAL',
    'GANTT_WECHAT_MERCHANT_PRIVATE_KEY_FILE',
    'GANTT_WECHAT_PLATFORM_PUBLIC_KEY_FILE',
    'GANTT_WECHAT_PLATFORM_SERIAL',
    'GANTT_WECHAT_API_V3_KEY',
  ];
  if (assertAllOrNone(env, wechatKeys, 'WeChat Pay')) {
    paymentProviders.wechat = {
      appId: text(env, 'GANTT_WECHAT_APP_ID'),
      mchId: text(env, 'GANTT_WECHAT_MCH_ID'),
      merchantSerialNo: text(env, 'GANTT_WECHAT_MERCHANT_SERIAL'),
      merchantPrivateKeyFile: text(env, 'GANTT_WECHAT_MERCHANT_PRIVATE_KEY_FILE'),
      wechatPayPublicKeyFile: text(env, 'GANTT_WECHAT_PLATFORM_PUBLIC_KEY_FILE'),
      wechatPayPublicKeySerial: text(env, 'GANTT_WECHAT_PLATFORM_SERIAL'),
      apiV3Key: text(env, 'GANTT_WECHAT_API_V3_KEY'),
      notifyUrl: text(env, 'GANTT_WECHAT_NOTIFY_URL', 'https://seekskills.online/api/webhooks/wechat'),
    };
  }
  return {
    host,
    port,
    databasePath,
    billingCodeSecret: billingCodeSecret || undefined,
    refundAlertEmail: refundAlertEmail || undefined,
    publicBaseUrl: normalizedPublicBaseUrl,
    mail,
    paymentProviders,
  };
}
