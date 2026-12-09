const LABEL = { new_watch: 'now', drop: 'dropped to', vanished: 'VANISHED at', back: 'back at' };
const money = (p) => '$' + Number(p).toFixed(2);

export function buildSummary(events, storeName) {
  if (!events.length) return null;
  const n = events.length;
  const lines = events.slice(0, 3).map(({ type, item }) => `${item.name} ${LABEL[type]} ${money(item.price)}`);
  if (n > 3) lines.push(`+${n - 3} more`);
  return { title: `${storeName}: ${n} penny alert${n === 1 ? '' : 's'}`, body: lines.join('\n'), url: './' };
}

// Apple's push service rejects placeholder contacts (BadJwtToken), so use the app's real URL.
export const VAPID_SUBJECT = 'https://mike1223q.github.io/homedepot-one-penny/';

let defaultSender;
async function webPushSender(sub, payload) {
  if (!defaultSender) {
    const { default: webpush } = await import('web-push');
    webpush.setVapidDetails(
      VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    );
    defaultSender = (s, p) => webpush.sendNotification(s, p);
  }
  return defaultSender(sub, payload);
}

export async function sendPushes(subs, payload, sender = webPushSender) {
  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    try {
      await sender(sub, JSON.stringify(payload));
      sent++;
    } catch (e) {
      failed++;
      console.warn(`push failed (${e.statusCode ?? e.message}) for ${String(sub.endpoint).slice(0, 40)}...`);
    }
  }
  return { sent, failed };
}
