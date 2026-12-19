#!/usr/bin/env node

import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { loadRelayRuntimeConfig } from '../lib/runtime-config.mjs';
import { createRelayServer } from '../lib/server.mjs';
import { createDurableMailQueue } from '../lib/mail-queue.mjs';
import { createMailWorker } from '../lib/mail-worker.mjs';
import {
  createAliyunDirectMailTransport,
  createBillingMailer,
  createResendTransport,
} from '../lib/mail-service.mjs';
import { createAlipayAdapter } from '../lib/payment-alipay.mjs';
import { createWechatPayAdapter } from '../lib/payment-wechat.mjs';
import {
  createPaymentReconciliationWorker,
  createRefundReconciliationWorker,
} from '../lib/reconciliation-worker.mjs';
import { createAutoRefundWorker } from '../lib/refund-automation.mjs';

function readSecret(path, field) {
  try {
    return fs.readFileSync(path, 'utf8');
  } catch {
    throw new Error(`${field} could not be read.`);
  }
}

function paymentProvidersFromConfig(providers = {}) {
  const result = {};
  if (providers.alipay) {
    const config = providers.alipay;
    result.alipay = createAlipayAdapter({
      appId: config.appId,
      sellerId: config.sellerId,
      merchantPrivateKey: readSecret(config.merchantPrivateKeyFile, 'Alipay merchant key'),
      alipayPublicKey: readSecret(config.alipayPublicKeyFile, 'Alipay public key'),
      gateway: config.gateway,
      notifyUrl: config.notifyUrl,
      returnUrl: config.returnUrl,
    });
  }
  if (providers.wechat) {
    const config = providers.wechat;
    result.wechat = createWechatPayAdapter({
      appId: config.appId,
      mchId: config.mchId,
      merchantSerialNo: config.merchantSerialNo,
      merchantPrivateKey: readSecret(config.merchantPrivateKeyFile, 'WeChat merchant key'),
      wechatPayPublicKey: readSecret(config.wechatPayPublicKeyFile, 'WeChat public key'),
      wechatPayPublicKeySerial: config.wechatPayPublicKeySerial,
      apiV3Key: config.apiV3Key,
      notifyUrl: config.notifyUrl,
    });
  }
  return result;
}

function mailTransportFromConfig(config) {
  if (!config) return null;
  if (config.provider === 'resend') {
    return createResendTransport({ apiKey: config.apiKey });
  }
  if (config.provider === 'directmail') {
    return createAliyunDirectMailTransport({
      accessKeyId: config.accessKeyId,
      accessKeySecret: config.accessKeySecret,
      accountName: config.accountName,
      fromAlias: config.fromAlias,
    });
  }
  throw new Error('Unsupported mail provider.');
}

export async function startRelayFromEnv(env = process.env) {
  const config = loadRelayRuntimeConfig(env);
  const paymentProviders = paymentProvidersFromConfig(config.paymentProviders);
  let mailQueue = null;
  let mailWorker = null;
  if (config.mail) {
    mailQueue = createDurableMailQueue({ databasePath: config.databasePath });
    const mailer = createBillingMailer({
      transport: mailTransportFromConfig(config.mail),
      fromAddress: config.mail.fromAddress,
      fromName: config.mail.fromName,
    });
    mailWorker = createMailWorker({ queue: mailQueue, mailer });
    mailWorker.start();
  }
  const relay = createRelayServer({
    databasePath: config.databasePath,
    codeSecret: config.billingCodeSecret,
    mailQueue,
    paymentProviders,
    refundLinkBaseUrl: config.publicBaseUrl,
    refundAlertEmail: config.refundAlertEmail,
  });
  const reconciliationWorker = Object.keys(paymentProviders).length
    ? createPaymentReconciliationWorker({
      billing: relay.billing,
      paymentProviders,
    })
    : null;
  const refundReconciliationWorker = Object.keys(paymentProviders).length
    ? createRefundReconciliationWorker({
      billing: relay.billing,
      paymentProviders,
    })
    : null;
  const autoRefundWorker = Object.keys(paymentProviders).length
    ? createAutoRefundWorker({
      billing: relay.billing,
      paymentProviders,
      mailQueue,
      alertEmail: config.refundAlertEmail,
    })
    : null;
  if (reconciliationWorker) {
    reconciliationWorker.start();
  }
  if (refundReconciliationWorker) {
    refundReconciliationWorker.start();
  }
  if (autoRefundWorker) {
    autoRefundWorker.start();
  }
  await new Promise((resolve, reject) => {
    relay.server.once('error', reject);
    relay.server.listen(config.port, config.host, resolve);
  });
  return {
    host: config.host,
    port: config.port,
    relay,
    mailQueue,
    mailWorker,
    reconciliationWorker,
    refundReconciliationWorker,
    autoRefundWorker,
    async close() {
      mailWorker?.stop();
      reconciliationWorker?.stop();
      refundReconciliationWorker?.stop();
      autoRefundWorker?.stop();
      await new Promise((resolve) => relay.server.close(resolve));
      relay.close();
      mailQueue?.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startRelayFromEnv(process.env)
    .then((runtime) => {
      process.stdout.write(`Gantt Relay listening on ${runtime.host}:${runtime.port}\n`);
      const shutdown = () => {
        runtime.close().finally(() => process.exit(0));
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((error) => {
      process.stderr.write(`Gantt Relay failed: ${error.message}\n`);
      process.exit(1);
    });
}
