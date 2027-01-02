#!/usr/bin/env node
'use strict';

// QwenAgent TUI. This is a client of server.js, not a second agent implementation.
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { setTimeout: delay } = require('node:timers/promises');

const BASE = (process.env.QA_URL || 'http://127.0.0.1:7777').replace(/\/$/, '');
const C = { reset:'\x1b[0m', bold:'\x1b[1m', dim:'\x1b[2m', cyan:'\x1b[36m', blue:'\x1b[94m', green:'\x1b[92m', yellow:'\x1b[93m', red:'\x1b[91m', magenta:'\x1b[95m', gray:'\x1b[90m', inverse:'\x1b[7m' };
const color = (s, c) => C[c] + s + C.reset;
const clean = s => String(s ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x1f\x7f]/g, ' ');
const width = () => Math.max(20, process.stdout.columns || 100);
const height = () => Math.max(10, process.stdout.rows || 30);
// Terminal cells: CJK and emoji take two, combining marks and joiners take none.
const cellWidth = ch => {
  if (/[\p{Mn}\p{Me}\p{Cf}]/u.test(ch)) return 0;
  const c = ch.codePointAt(0);
  return /\p{Emoji_Presentation}/u.test(ch) || (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x20000 && c <= 0x3fffd))) ? 2 : 1;
};
const cells = s => { let n = 0; for (const ch of String(s).replace(/\x1b\[[0-9;]*m/g, '')) n += cellWidth(ch); return n; };
// Cuts to n cells and keeps our own colour codes (input is already cleaned of foreign escapes).
const fit = (s, n) => {
  s = String(s); if (cells(s) <= n) return s;
  let out = '', used = 0;
  for (const [tok] of s.matchAll(/\x1b\[[0-9;]*m|[\s\S]/gu)) {
    if (tok.length > 1 && tok[0] === '\x1b') { out += tok; continue; }
    const w = cellWidth(tok); if (used + w > Math.max(0, n - 1)) break; out += tok; used += w;
  }
  return out + '…' + C.reset;
};
const clip = (s, n) => fit(clean(s), n);
const padAnsi = (s, n) => { const t = fit(s, n); return t + ' '.repeat(Math.max(0, n - cells(t))); };
const pad = (s, n) => padAnsi(clean(s), n);
// Splits by cells without touching spaces: used for code and command output.
const hardWrap = (line, max) => {
  const out = []; let cur = '', used = 0;
  for (const ch of clean(String(line).replace(/\t/g, '    '))) {
    const w = cellWidth(ch);
    if (used + w > max && cur) { out.push(cur); cur = ''; used = 0; }
    cur += ch; used += w;
  }
  out.push(cur); return out;
};
const wrap = (text, max) => {
  const out = []; for (const paragraph of String(text ?? '').split('\n').map(clean)) {
    if (!paragraph) { out.push(''); continue; }
    let line = ''; for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      if (!line) line = word;
      else if (cells(line) + 1 + cells(word) <= max) line += ' ' + word;
      else { out.push(line); line = word; }
      if (cells(line) > max) { const parts = hardWrap(line, max); line = parts.pop(); out.push(...parts); }
    }
    if (line) out.push(line);
  } return out;
};
// One pass, so colour codes are never matched again as code.
const TOKEN = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\/\/.*$|#.*$)|\b(const|let|var|function|return|if|else|for|while|class|new|await|async|try|catch|throw|import|from|def|print|True|False|None|self|export|default|require|module|public|private|static|void|int|string|bool)\b/g;
function highlightCode(line, lang) {
  const hash = /^(py|python|sh|bash|zsh|shell|ya?ml|toml|ruby|rb)$/i.test(lang);
  return clean(line).replace(TOKEN, (m, str, comment, kw) => {
    if (str) return C.green + m + C.reset;
    if (kw) return C.magenta + m + C.reset;
    if (comment.startsWith('#') && !hash) return m;
    return C.gray + m + C.reset;
  });
}
function markdown(text, max) {
  const out = []; let code = false, lang = '';
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    const fence = raw.match(/^\s*```\s*([\w+-]*)/);
    if (fence) { code = !code; if (code) lang = fence[1] || ''; out.push(color(code ? '  ┌─ ' + (lang || 'code') : '  └─', 'gray')); continue; }
    if (code) { for (const line of hardWrap(raw, max - 4)) out.push('  ' + highlightCode(line, lang)); continue; }
    if (/^#{1,4}\s/.test(raw)) { out.push(C.bold + C.cyan + clip(raw.replace(/^#+\s*/, ''), max) + C.reset); continue; }
    let line = raw.replace(/!\[([^\]]*)\]\([^)]*\)/g, '[image: $1]').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)').replace(/^\s*[-*+]\s+/, '• ').replace(/^\s*>\s?/, '│ ');
    line = line.replace(/`([^`]+)`/g, (_, s) => '‹' + s + '›').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(\S(?:.*?\S)?)\*/g, '$1');
    out.push(...wrap(line, max).map(x => x.replace(/‹([^›]+)›/g, (_, s) => color(s, 'yellow'))));
  }
  if (code) out.push(color('  └─ (code block continues)', 'gray'));
  return out;
}
// Session history to screen items. Tool results are matched to their call by id.
function transcriptOf(messages) {
  const items = [], calls = new Map();
  for (const m of messages || []) {
    if (m.note) items.push({ kind: 'note', text: m.vu || m.content });
    else if (m.role === 'user') items.push({ kind: 'user', text: m.vu ?? m.content ?? '' });
    else if (m.role === 'assistant') {
      if (m.content) items.push({ kind: 'assistant', text: m.content });
      for (const t of m.tool_calls || []) { let args = {}; try { args = JSON.parse(t.function.arguments || '{}'); } catch {} const item = { kind: 'tool', id: t.id, name: t.function.name, args, result: null }; calls.set(t.id, item); items.push(item); }
    } else if (m.role === 'tool') { const call = calls.get(m.tool_call_id); if (call) call.result = m.content; }
  }
  return items;
}
async function request(route, body) {
  const response=await fetch(BASE+route, body===undefined?{signal:AbortSignal.timeout(12000)}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>({})); if(!response.ok)throw new Error(data.error||response.statusText||'Request failed'); return data;
}
async function connectServer() {
  try { await request('/api/ping'); return; } catch {}
  // Only a local default address can be started from here.
  if (process.env.QA_URL && !/^http:\/\/(127\.0\.0\.1|localhost):7777$/.test(BASE)) throw new Error('No QwenAgent answers at ' + BASE);
  const server=path.join(__dirname,'server.js');
  const child=spawn(process.execPath,[server,'--no-window'],{cwd:__dirname,detached:true,stdio:'ignore',env:{...process.env,QA_SANS_FENETRE:'1'}});
  child.unref();
  for(let i=0;i<50;i++){await delay(400);try{await request('/api/ping');return;}catch{}}
  throw new Error('QwenAgent backend did not start. Run: node server.js --no-window');
}
function codeFrom(messages) {
  for(let i=(messages||[]).length-1;i>=0;i--){const m=messages[i];if(m.role!=='assistant')continue;const match=String(m.content||'').match(/```[^\n]*\n([\s\S]*?)```/g);if(match?.length)return match.at(-1).replace(/^```[^\n]*\n/,'').replace(/```$/,'');}
  return '';
}

class TerminalApp {
  constructor(){
    this.state=null;this.session=null;this.sessionIndex=0;this.searchResults=null;this.transcript=[];this.input='';this.cursor=0;this.history=[];this.historyIndex=0;this.running=false;this.streamAbort=null;this.streamingText='';this.status='Connecting';this.error='';this.pending=null;this.scroll=0;this.mode='code';this.decoder=new StringDecoder('utf8');this.buffer='';this.paste=false;this.lastMetrics=null;this.lastMetricAt=0;this.resizeTimer=null;this.alive=true;this.focus='input';
  }
  async init(){
    await connectServer();this.state=await request('/api/state');this.mode=this.state.settings?.tuiMode||'code';
    const requested=process.argv.find((x,i)=>i>1&&process.argv[i-1]==='--session');
    if(requested)await this.openSession(requested);else if(this.state.sessions?.length){await this.openSession(this.state.sessions[0].id);}else await this.newSession(this.mode);
    this.enableTerminal();this.status='Ready';this.render();this.refreshTimer=setInterval(()=>this.refreshState().catch(()=>{if(!this.running){this.status='Backend unreachable · retrying';this.render();request('/api/ping').then(()=>{this.status='Reconnected';this.render();}).catch(()=>{});}}),5000);
  }
  enableTerminal(){
    if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('The TUI needs an interactive terminal.');
    process.stdin.setRawMode(true);process.stdin.resume();process.stdin.on('data',b=>this.onData(this.decoder.write(b)));
    process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h');
    process.on('SIGWINCH',()=>{clearTimeout(this.resizeTimer);this.resizeTimer=setTimeout(()=>this.render(),50);});
    process.on('SIGINT',()=>this.interrupt());process.on('SIGTERM',()=>this.exit());process.on('SIGHUP',()=>this.exit());
    this.enabled=true;process.on('exit',()=>this.disableTerminal()); // also after a crash
  }
  disableTerminal(){
    clearInterval(this.refreshTimer);this.streamAbort?.abort();
    if(!this.enabled)return;this.enabled=false;
    if(process.stdin.isTTY){process.stdin.setRawMode(false);process.stdin.pause();}
    process.stdout.write('\x1b[?1000l\x1b[?1006l\x1b[?2004l\x1b[?25h\x1b[?1049l');
  }
  async refreshState(){
    const next=await request('/api/state');this.state=next;
    if(this.session){const s=next.sessions.find(x=>x.id===this.session.id);if(s)this.session={...this.session,...s};if(this.focus!=='sessions'){const i=next.sessions.filter(v=>!v.archive).findIndex(v=>v.id===this.session.id);if(i>=0)this.sessionIndex=i;}}
    this.render();
  }
  async loadSession(id){const s=await request('/api/session?id='+encodeURIComponent(id));if(!s.id)throw new Error('Session not found');this.session=s;this.mode=s.mode||'code';this.focus='input';this.sessionIndex=(this.state?.sessions||[]).filter(v=>!v.archive).findIndex(v=>v.id===id);if(this.sessionIndex<0)this.sessionIndex=0;this.transcript=transcriptOf(s.messages);
    this.scroll=0;this.render();
  }
  async openSession(id){this.streamAbort?.abort();this.streamAbort=null;this.running=false;this.pending=null;await this.loadSession(id);if((this.state?.running||[]).includes(id))this.watch(id);}
  async newSession(mode=this.mode){this.streamAbort?.abort();this.streamAbort=null;this.running=false;this.pending=null;this.mode=mode==='chat'?'chat':'code';const cwd=this.state?.settings?.cwd||os.homedir();const s=await request('/api/session/new',{cwd,mode:this.mode});await this.refreshState();await this.loadSession(s.id);this.status='New '+this.mode+' session';}
  async send(text){
    if(!text.trim())return;
    // Slash commands must remain available while a permission/question prompt is visible.
    if(text.startsWith('/')&&(!this.pending||/^\/(help|new|sessions|search|model|mode|status|copy|stop|clear|quit|exit)(\s|$)/.test(text))){await this.command(text);return;}
    if(this.pending){const p=this.pending;this.pending=null;let value=text.trim();if(p.type==='permission')value=/^(y|yes|allow|a)$/i.test(value);else if(p.type==='plan'&&/^(y|yes|accept)$/i.test(value))value='auto';else if(p.type==='plan'&&/^(n|no|manual)$/i.test(value))value='edits';try{await request('/api/permission',{id:p.id,allow:value});}catch(e){this.pending=p;this.input=text;this.cursor=text.length;throw e;}this.status='Response sent';this.render();return;}
    if(!this.session)await this.newSession(this.mode);
    this.history.push(text);this.historyIndex=this.history.length;this.input='';this.cursor=0;this.status='Sending';this.error='';this.render();
    try{await request('/api/chat',{id:this.session.id,text});this.watch(this.session.id);}catch(e){this.error=e.message;this.status='Error';if(!this.input){this.input=text;this.cursor=text.length;}this.render();}
  }
  async command(line){
    const [name,...parts]=line.trim().slice(1).split(/\s+/),arg=parts.join(' ');
    try{
      if(name==='help'){this.status='/new [chat|code]  /sessions  /search TEXT  /model [N]  /mode [chat|code]  /status  /copy  /stop  /quit';}
      else if(name==='new')await this.newSession(arg||this.mode);
      else if(name==='sessions'){this.searchResults=null;this.focus='sessions';this.sessionIndex=0;this.status='Sessions: use ↑/↓ and Enter, or click a session';}
      else if(name==='search'){if(!arg)throw new Error('Usage: /search TEXT');const found=await request('/api/session/cherche',{q:arg});this.searchResults=found.l||[];this.focus='sessions';this.sessionIndex=0;this.status=this.searchResults.length?`${this.searchResults.length} conversation match(es) · Enter opens the first`:'No matching conversations';}
      else if(name==='model')await this.chooseModel(arg);
      else if(name==='mode'){const m=arg|| (this.mode==='chat'?'code':'chat');if(!['chat','code'].includes(m))throw new Error('Use /mode chat or /mode code');await request('/api/settings',{tuiMode:m});await this.newSession(m);}
      else if(name==='status'){const p=await request('/api/ping');const m=await request('/api/metrics').catch(()=>null);this.status=`Agent ${p.llama} · ${p.running.length} running · ${m?`CPU ${m.cpu??'—'}% · RAM ${m.memory.percent}%`:'metrics unavailable'}`;}
      else if(name==='copy'){const text=codeFrom(this.session?.messages||[]);if(!text)throw new Error('No code block found in the latest assistant messages');await this.copy(text);this.status='Copied last code block';}
      else if(name==='stop'){if(this.session)await request('/api/stop',{id:this.session.id});this.status='Stop requested';}
      else if(name==='quit'||name==='exit'){this.exit();return;}
      else if(name==='clear'){this.scroll=0;}
      else throw new Error('Unknown command. Type /help');
    }catch(e){this.error=e.message;this.status='Command failed';}
    this.focus='input';this.render();
  }
  async chooseModel(arg){
    const models=this.state?.models||[];if(!models.length)throw new Error('No local model list. Configure an OpenAI-compatible endpoint in Settings > Model.');
    if(!arg){this.status='Models: '+models.map((m,i)=>`${i+1}: ${m.name}`).join(' · ')+'  |  /model N';return;}
    const index=Number(arg)-1,model=models[index]||models.find(m=>m.name.toLowerCase()===arg.toLowerCase());if(!model)throw new Error('Model not found. Use /model to list available models.');
    if(this.state.running?.length)throw new Error('Stop active sessions before switching the model.');
    await request('/api/settings',{model:model.path,restart:true});this.status='Model switching: '+model.name;await delay(700);await this.refreshState();
  }
  async watch(id){
    this.streamAbort?.abort();const ctl=new AbortController();this.streamAbort=ctl;this.running=true;this.status='Connecting to stream';this.render();
    for(let attempt=0;this.alive&&!ctl.signal.aborted;){
      let finished=false;
      try{
        const res=await fetch(BASE+'/api/stream?id='+encodeURIComponent(id),{signal:ctl.signal});
        if(res.status===409)break; // the task is over
        if(!res.ok||!res.body)throw new Error('Stream connection failed: HTTP '+res.status);
        const reader=res.body.getReader(),decoder=new TextDecoder();let pending='';
        while(this.alive){const {done,value}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});let cut;while((cut=pending.indexOf('\n\n'))>=0){const block=pending.slice(0,cut);pending=pending.slice(cut+2);for(const line of block.split('\n'))if(line.startsWith('data: ')){let event;try{event=JSON.parse(line.slice(6));}catch{continue;}if(ctl.signal.aborted)return;if(event.type==='done')finished=true;attempt=0;this.onEvent(event);}}}
        if(finished)break;
        throw new Error('Stream closed early');
      }catch(e){
        if(ctl.signal.aborted)return;
        if(++attempt>5){this.error=e.message;this.status='Stream disconnected';break;}
        this.status='Reconnecting ('+attempt+'/5)';this.render();await delay(500*attempt);
      }
    }
    // Another session was opened meanwhile: this stream must not bring the old one back.
    if(!this.alive||ctl.signal.aborted||this.streamAbort!==ctl)return;
    this.running=false;this.streamAbort=null;const failed=this.status==='Stream disconnected';
    try{await this.loadSession(id);await this.refreshState();}catch(e){this.error=e.message;}
    if(!failed)this.status=this.pending?'Waiting for your input':'Ready';this.render();
  }
  onEvent(e){
    if(e.type==='snapshot'){this.session=e.session;this.mode=e.session.mode||this.mode;this.transcript=transcriptOf(e.session.messages);this.pending=null;this.status='Working';}
    else if(e.type==='user')this.transcript.push({kind:'user',text:e.text||''});
    else if(e.type==='status')this.status=e.text||'Working';
    else if(e.type==='draft')this.status='Preparing '+(e.name||'tool')+(e.path?' · '+e.path:'');
    else if(e.type==='progress')this.status='Reading conversation · '+(e.pct||0)+'%';
    else if(e.type==='think')this.status='Thinking…';
    else if(e.type==='text'){let last=this.transcript.at(-1);if(last?.kind!=='assistant'||!last.streaming){last={kind:'assistant',text:'',streaming:true};this.transcript.push(last);}last.text+=e.delta||'';this.status='Generating response';}
    else if(e.type==='tool_call'){this.streamingText='';this.transcript.push({kind:'tool',id:e.id,name:e.name,args:e.args||{},result:null});this.status='Tool · '+e.name;}
    else if(e.type==='tool_result'){const t=this.transcript.findLast(x=>x.kind==='tool'&&x.id===e.id);if(t)t.result=e.output||'';this.status='Tool complete';}
    else if(e.type==='permission'){this.pending={type:'permission',id:e.id};this.status='Permission required · type y or n';this.error='';this.transcript.push({kind:'permission',text:'Permission: '+(e.dit||e.name||'tool')+'\n'+JSON.stringify(e.args||{})+'\n[y] allow  [n] deny'});}
    else if(e.type==='question'){this.pending={type:'question',id:e.id};this.status='Question required · type your answer';this.transcript.push({kind:'note',text:'Question: '+(e.question||'')});}
    else if(e.type==='plan'){this.pending={type:'plan',id:e.id};this.status='Plan approval · auto / edits / or feedback';this.transcript.push({kind:'note',text:'Plan:\n'+(e.plan||'')+'\nType auto, edits, or feedback.'});}
    else if(e.type==='permission_done'||e.type==='repondu'){this.pending=null;this.status='Continuing';}
    else if(e.type==='usage')this.status=`Context ${e.used||0} tokens`+(e.tps?` · ${Math.round(e.tps)} tok/s`:'');
    else if(e.type==='error'){this.error=e.text||'Agent error';this.status='Agent error';this.transcript.push({kind:'note',text:'Error: '+this.error});}
    else if(e.type==='done'){this.running=false;this.pending=null;this.status='Completed';}
    this.render();
  }
  async copy(text){
    const b=Buffer.from(text,'utf8'),osc='\x1b]52;c;'+b.toString('base64')+'\x07';process.stdout.write(osc);
    for(const [cmd,args] of [['wl-copy',[]],['xclip',['-selection','clipboard']],['xsel',['--clipboard','--input']]]){const r=spawnSync(cmd,args,{input:text,encoding:'utf8',timeout:1200,stdio:['pipe','ignore','ignore']});if(!r.error&&r.status===0)break;}
  }
  async interrupt(){if(this.running&&this.session){try{await request('/api/stop',{id:this.session.id});this.status='Stop requested';}catch{}this.render();}else this.exit();}
  exit(){if(!this.alive)return;this.alive=false;this.disableTerminal();process.exit(0);}
  visibleTranscript(maxWidth){
    const lines=[];
    for(const item of this.transcript){
      if(item.kind==='user'){lines.push(color('YOU','blue'));lines.push(...markdown(item.text,maxWidth-2).map(x=>'  '+x));lines.push('');}
      else if(item.kind==='assistant'){lines.push(color('QWEN','green'));lines.push(...markdown(item.text,maxWidth-2).map(x=>'  '+x));lines.push('');}
      else if(item.kind==='tool'){const arg=JSON.stringify(item.args||{});lines.push(color('⚙ '+clean(item.name)+'  '+clip(arg,Math.max(20,maxWidth-12)),'yellow'));if(item.result)lines.push(...String(item.result).split('\n').flatMap(x=>hardWrap(x,maxWidth-4)).slice(0,4).map(x=>color('  '+x,'gray')));}
      else if(item.kind==='permission'){lines.push(...String(item.text).split('\n').flatMap(x=>hardWrap(x,maxWidth)).map(x=>color(x,'yellow')));lines.push('');} // the whole command, as it will run
      else if(item.kind==='note'){lines.push(...markdown(item.text,maxWidth).map(x=>color(x,'yellow')));lines.push('');}
    }
    if(this.running&&this.transcript.at(-1)?.streaming)lines.push(color('▌','cyan'));
    return lines;
  }
  render(){
    if(!this.alive||!process.stdout.isTTY)return;
    const cols=width(),rows=height(),sidebar=cols>=94?Math.min(30,Math.max(24,Math.floor(cols*.26))):0,mainW=cols-sidebar-(sidebar?3:0),bodyH=rows-7;
    const title=' QWENAGENT  /  LINUX TERMINAL';const model=this.state?.settings?.manageServer===false?(this.state.settings.modelName||'Remote model'):(this.state?.models||[]).find(m=>m.path===this.state?.settings?.model)?.name||'Local model';
    const lines=[color(pad(title+'   '+model,cols),'bold'),color('─'.repeat(cols),'gray')];
    const content=this.visibleTranscript(Math.max(24,mainW-3));const maxScroll=Math.max(0,content.length-bodyH);this.scroll=Math.min(this.scroll,maxScroll);const end=content.length-this.scroll,start=Math.max(0,end-bodyH);const shown=content.slice(start,end);
    const sessions=this.sessionList();const selected=sessions.findIndex(s=>s.id===this.session?.id);if(this.focus!=='sessions'&&selected>=0)this.sessionIndex=selected;
    const listTop=Math.max(0,Math.min(this.sessionIndex-(bodyH-3),sessions.length-(bodyH-2)));this.listTop=listTop;this.sidebar=sidebar;
    for(let i=0;i<bodyH;i++){
      let left='';if(sidebar){if(i===0)left=color('  SESSIONS','bold');else if(i===1)left=color('  '+ '─'.repeat(sidebar-4),'gray');else{const idx=i-2+listTop;const s=sessions[idx];left=s?((s.id===this.session?.id?color('› ','cyan'):'  ')+clip(s.title,sidebar-5)):'';if(s&&(this.focus==='sessions'?idx===this.sessionIndex:s.id===this.session?.id))left=color(pad(left.replace(/\x1b\[[0-9;]*m/g,''),sidebar-1),'inverse');}
      }
      const right=shown[i]||'';lines.push(sidebar?padAnsi(left,sidebar-1)+color('│','gray')+' '+fit(right,mainW-2):fit(right,cols));
    }
    const active=this.state?.llama?.state||'unknown';const pending=this.pending?' · INPUT REQUIRED':'';const info=(this.running?'● RUNNING':this.status)+'  ·  '+active+(this.state?.running?.length?' · '+this.state.running.length+' task(s)':'')+pending;
    lines.push(color('─'.repeat(cols),'gray'));lines.push(clip(info,cols));
    const label=this.pending?'REPLY › ':this.mode.toUpperCase()+' › ';const room=Math.max(4,cols-label.length-1);
    const flat=t=>clean(t);let from=0;while(cells(flat(this.input.slice(from,this.cursor)))>=room)from+=this.input.codePointAt(from)>0xffff?2:1; // scroll long input sideways
    const promptRow=lines.length+1;lines.push(color(label,this.pending?'yellow':'cyan')+fit(flat(this.input.slice(from)),room));
    lines.push(color('Ctrl+C stop/exit · Ctrl+N new · Ctrl+F sessions · ↑/↓ history/scroll · /help commands','gray'));
    if(this.error)lines[lines.length-1]=color(clip(this.error,cols),'red');
    process.stdout.write('\x1b[?25l\x1b[H'+lines.slice(0,rows).map(l=>l+'\x1b[K').join('\r\n')+'\x1b[J');
    const cursorCol=Math.min(cols,1+label.length+cells(flat(this.input.slice(from,this.cursor))));
    process.stdout.write(`\x1b[${promptRow};${cursorCol}H\x1b[?25h`);
  }
  async onData(data){
    if(!data)return;this.buffer+=data;
    while(this.buffer){
      if(this.buffer.startsWith('\x1b[<')){const m=this.buffer.match(/^\x1b\[<([0-9]+);([0-9]+);([0-9]+)([Mm])/);if(!m)break;this.buffer=this.buffer.slice(m[0].length);this.mouse(+m[1],+m[2],+m[3],m[4]);continue;}
      if(this.buffer.startsWith('\x1b[200~')){this.paste=true;this.buffer=this.buffer.slice(6);continue;}
      if(this.paste){const end=this.buffer.indexOf('\x1b[201~');if(end<0){let keep=0;for(let n=5;n>0;n--)if(this.buffer.endsWith('\x1b[201~'.slice(0,n))){keep=n;break;}this.insert(this.buffer.slice(0,this.buffer.length-keep));this.buffer=this.buffer.slice(this.buffer.length-keep);break;}this.insert(this.buffer.slice(0,end));this.buffer=this.buffer.slice(end+6);this.paste=false;continue;}
      if(this.buffer.startsWith('\x1b[')||this.buffer.startsWith('\x1bO')){const seq=this.buffer.match(/^\x1b(?:\[[0-9;?]*[A-Za-z~]|O[A-Za-z])/);if(!seq){if(this.buffer.length<12)break;this.buffer=this.buffer.slice(1);continue;}this.buffer=this.buffer.slice(seq[0].length);this.key(seq[0]);continue;}
      if(this.buffer[0]==='\x1b'){this.buffer=this.buffer.slice(1);continue;}
      const cp=this.buffer.codePointAt(0),ch=String.fromCodePoint(cp);this.buffer=this.buffer.slice(ch.length);this.key(ch.charCodeAt(0)<32?ch:ch);
    }
  }
  insert(text){const t=text.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');this.input=this.input.slice(0,this.cursor)+t+this.input.slice(this.cursor);this.cursor+=t.length;this.render();}
  // Size of the character before or at the cursor: an emoji is two UTF-16 units.
  back(){return /[\ud800-\udbff][\udc00-\udfff]$/.test(this.input.slice(0,this.cursor))?2:1;}
  ahead(){return this.input.codePointAt(this.cursor)>0xffff?2:1;}
  mouse(button,x,y,end){if(end==='m')return;if(button&64){this.scroll=Math.max(0,this.scroll+((button&1)?-4:4));this.render();return;}if((button&3)===0&&this.sidebar&&x<this.sidebar&&y>=5){const idx=y-5+(this.listTop||0),s=this.sessionList()[idx];if(s)this.openSession(s.id).catch(e=>{this.error=e.message;this.render();});}}
  key(k){
    if(k==='\x03'){this.interrupt();return;}if(k==='\x04'&&!this.input){this.exit();return;}if(k==='\x0e'){this.newSession().catch(e=>this.fail(e));return;}if(k==='\x0c'){this.scroll=0;this.render();return;}if(k==='\x06'){this.focus='sessions';this.status='Select a session with ↑/↓, Enter to open';this.render();return;}
    if(k==='\r'||k==='\n'){if(this.focus==='sessions'){const s=this.sessionList()[this.sessionIndex];this.focus='input';if(s)this.openSession(s.id).catch(e=>this.fail(e));else this.render();return;}const value=this.input;this.input='';this.cursor=0;this.render();this.send(value).catch(e=>this.fail(e));return;}
    if(k==='\x7f'||k==='\b'){if(this.cursor){const n=this.back();this.input=this.input.slice(0,this.cursor-n)+this.input.slice(this.cursor);this.cursor-=n;}this.render();return;}
    if(k==='\x1b[D'||k==='\x1bOD'){if(this.cursor>0)this.cursor-=this.back();this.render();return;}
    if(k==='\x1b[C'||k==='\x1bOC'){if(this.cursor<this.input.length)this.cursor+=this.ahead();this.render();return;}
    if(k==='\x1b[H'||k==='\x1bOH'||k==='\x1b[1~'){this.cursor=0;this.render();return;}
    if(k==='\x1b[F'||k==='\x1bOF'||k==='\x1b[4~'){this.cursor=this.input.length;this.render();return;}
    if(k==='\x1b[3~'){this.input=this.input.slice(0,this.cursor)+this.input.slice(this.cursor+this.ahead());this.render();return;}
    if(k==='\x1b[A'||k==='\x1bOA'){if(this.focus==='sessions'){this.moveSession(-1);return;}if(!this.input){this.scroll++;this.render();return;}if(this.history.length){this.historyIndex=Math.max(0,this.historyIndex-1);this.input=this.history[this.historyIndex]||'';this.cursor=this.input.length;this.render();}return;}
    if(k==='\x1b[B'||k==='\x1bOB'){if(this.focus==='sessions'){this.moveSession(1);return;}if(!this.input){this.scroll=Math.max(0,this.scroll-1);this.render();return;}if(this.history.length){this.historyIndex=Math.min(this.history.length,this.historyIndex+1);this.input=this.history[this.historyIndex]||'';this.cursor=this.input.length;this.render();}return;}
    if(k==='\x1b[1;5A'||k==='\x1b[5;5~'){this.moveSession(-1);return;}if(k==='\x1b[1;5B'||k==='\x1b[6;5~'){this.moveSession(1);return;}
    if(k==='\x1b[5~'){this.scroll+=8;this.render();return;}if(k==='\x1b[6~'){this.scroll=Math.max(0,this.scroll-8);this.render();return;}
    if(k==='\t'){if(this.input.startsWith('/')){const options=['help','new','sessions','search','model','mode','status','copy','stop','clear','quit'].map(x=>'/'+x);const match=options.find(x=>x.startsWith(this.input));if(match){this.input=match+' ';this.cursor=this.input.length;}}this.render();return;}
    if(k==='\x15'){this.input=this.input.slice(this.cursor);this.cursor=0;this.render();return;}if(k==='\x17'){const left=this.input.slice(0,this.cursor).replace(/\s+\S*$/,'');this.input=left+this.input.slice(this.cursor);this.cursor=left.length;this.render();return;}
    if(k>=' '&&k!=='\x7f'){this.insert(k);return;}
  }
  sessionList(){const all=(this.state?.sessions||[]).filter(s=>!s.archive);return this.searchResults?all.filter(s=>this.searchResults.some(r=>r.id===s.id)):all;}
  moveSession(delta){const sessions=this.sessionList();if(!sessions.length)return;this.sessionIndex=(this.sessionIndex+delta+sessions.length)%sessions.length;this.status=`${this.sessionIndex+1}/${sessions.length} · ${sessions[this.sessionIndex].title} · Enter to open`;if(this.pendingOpenTimer)clearTimeout(this.pendingOpenTimer);this.render();}
  async fail(e){this.error=e.message||String(e);this.status='Error';this.render();}
}

async function main(){
  if(process.argv.includes('--help')||process.argv.includes('-h')){console.log('QwenAgent TUI\n\nUsage: node tui.js [--session ID]\n\nConnects to the existing QwenAgent backend at '+BASE+'. Set QA_URL to use another local OpenAI-compatible QwenAgent instance.');return;}
  if(!process.stdin.isTTY||!process.stdout.isTTY){console.error('QwenAgent TUI needs an interactive terminal.');process.exitCode=2;return;}
  const app=new TerminalApp();try{await app.init();}catch(e){app.disableTerminal();console.error('QwenAgent TUI: '+e.message);process.exitCode=1;}
}
if (require.main === module) main();
module.exports = { TerminalApp, markdown, wrap, hardWrap, fit, cells, transcriptOf, highlightCode };
