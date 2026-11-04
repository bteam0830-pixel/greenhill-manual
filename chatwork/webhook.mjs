// Cloudflare Worker: signed Chatwork event -> durable queue -> GitHub dispatch.
// AI normalization / site updates run in a separate GitHub workflow (not yet enabled).
export function isManual(body) {
  return typeof body === 'string' && /^\s*[＊*]マニュアル(?:\s|[:：]|$)/mu.test(body);
}
export async function verified(raw, signature, token) {
  try {
    const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(token), c => c.charCodeAt(0)),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('HMAC', key,
      Uint8Array.from(atob(signature), c => c.charCodeAt(0)), new TextEncoder().encode(raw));
  } catch { return false; }
}
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/chatwork' || request.method !== 'POST') return new Response('Not found', {status:404});
    if (env.ENABLED !== 'true') return new Response('Not configured', {status:503});
    const raw = await request.text();
    if (raw.length > 200000) return new Response('Too large', {status:413});
    if (!await verified(raw, request.headers.get('x-chatworkwebhooksignature') || '', env.CHATWORK_WEBHOOK_TOKEN)) {
      return new Response('Invalid signature', {status:401});
    }
    let event;
    try { event = JSON.parse(raw); } catch { return new Response('Bad JSON', {status:400}); }
    const message = event.webhook_event;
    if (!['message_created','message_updated'].includes(event.webhook_event_type)
      || String(message?.room_id) !== '45295442' || !isManual(message?.body)) return new Response('Ignored');
    if (!/^\d+$/.test(String(message.message_id))) return new Response('Invalid ID', {status:400});
    // Store only IDs in the queue. The workflow must re-fetch the authoritative post from Chatwork.
    await env.MANUAL_QUEUE.send({room_id:'45295442', message_id:String(message.message_id)});
    return new Response('Accepted');
  },
  async queue(batch, env) {
    for (const item of batch.messages) {
      try {
        const result = await fetch('https://api.github.com/repos/bteam0830-pixel/greenhill-manual/dispatches', {
          method:'POST', headers:{Authorization:`Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
            Accept:'application/vnd.github+json','User-Agent':'greenhill-manual-webhook','Content-Type':'application/json'},
          body:JSON.stringify({event_type:'chatwork-manual', client_payload:item.body})
        });
        if (result.status !== 204) throw new Error('Dispatch rejected');
        item.ack();
      } catch { item.retry(); }
    }
  }
};
