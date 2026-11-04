import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {isManual, verified} from './webhook.mjs';
const token = btoa('test-only-secret');
async function signed(event) {
 const raw=JSON.stringify(event);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('test-only-secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw)))));
 return new Request('https://example.com/chatwork',{method:'POST',headers:{'x-chatworkwebhooksignature':sig},body:raw});
}
const message={webhook_event_type:'message_created',webhook_event:{room_id:45295442,message_id:'123',body:'＊マニュアル\n民泊出勤時は赤丸'}};
test('marker must begin a line; supports both asterisks',()=>{assert(isManual(message.webhook_event.body));assert(isManual('*マニュアル：変更'));assert(!isManual('これは＊マニュアルです'));assert(!isManual('＊マニュアルではない'));});
test('reject invalid signature',async()=>assert.equal(await verified('{}','bad',token),false));
test('disabled by default',async()=>assert.equal((await worker.fetch(await signed(message),{})).status,503));
test('matching signed message is queued with no message text',async()=>{const sent=[];const r=await worker.fetch(await signed(message),{ENABLED:'true',CHATWORK_WEBHOOK_TOKEN:token,MANUAL_QUEUE:{send:async x=>sent.push(x)}});assert.equal(r.status,200);assert.deepEqual(sent,[{room_id:'45295442',message_id:'123'}]);});
test('other rooms and ordinary messages are ignored',async()=>{for(const e of [{...message,webhook_event:{...message.webhook_event,room_id:9}},{...message,webhook_event:{...message.webhook_event,body:'普通の連絡'}}]){const r=await worker.fetch(await signed(e),{ENABLED:'true',CHATWORK_WEBHOOK_TOKEN:token,MANUAL_QUEUE:{send:()=>assert.fail()}});assert.equal(r.status,200);}});
test('bad signature cannot enqueue',async()=>{const r=await worker.fetch(new Request('https://example.com/chatwork',{method:'POST',body:'{}'}),{ENABLED:'true',CHATWORK_WEBHOOK_TOKEN:token,MANUAL_QUEUE:{send:()=>assert.fail()}});assert.equal(r.status,401);});
