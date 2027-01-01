// How fast is this computer?   node install/vitesse.mjs [address, http://127.0.0.1:8080 by default]
// Three requests to the running model (about a minute), then one line to paste in a GitHub issue. Nothing is sent anywhere else.
import { detecte } from './materiel.mjs';
const U = process.argv[2] || 'http://127.0.0.1:8080', lecture = Array.from({ length: 260 }, (_, i) => `Order ${1000 + i}: ${(i * 37) % 90 + 1} boxes of item ${String.fromCharCode(65 + i % 26)}${i % 7}, shipped on day ${i % 28 + 1}.`).join('\n');
const DEMANDES = [['code', 'Write a complete HTML page with a working Snake game: score, restart button, keyboard and touch controls. Code only.', 500], ['text', 'Explain how a refrigerator works to a curious teenager, in about 250 words.', 350], ['reading', lecture + '\n\nHow many boxes are in order 1100? Answer with one number.', 40]];
async function une(contenu, max) {
  const t0 = performance.now(), r = await fetch(U + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen36', stream: true, stream_options: { include_usage: true }, temperature: .6, top_p: .8, top_k: 20, max_tokens: max, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'user', content: contenu }] }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`); let buf = '', t1 = 0, t2 = 0, u; const dec = new TextDecoder();
  for await (const c of r.body) { buf += dec.decode(c, { stream: true }); for (let i; (i = buf.indexOf('\n')) >= 0;) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.includes('[DONE]')) continue; const e = JSON.parse(l.slice(5)); if (e.usage) u = e.usage; if (e.choices?.[0]?.delta?.content) { t2 = performance.now(); t1 ||= t2; } } }
  return { lu: u.prompt_tokens, ecrit: u.completion_tokens, attente: (t1 - t0) / 1000, tps: (u.completion_tokens - 1) / ((t2 - t1) / 1000) };
}
try {
  await une('Say hello.', 8); const o = {}; for (const [n, d, max] of DEMANDES) { const r = o[n] = await une(d, max); console.log(n === 'reading' ? `reading  ${Math.round(r.lu / r.attente)} tokens/s (${r.lu} tokens)` : `${n.padEnd(8)} ${Math.round(r.tps)} tokens/s (${r.ecrit} tokens, first word after ${r.attente.toFixed(1)} s)`); }
  const h = detecte(), g = h.gpus[0], m = await fetch(U + '/v1/models').then(r => r.json()).then(j => j.data?.[0]?.id, () => '?');
  console.log(`\n| ${g?.nom || h.cpu}${g?.vram ? ` ${g.vram} GB` : ''} | ${h.ram} GB | ${h.os} | ${m} | ${Math.round(o.code.tps)} | ${Math.round(o.text.tps)} | ${Math.round(o.reading.lu / o.reading.attente)} |`);
} catch (e) { console.error('No answer from the model at ' + U + ': open QwenAgent, wait until it is awake, then try again.\n' + e.message); process.exit(1); }
