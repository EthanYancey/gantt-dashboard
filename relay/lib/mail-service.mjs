import { BILLING_PLANS } from './billing-plans.mjs';

function requireString(value, field, max = 10000) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${field} is required.`);
  if (text.length > max) throw new Error(`${field} is too long.`);
  return text;
}

function requireEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid recipient email is required.');
  }
  return email;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function verificationTemplate({ code, expiresAt }) {
  const normalizedCode = requireString(code, 'code', 16);
  if (!/^\d{6}$/.test(normalizedCode)) throw new Error('Verification code must be six digits.');
  const expires = new Date(requireString(expiresAt, 'expiresAt'));
  if (!Number.isFinite(expires.getTime())) throw new Error('Invalid verification expiry.');
  return {
    subject: 'Gantt Dashboard 邮箱验证码',
    text: [
      '你的 Gantt Dashboard 邮箱验证码是：',
      normalizedCode,
      '',
      '验证码 10 分钟内有效，请不要转发给他人。',
      `过期时间：${expires.toISOString()}`,
      '',
      '如果不是你本人操作，请忽略这封邮件。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">Gantt Dashboard 邮箱验证码</h2>',
      `<p style="font-size:28px;font-weight:700;letter-spacing:6px">${escapeHtml(normalizedCode)}</p>`,
      '<p>验证码 10 分钟内有效，请不要转发给他人。</p>',
      `<p style="color:#6b7280">过期时间：${escapeHtml(expires.toISOString())}</p>`,
      '<p style="color:#6b7280">如果不是你本人操作，请忽略这封邮件。</p>',
      '</div>',
    ].join(''),
  };
}

function emailChangedTemplate({ newEmail, changedAt }) {
  const nextEmail = requireEmail(newEmail);
  const changed = new Date(requireString(changedAt, 'changedAt'));
  if (!Number.isFinite(changed.getTime())) throw new Error('Invalid email-change time.');
  return {
    subject: 'Gantt Dashboard 订阅邮箱已更换',
    text: [
      `你的订阅账号邮箱已更换为：${nextEmail}`,
      `更换时间：${changed.toISOString()}`,
      '',
      '如果这不是你本人操作，请立即联系支持并检查账号安全。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">订阅邮箱已更换</h2>',
      `<p>新的订阅邮箱：<strong>${escapeHtml(nextEmail)}</strong></p>`,
      `<p>更换时间：${escapeHtml(changed.toISOString())}</p>`,
      '<p style="color:#6b7280">如果这不是你本人操作，请立即联系支持并检查账号安全。</p>',
      '</div>',
    ].join(''),
  };
}

function receiptTemplate(message) {
  const orderId = requireString(message.orderId, 'orderId', 128);
  const plan = requireString(message.plan, 'plan', 32);
  const planDefinition = BILLING_PLANS[plan];
  if (!planDefinition) throw new Error('Invalid receipt plan.');
  if (!Number.isInteger(message.amountFen) || message.amountFen < 0) {
    throw new Error('Invalid receipt amount.');
  }
  if (String(message.currency ?? '') !== 'CNY') throw new Error('Invalid receipt currency.');
  if (!Number.isInteger(message.days) || message.days <= 0) throw new Error('Invalid receipt days.');
  if (!Number.isInteger(message.credits) || message.credits <= 0) throw new Error('Invalid receipt credits.');
  const paidAt = new Date(requireString(message.paidAt, 'paidAt'));
  const activeUntil = new Date(requireString(message.activeUntil, 'activeUntil'));
  if (!Number.isFinite(paidAt.getTime()) || !Number.isFinite(activeUntil.getTime())) {
    throw new Error('Invalid receipt timestamps.');
  }
  const refundUrl = message.refundUrl
    ? new URL(requireString(message.refundUrl, 'refundUrl'))
    : null;
  if (refundUrl && !['http:', 'https:'].includes(refundUrl.protocol)) {
    throw new Error('Invalid receipt refund URL.');
  }
  const refundExpiresAt = message.refundExpiresAt
    ? new Date(requireString(message.refundExpiresAt, 'refundExpiresAt'))
    : null;
  if (refundExpiresAt && !Number.isFinite(refundExpiresAt.getTime())) {
    throw new Error('Invalid refund link expiry.');
  }
  const amount = `¥${Math.floor(message.amountFen / 100)}.${String(message.amountFen % 100).padStart(2, '0')}`;
  const planLabel = planDefinition.receiptLabel;
  const isExperiencePlan = planDefinition.entitlementKind === 'experience';
  const benefitLines = isExperiencePlan
    ? [
      `体验时长：+${message.days} 天`,
      `连续体验周期额度上限：${message.credits} 次（同周期多次购买不累加）`,
      `体验活跃链接上限：${planDefinition.activeLinkLimit} 个`,
    ]
    : [`新增权益：${message.days} 天，${message.credits} 次新建额度`];
  const benefitHtml = isExperiencePlan
    ? [
      `<p>体验时长：<strong>+${message.days} 天</strong></p>`,
      `<p>连续体验周期额度上限：<strong>${message.credits} 次</strong>（同周期多次购买不累加）</p>`,
      `<p>体验活跃链接上限：<strong>${planDefinition.activeLinkLimit} 个</strong></p>`,
    ].join('')
    : `<p>新增权益：${message.days} 天，${message.credits} 次新建额度</p>`;
  const refundLines = refundUrl ? [
    '',
    '退款申请：',
    '支付后 7 天内，未使用任何新建额度且没有活跃托管链接时，可申请全额退款。',
    '同一购买邮箱在任意一次成功退款后的滚动 30 天内，仅可退款一次。',
    `退款链接：${refundUrl.toString()}`,
    ...(refundExpiresAt ? [`退款链接有效期至：${refundExpiresAt.toISOString()}`] : []),
  ] : [];
  const refundHtml = refundUrl
    ? [
      '<hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0">',
      '<h3 style="font-size:16px;margin-bottom:8px">申请全额退款</h3>',
      '<p>支付后 7 天内，未使用任何新建额度且没有活跃托管链接时，可申请全额退款。</p>',
      '<p>同一购买邮箱在任意一次成功退款后的滚动 30 天内，仅可退款一次。</p>',
      `<p><a href="${escapeHtml(refundUrl.toString())}" style="color:#0f6bdc">打开退款申请页</a></p>`,
      ...(refundExpiresAt
        ? [`<p style="color:#6b7280">链接有效期至：${escapeHtml(refundExpiresAt.toISOString())}</p>`]
        : []),
    ].join('')
    : '';
  return {
    subject: 'Gantt Dashboard 付款收据',
    text: [
      '感谢购买 Gantt Dashboard。',
      '',
      `订单号：${orderId}`,
      `套餐：${planLabel}`,
      `支付金额：${amount}`,
      ...benefitLines,
      `支付时间：${paidAt.toISOString()}`,
      `托管权益有效期至：${activeUntil.toISOString()}`,
      ...refundLines,
      '',
      '本收据仅确认本次购买权益。税务发票不在自动邮件内提供。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">Gantt Dashboard 付款收据</h2>',
      `<p>订单号：<strong>${escapeHtml(orderId)}</strong></p>`,
      `<p>套餐：${escapeHtml(planLabel)}</p>`,
      `<p>支付金额：<strong>${escapeHtml(amount)}</strong></p>`,
      benefitHtml,
      `<p>支付时间：${escapeHtml(paidAt.toISOString())}</p>`,
      `<p>托管权益有效期至：<strong>${escapeHtml(activeUntil.toISOString())}</strong></p>`,
      refundHtml,
      '<p style="color:#6b7280">本收据仅确认本次购买权益。税务发票不在自动邮件内提供。</p>',
      '</div>',
    ].join(''),
  };
}

function refundAlertTemplate(message) {
  if (!Number.isInteger(message.totalRefundFen) || message.totalRefundFen <= 0) {
    throw new Error('Invalid total refund amount.');
  }
  if (!Number.isInteger(message.pendingCount) || message.pendingCount <= 0) {
    throw new Error('Invalid pending refund count.');
  }
  const occurredAt = new Date(requireString(message.occurredAt, 'occurredAt'));
  if (!Number.isFinite(occurredAt.getTime())) {
    throw new Error('Invalid refund alert timestamp.');
  }
  const amount = `¥${Math.floor(message.totalRefundFen / 100)}.${String(message.totalRefundFen % 100).padStart(2, '0')}`;
  return {
    subject: 'Gantt Dashboard 退款队列提醒：支付宝余额不足',
    text: [
      '退款队列需要处理。',
      '',
      `支付宝商户余额不足。当前等待退款总额：${amount}（${message.pendingCount} 笔）。`,
      `发生时间：${occurredAt.toISOString()}`,
      '',
      message.manualReview
        ? '该申请已连续等待 7 天，自动重试已停止并转人工处理。'
        : '系统将每 15 分钟自动重试，最多排队 7 天；如待退款总额增加或连续等待满 24 小时仍未成功，会再次提醒。',
      '请及时确认支付宝商户余额。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">退款队列需要处理</h2>',
      `<p>支付宝商户余额不足。当前等待退款总额：<strong>${escapeHtml(amount)}</strong>（${message.pendingCount} 笔）。</p>`,
      `<p>发生时间：${escapeHtml(occurredAt.toISOString())}</p>`,
      `<p>${message.manualReview
        ? '该申请已连续等待 7 天，自动重试已停止并转人工处理。'
        : '系统将每 15 分钟自动重试，最多排队 7 天；如待退款总额增加或连续等待满 24 小时仍未成功，会再次提醒。'}</p>`,
      '<p>请及时确认支付宝商户余额。</p>',
      '</div>',
    ].join(''),
  };
}

function renewalReminderTemplate({ activeUntil }) {
  const expiry = new Date(requireString(activeUntil, 'activeUntil'));
  if (!Number.isFinite(expiry.getTime())) throw new Error('Invalid renewal expiry.');
  return {
    subject: 'Gantt Dashboard 托管权益即将到期',
    text: [
      '你的 Gantt Dashboard 托管权益即将到期。',
      `当前有效期至：${expiry.toISOString()}`,
      '',
      '不会自动续费或自动扣款。请在需要时重新订阅或购买 7 天体验包；权益到期后无法新建托管链接，已有链接仍可使用、续期、同步、改密或撤销。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">托管权益即将到期</h2>',
      `<p>当前有效期至：<strong>${escapeHtml(expiry.toISOString())}</strong></p>`,
      '<p>不会自动续费或自动扣款。请在需要时重新订阅或购买 7 天体验包。</p>',
      '<p style="color:#6b7280">权益到期后无法新建托管链接，已有链接仍可使用、续期、同步、改密或撤销。</p>',
      '</div>',
    ].join(''),
  };
}

function expiryNoticeTemplate({ activeUntil }) {
  const expiry = new Date(requireString(activeUntil, 'activeUntil'));
  if (!Number.isFinite(expiry.getTime())) throw new Error('Invalid expiry notice timestamp.');
  return {
    subject: 'Gantt Dashboard 托管权益已到期',
    text: [
      '你的 Gantt Dashboard 托管权益已到期。',
      `原有效期至：${expiry.toISOString()}`,
      '',
      '现在无法新建托管链接。已有链接仍可在各自到期日前只读访问，并可免费续期、同步、改密或撤销。',
      '如需继续新建，请重新订阅或购买 7 天体验包。',
    ].join('\n'),
    html: [
      '<div style="font-family:Arial,sans-serif;color:#111827;line-height:1.6">',
      '<h2 style="font-size:20px">托管权益已到期</h2>',
      `<p>原有效期至：<strong>${escapeHtml(expiry.toISOString())}</strong></p>`,
      '<p>现在无法新建托管链接。已有链接仍可在各自到期日前只读访问，并可免费续期、同步、改密或撤销。</p>',
      '<p style="color:#6b7280">如需继续新建，请重新订阅或购买 7 天体验包。</p>',
      '</div>',
    ].join(''),
  };
}

export function createBillingMailer({
  transport,
  fromAddress,
  fromName = 'Gantt Dashboard',
} = {}) {
  if (!transport || typeof transport.send !== 'function') {
    throw new Error('A mail transport with send() is required.');
  }
  const normalizedFromAddress = requireEmail(fromAddress);
  const normalizedFromName = String(fromName ?? '').trim();
  const from = normalizedFromName
    ? `${normalizedFromName} <${normalizedFromAddress}>`
    : normalizedFromAddress;

  return {
    async deliverEmail(message = {}) {
      const to = requireEmail(message.to);
      let template;
      if (
        message.type === 'verification'
        || message.type === 'email_change_old'
        || message.type === 'email_change_new'
      ) {
        template = verificationTemplate(message);
      } else if (message.type === 'email_changed') {
        template = emailChangedTemplate(message);
      } else if (message.type === 'receipt') {
        template = receiptTemplate(message);
      } else if (message.type === 'refund_alert') {
        template = refundAlertTemplate(message);
      } else if (message.type === 'renewal_reminder') {
        template = renewalReminderTemplate(message);
      } else if (message.type === 'expiry_notice') {
        template = expiryNoticeTemplate(message);
      } else {
        throw new Error('Unsupported billing email type.');
      }
      return transport.send({
        from,
        to,
        subject: template.subject,
        text: template.text,
        html: template.html,
      });
    },
  };
}

export function createResendTransport({
  apiKey,
  endpoint = 'https://api.resend.com/emails',
  fetchImpl = fetch,
} = {}) {
  const normalizedApiKey = requireString(apiKey, 'apiKey');
  const normalizedEndpoint = requireString(endpoint, 'endpoint');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl must be a function.');

  return {
    async send(message = {}) {
      const payload = {
        from: requireString(message.from, 'from'),
        to: [requireEmail(message.to)],
        subject: requireString(message.subject, 'subject', 998),
        text: requireString(message.text, 'text', 100_000),
        html: requireString(message.html, 'html', 200_000),
      };
      const response = await fetchImpl(normalizedEndpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${normalizedApiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error('Resend rejected email delivery.');
      }
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        throw new Error('Resend returned an invalid response.');
      }
      return {
        id: requireString(body?.id, 'resend.id', 256),
      };
    },
  };
}
import crypto from 'node:crypto';


function percentEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%7E/g, '~');
}

export function signAliyunRpc({ method, params, accessKeySecret } = {}) {
  const actionMethod = requireString(method, 'method').toUpperCase();
  const secret = requireString(accessKeySecret, 'accessKeySecret');
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new Error('Aliyun RPC parameters are required.');
  }
  const canonicalized = Object.entries(params)
    .filter(([, value]) => value != null && value !== '')
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${percentEncode(key)}=${percentEncode(value)}`)
    .join('&');
  const stringToSign = `${actionMethod}&${percentEncode('/')}&${percentEncode(canonicalized)}`;
  return crypto.createHmac('sha1', `${secret}&`).update(stringToSign).digest('base64');
}

export function createAliyunDirectMailTransport({
  accessKeyId,
  accessKeySecret,
  accountName,
  fromAlias = '',
  endpoint = 'https://dm.aliyuncs.com/',
  now = () => new Date(),
  randomBytes = crypto.randomBytes,
  fetchImpl = fetch,
} = {}) {
  const normalizedAccessKeyId = requireString(accessKeyId, 'accessKeyId');
  const normalizedSecret = requireString(accessKeySecret, 'accessKeySecret');
  const normalizedAccountName = requireEmail(accountName);
  const normalizedEndpoint = requireString(endpoint, 'endpoint');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl must be a function.');

  return {
    async send(message = {}) {
      const to = requireEmail(message.to);
      const subject = requireString(message.subject, 'subject', 998);
      const html = requireString(message.html, 'html', 200_000);
      const text = requireString(message.text, 'text', 100_000);
      const clockValue = now();
      const date = clockValue instanceof Date ? clockValue : new Date(clockValue);
      if (!Number.isFinite(date.getTime())) throw new Error('Invalid DirectMail clock.');
      const nonceBytes = randomBytes(16);
      if (!Buffer.isBuffer(nonceBytes) || nonceBytes.length !== 16) {
        throw new Error('DirectMail nonce source must return 16 bytes.');
      }
      const params = {
        Format: 'JSON',
        Version: '2015-11-23',
        AccessKeyId: normalizedAccessKeyId,
        SignatureMethod: 'HMAC-SHA1',
        Timestamp: date.toISOString().replace(/\.\d{3}Z$/u, 'Z'),
        SignatureVersion: '1.0',
        SignatureNonce: nonceBytes.toString('hex'),
        Action: 'SingleSendMail',
        AccountName: normalizedAccountName,
        ReplyToAddress: 'false',
        AddressType: '1',
        ToAddress: to,
        Subject: subject,
        HtmlBody: html,
        TextBody: text,
      };
      const alias = String(fromAlias ?? '').trim();
      if (alias) params.FromAlias = alias;
      params.Signature = signAliyunRpc({
        method: 'POST',
        params,
        accessKeySecret: normalizedSecret,
      });
      const response = await fetchImpl(normalizedEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error('Aliyun DirectMail rejected email delivery.');
      }
      let body;
      try {
        body = JSON.parse(responseText);
      } catch {
        throw new Error('Aliyun DirectMail returned an invalid response.');
      }
      return {
        id: requireString(body?.RequestId, 'directmail.RequestId', 256),
        envId: body?.EnvId == null ? null : String(body.EnvId),
      };
    },
  };
}
