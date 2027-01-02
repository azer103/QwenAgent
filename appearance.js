// Theme and effects controller. Persists in QwenAgent's normal settings store.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = async (url, body) => {
    const res = await fetch(url, body === undefined ? {} : { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText || 'Request failed');
    return data;
  };
  const themes = {
    midnight:{name:'Midnight',c:['#10131b','#171b26','#1d2433','#263247','#334158','#283246','#40516b','#0d111a','#e9edf7','#a9b5c9','#75839b','#88aaff','#aec5ff','#111a2b']},
    oled:{name:'OLED',c:['#000000','#050505','#0c0c0c','#151515','#202020','#1b1b1b','#333333','#000000','#f4f4f4','#b9b9b9','#777777','#8ab4ff','#b3ceff','#050505']},
    dracula:{name:'Dracula',c:['#17151f','#282a36','#303342','#383a4a','#45475a','#3b3d4b','#55586b','#191a24','#f8f8f2','#c6c6d0','#8b8da4','#bd93f9','#d0b1ff','#191622']},
    nord:{name:'Nord',c:['#242d3b','#2e3748','#353f52','#3c485d','#4b5870','#3d485b','#56647b','#202938','#eceff4','#c3cbd8','#8794a8','#88c0d0','#a4d5e0','#202d39']},
    tokyo:{name:'Tokyo Night',c:['#151521','#1a1b2e','#202238','#292b45','#36395a','#292d45','#414568','#11121d','#c0caf5','#a9b1d6','#707da8','#7aa2f7','#a4c0ff','#171a2c']},
    catppuccin:{name:'Catppuccin Mocha',c:['#181825','#1e1e2e','#242437','#313244','#45475a','#313244','#585b70','#11111b','#cdd6f4','#bac2de','#7f849c','#cba6f7','#dfc1ff','#181825']},
    gruvbox:{name:'Gruvbox',c:['#1d2021','#282828','#32302f','#3c3836','#504945','#3c3836','#665c54','#1d2021','#ebdbb2','#d5c4a1','#928374','#fabd2f','#fbd66b','#282828']},
    everforest:{name:'Everforest',c:['#1e2320','#272e2a','#2e3732','#37423b','#47534b','#3a453e','#56635a','#1c211e','#d3c6aa','#bdc3a6','#859289','#a7c080','#c1d69b','#242c27']},
    rosepine:{name:'Rosé Pine',c:['#191724','#1f1d2e','#26233a','#2d2a42','#393552','#2d2a42','#524f67','#16141f','#e0def4','#c5c1df','#908caa','#ebbcba','#f3d4d2','#191724']},
    cyberpunk:{name:'Cyberpunk',c:['#090b18','#10152a','#171d38','#20284b','#29355f','#1a2343','#394975','#070914','#effaff','#b5c5e8','#7385b8','#ff4fd8','#ff9be8','#130b22']},
    matrix:{name:'Matrix',c:['#020704','#07100b','#0b1a10','#102518','#173522','#10251a','#28533a','#010503','#d9ffe3','#9ac6a5','#548a64','#4ade80','#8bffad','#021008']},
    amoled:{name:'AMOLED Glass',c:['#000000','#05070b','#0b1019','#101927','#19263a','#141e2e','#263a55','#020407','#edf5ff','#aabbd0','#6f829b','#68d5ff','#a4e8ff','#06121a']},
    arctic:{name:'Arctic Glass',c:['#18232c','#21313d','#2a3d4b','#354e5e','#466377','#304858','#557184','#16222a','#edf7fc','#c4d8e2','#849eac','#86d7ee','#b4effa','#13232c']},
    sunset:{name:'Sunset',c:['#211824','#30202b','#3a2735','#4a3040','#5b3b4c','#472f3f','#68485c','#1d1420','#fff0e8','#dfc3bb','#a88988','#ff9a76','#ffc3a8','#281a22']},
    minimal:{name:'Minimal',c:['#171717','#202020','#292929','#333333','#414141','#303030','#555555','#151515','#f2f2f2','#c0c0c0','#858585','#d0d0d0','#ffffff','#111111']},
  };
  // Not one of the 15: experimental, never the default, the only theme with translucent panels.
  const liquid={name:'Liquid Glass',c:themes.midnight.c};
  const colorKeys=['coque','fond','haut','sur','pris','trait','trait2','code','txt','gris','pale','bleu','bleu2','encre'];
  const effects=[['snow','Snowflakes'],['rain','Rain'],['particles','Floating particles'],['aurora','Aurora background'],['gradient','Animated gradients'],['reflections','Glass reflections'],['mouseGlow','Mouse-following glow'],['cursorTrail','Cursor trail'],['ambient','Ambient lighting'],['stars','Stars'],['scanlines','Scanlines'],['typing','Typing animation'],['transitions','Smooth transitions'],['frosted','Frosted glass']];
  const animated=['snow','rain','particles','aurora','gradient','cursorTrail','stars','typing'];
  const defaults={theme:'midnight',preset:'balanced',blur:12,glassOpacity:60,wallpaper:'builtin',colors:{accent:'',background:'',panel:'',text:''},levels:{},effects:{aurora:true,reflections:true,ambient:true,transitions:true},customThemes:[]};
  let settings={...defaults,effects:{...defaults.effects},colors:{...defaults.colors}}, saveTimer=0, frame=0, pools={snow:[],rain:[],stars:[],particles:[]}, trail=[], testing=null, lastFrame=0, metricTimer=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  // Strength of one effect, 0.1 to 1, set by its slider.
  const level=id=>Math.max(.1,Math.min(1,(Number(settings.levels?.[id]??60)||60)/100));
  function palette(){
    if(settings.theme?.startsWith('custom:')) return settings.customThemes.find(x=>x.id===settings.theme.slice(7))?.colors || themes.midnight.c;
    return (settings.theme==='liquid' ? liquid : themes[settings.theme] || themes.midnight).c;
  }
  function apply(){
    const c=palette(), root=document.documentElement;
    colorKeys.forEach((k,i)=>root.style.setProperty('--'+k,c[i]));
    const custom=settings.colors||{};
    if(custom.accent) root.style.setProperty('--bleu',custom.accent);
    if(custom.background) root.style.setProperty('--fond',custom.background);
    if(custom.panel) root.style.setProperty('--haut',custom.panel);
    if(custom.text) root.style.setProperty('--txt',custom.text);
    root.style.setProperty('--qa-blur',Math.max(0,Math.min(36,Number(settings.blur)||0))+'px');
    root.style.setProperty('--qa-glass-opacity',Math.max(0,Math.min(85,Number(settings.glassOpacity)||0))+'%');
    const glass=settings.theme==='liquid';
    document.body.classList.toggle('qa-glass',glass);
    const wall=String(settings.wallpaper||'none'),custom_=wall.startsWith('custom:'),paper=$('#qa-wallpaper');
    document.body.classList.toggle('qa-wall',wall!=='none'&&glass);
    if(paper){paper.className=custom_?'custom':'builtin';paper.style.backgroundImage=custom_?`url("/api/wallpaper?v=${encodeURIComponent(wall.slice(7))}")`:'';}
    for(const [key] of effects){document.body.classList.toggle('qa-'+key,!!settings.effects?.[key] && !(reduced.matches && animated.includes(key)));root.style.setProperty('--qa-i-'+key,String(level(key)));}
    renderEffects();
  }
  function save(){
    stopTest();apply(); clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>api('/api/settings',{appearance:settings}).catch(e=>{const a=$('#avis'); if(a){a.textContent='Appearance settings: '+e.message;a.classList.add('on');}}),220);
  }
  function escHtml(s){return esc(s);}
  function swatches(c){return `<span class="qa-swatches">${[c[0],c[2],c[7],c[11]].map(x=>`<i style="background:${x}"></i>`).join('')}</span>`;}
  function themeList(){return [...Object.entries(themes).map(([id,t])=>({id,name:t.name,c:t.c})),...(settings.customThemes||[]).map(t=>({id:'custom:'+t.id,name:t.name,c:t.colors})),{id:'liquid',name:liquid.name,c:liquid.c,note:'Experimental · not tested'}];}
  function renderLab(){
    const modal=$('#qa-appearance'); if(!modal)return;
    const selected=settings.theme||'midnight';
    $('#qa-themes',modal).innerHTML=themeList().map(t=>`<button class="qa-theme" data-theme="${escHtml(t.id)}" aria-pressed="${selected===t.id}">${swatches(t.c)}<b>${escHtml(t.name)}</b>${t.note?`<small>${t.note}</small>`:''}</button>`).join('');
    $('#qa-effects-grid',modal).innerHTML=effects.map(([id,label])=>`<div class="qa-effect"><label><input type="checkbox" data-effect="${id}" ${settings.effects?.[id]?'checked':''}><span>${label}</span></label><input type="range" data-level="${id}" min="10" max="100" step="5" value="${Math.round(level(id)*100)}" aria-label="${label} strength"></div>`).join('');
    $('#qa-preset-buttons',modal).querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(settings.preset===b.dataset.preset)));
    for(const [key,id] of [['accent','#qa-accent'],['background','#qa-background'],['panel','#qa-panel'],['text','#qa-text']]) $(id,modal).value=settings.colors?.[key]||palette()[({accent:11,background:1,panel:2,text:8}[key])];
    modal.querySelectorAll('[data-wall]').forEach(b=>b.setAttribute('aria-pressed',String((settings.wallpaper||'none')===b.dataset.wall)));
    $('#qa-blur-value',modal).textContent=(settings.blur??12)+' px'; $('#qa-blur',modal).value=settings.blur??12;
    $('#qa-opacity-value',modal).textContent=(settings.glassOpacity??60)+'%'; $('#qa-opacity',modal).value=settings.glassOpacity??60;
  }
  function createUI(){
    if($('#qa-appearance'))return;
    const button=document.createElement('button'); button.id='qa-appearance-open';button.className='pt';button.title='Appearance Lab';button.setAttribute('aria-label','Open Appearance Lab');button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.3a2.1 2.1 0 0 0 1.6-3.5 1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3C21 7 17 3 12 3Z"/><circle cx="7.5" cy="10" r="1"/><circle cx="11" cy="7" r="1"/><circle cx="15.5" cy="8.5" r="1"/></svg>';
    const footer=$('#g .bas'); if(footer) footer.insertBefore(button,$('#reglB'));
    button.addEventListener('click',openLab);
    const modal=document.createElement('dialog');modal.id='qa-appearance';modal.setAttribute('aria-label','Appearance Lab');
    modal.innerHTML=`<header class="qa-head"><div><h2>Appearance Lab</h2><p>15 themes · experimental Liquid Glass · Effects engine</p></div><span class="spacer"></span><button class="pt" data-close aria-label="Close">✕</button></header><div class="qa-content">
      <section class="qa-section"><h3>Theme library</h3><div id="qa-themes" class="qa-themes"></div></section>
      <section class="qa-section"><h3>Colors and glass</h3><div class="qa-controls">
       <label class="qa-control"><span><b>Accent color</b><small>Primary actions and focus</small></span><input id="qa-accent" type="color"></label>
       <label class="qa-control"><span><b>Main background</b><small>Application background</small></span><input id="qa-background" type="color"></label>
       <label class="qa-control"><span><b>Panel color</b><small>Sidebar and surfaces</small></span><input id="qa-panel" type="color"></label>
       <label class="qa-control"><span><b>Text color</b><small>Primary text</small></span><input id="qa-text" type="color"></label>
       <label class="qa-control"><span><b>Blur intensity <small id="qa-blur-value"></small></b><small>Backdrop blur radius</small></span><input id="qa-blur" type="range" min="0" max="36" step="1"></label>
       <label class="qa-control"><span><b>Glass transparency <small id="qa-opacity-value"></small></b><small>Higher shows more background</small></span><input id="qa-opacity" type="range" min="0" max="85" step="1"></label>
      </div></section>
      <section class="qa-section"><h3>Wallpaper (Liquid Glass theme only)</h3><div class="qa-row"><button class="qa-action" data-wall="builtin">Built-in</button><button class="qa-action" id="qa-wall-pick">Choose image…</button><button class="qa-action" data-wall="none">None</button><input id="qa-wall-file" type="file" accept="image/png,image/jpeg,image/webp" hidden></div></section>
      <section class="qa-section"><h3>Performance preset</h3><div id="qa-preset-buttons" class="qa-row"><button class="qa-action" data-preset="low">Low</button><button class="qa-action" data-preset="balanced">Balanced</button><button class="qa-action" data-preset="ultra">Ultra</button></div><p style="font-size:11px;color:var(--pale);margin-top:8px">Presets tune effect defaults. Every effect remains independently switchable.</p></section>
      <section class="qa-section"><h3>Independent effects</h3><div class="qa-row" style="margin-bottom:10px"><button class="qa-action primary" id="qa-test">Test effects</button><span id="qa-test-result" role="status"></span></div><div id="qa-effects-grid" class="qa-effects-grid"></div><p style="font-size:11px;color:var(--pale);margin-top:8px">Reduced Motion automatically pauses animated effects while keeping the interface usable.</p></section>
      <section class="qa-section"><h3>Custom themes</h3><div class="qa-row"><input id="qa-theme-name" class="ch" style="min-width:180px;flex:1" maxlength="36" placeholder="My custom theme"><button class="qa-action" id="qa-save-custom">Save current colors</button><button class="qa-action" id="qa-export">Export JSON</button><button class="qa-action" id="qa-import">Import JSON</button><input id="qa-import-file" type="file" accept="application/json,.json" hidden></div></section>
      <section class="qa-section"><h3>System monitor</h3><div class="qa-metrics"><div class="qa-metric">CPU <b id="qa-cpu">…</b></div><div class="qa-metric">RAM <b id="qa-ram">…</b></div><div class="qa-metric">GPU <b id="qa-gpu">Not detected</b></div></div></section>
    </div>`;document.body.append(modal);
    const cmd=document.createElement('dialog');cmd.id='qa-command';cmd.setAttribute('aria-label','Command palette');cmd.innerHTML='<input id="qa-command-input" autocomplete="off" placeholder="Type a command… (Esc to close)"><div id="qa-command-list"></div>';document.body.append(cmd);
    for(const d of [modal,cmd])d.addEventListener('close',couche);
    modal.querySelector('[data-close]').onclick=()=>modal.close();modal.addEventListener('click',e=>{if(e.target===modal)modal.close();});
    $('#qa-themes',modal).addEventListener('click',e=>{const b=e.target.closest('[data-theme]');if(!b)return;settings.theme=b.dataset.theme;settings.colors={accent:'',background:'',panel:'',text:''};save();renderLab();});
    modal.addEventListener('change',e=>{const t=e.target;if(t.dataset.effect){settings.effects[t.dataset.effect]=t.checked;save();}else if(t.type==='color'){const k=({ 'qa-accent':'accent','qa-background':'background','qa-panel':'panel','qa-text':'text'})[t.id];if(k){settings.colors[k]=t.value;save();}}});
    modal.addEventListener('input',e=>{const id=e.target.dataset?.level;if(!id)return;settings.levels={...settings.levels,[id]:Number(e.target.value)};save();});
    $('#qa-test',modal).onclick=runTest;
    for(const [id,k] of [['qa-blur','blur'],['qa-opacity','glassOpacity']]) $('#'+id,modal).addEventListener('input',e=>{settings[k]=Number(e.target.value);save();$('#'+id+'-value',modal).textContent=settings[k]+(k==='blur'?' px':'%');});
    $('#qa-preset-buttons',modal).addEventListener('click',e=>{const b=e.target.closest('[data-preset]');if(!b)return;applyPreset(b.dataset.preset);renderLab();});
    $('#qa-save-custom',modal).onclick=()=>{const name=$('#qa-theme-name',modal).value.trim()||'Custom theme';const c=colorKeys.map((k,i)=>getComputedStyle(document.documentElement).getPropertyValue('--'+k).trim()||palette()[i]);const id='c'+Date.now().toString(36);settings.customThemes=[...(settings.customThemes||[]),{id,name,colors:c}].slice(-20);settings.theme='custom:'+id;settings.colors={accent:'',background:'',panel:'',text:''};save();renderLab();};
    modal.querySelectorAll('[data-wall]').forEach(b=>b.onclick=()=>{settings.wallpaper=b.dataset.wall;if(b.dataset.wall!=='none')settings.theme='liquid';save();renderLab();});
    $('#qa-wall-pick',modal).onclick=()=>$('#qa-wall-file',modal).click();$('#qa-wall-file',modal).onchange=pickWallpaper;
    $('#qa-export',modal).onclick=exportTheme;$('#qa-import',modal).onclick=()=>$('#qa-import-file',modal).click();$('#qa-import-file',modal).onchange=importTheme;
    cmd.addEventListener('click',e=>{if(e.target===cmd)cmd.close();});$('#qa-command-input',cmd).addEventListener('input',renderCommands);$('#qa-command-input',cmd).addEventListener('keydown',e=>{const items=[...$('#qa-command-list',cmd).querySelectorAll('button')];let i=items.findIndex(b=>b.getAttribute('aria-selected')==='true');if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();i=(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items.forEach((b,j)=>b.setAttribute('aria-selected',String(j===i)));items[i]?.scrollIntoView({block:'nearest'});}else if(e.key==='Enter'){e.preventDefault();items[i<0?0:i]?.click();}});
  }
  function applyPreset(name){
    const presets={low:{blur:4,glassOpacity:30,level:30,effects:{aurora:false,gradient:false,reflections:false,mouseGlow:false,cursorTrail:false,ambient:false,snow:false,rain:false,particles:false,stars:false,scanlines:false,typing:false,transitions:false,frosted:false}},balanced:{blur:12,glassOpacity:60,level:60,effects:{aurora:true,gradient:false,reflections:true,mouseGlow:false,cursorTrail:false,ambient:true,snow:false,rain:false,particles:false,stars:false,scanlines:false,typing:true,transitions:true}},ultra:{blur:20,glassOpacity:75,level:90,effects:{aurora:true,gradient:true,reflections:true,mouseGlow:true,cursorTrail:true,ambient:true,snow:true,rain:false,particles:true,stars:true,scanlines:false,typing:true,transitions:true}}};
    const p=presets[name]||presets.balanced;settings.preset=name;settings.blur=p.blur;settings.glassOpacity=p.glassOpacity;settings.levels=Object.fromEntries(effects.map(([id])=>[id,p.level]));settings.effects={...p.effects};save();
  }
  const couche=()=>document.dispatchEvent(new Event('couche')); // the built-in browser lies over the page: it must step aside
  function openLab(){const m=$('#qa-appearance');if(!m)return;renderLab();if(!m.open)m.showModal();couche();pollMetrics();}
  function exportTheme(){const data={format:'qwenagent-theme',version:1,name:themeList().find(t=>t.id===settings.theme)?.name||'Custom theme',colors:colorKeys.map((k,i)=>getComputedStyle(document.documentElement).getPropertyValue('--'+k).trim()||palette()[i])};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='qwenagent-theme.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
  async function importTheme(e){const f=e.target.files?.[0];e.target.value='';if(!f)return;if(f.size>65536)return alert('Theme files must be smaller than 64 KiB.');try{const d=JSON.parse(await f.text()),c=d.colors;if(d.format!=='qwenagent-theme'||!Array.isArray(c)||c.length!==14||c.some(x=>typeof x!=='string'||!/^#[0-9a-f]{6}$/i.test(x)))throw new Error('Unsupported theme format or invalid colors.');const id='c'+Date.now().toString(36);settings.customThemes=[...(settings.customThemes||[]),{id,name:String(d.name||'Imported theme').slice(0,36),colors:c}].slice(-20);settings.theme='custom:'+id;settings.colors={accent:'',background:'',panel:'',text:''};save();renderLab();}catch(err){alert('Could not import theme: '+err.message);}}
  async function pickWallpaper(e){const f=e.target.files?.[0];e.target.value='';if(!f)return;try{const r=await fetch('/api/wallpaper',{method:'POST',body:f});if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||r.statusText);settings.wallpaper='custom:'+Date.now();settings.theme='liquid';save();renderLab();}catch(err){alert('Could not set the wallpaper: '+err.message);}}
  function commands(){const list=[['Open Appearance Lab','Open theme, glass and effect settings',openLab],['Theme: Liquid Glass (experimental)','Translucent panels, not tested',()=>{settings.theme='liquid';save();renderLab();}],...effects.map(([id,label])=>['Toggle '+label,'Enable or disable '+label,()=>{settings.effects[id]=!settings.effects[id];save();}]),...['low','balanced','ultra'].map(p=>['Performance: '+p,'Apply '+p+' effect preset',()=>{applyPreset(p);renderLab();}]),...Object.entries(themes).map(([id,t])=>['Theme: '+t.name,'Switch to '+t.name,()=>{settings.theme=id;settings.colors={accent:'',background:'',panel:'',text:''};save();renderLab();}]),['New conversation','Start a new chat',()=>$('#neuf')?.click()],['Focus message input','Jump to the composer',()=>$('#inp')?.focus()]];return list;}
  function renderCommands(){const q=$('#qa-command-input').value.toLowerCase(),l=commands().filter(x=>(x[0]+' '+x[1]).toLowerCase().includes(q)).slice(0,24);$('#qa-command-list').innerHTML=l.map((x,i)=>`<button data-index="${i}" aria-selected="${i===0}"><span>${esc(x[0])}</span><small>${esc(x[1])}</small></button>`).join('');$('#qa-command-list').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{const label=l[i][0];$('#qa-command').close();l[i][2]();});}
  function openCommands(){const d=$('#qa-command');if(!d)return;$('#qa-command-input').value='';renderCommands();d.showModal();couche();$('#qa-command-input').focus();}
  // Each effect has its own particles, so several can run together.
  function fill(kind,base){
    const pool=pools[kind];
    const count=settings.effects?.[kind]?Math.round(base*level(kind)*Math.max(.45,Math.min(1.4,innerWidth*innerHeight/1024000))):0;
    while(pool.length<count)pool.push({x:Math.random()*innerWidth,y:Math.random()*innerHeight,v:Math.random()*.8+.35,r:Math.random(),a:Math.random(),w:Math.random()*2-1});
    pool.length=count;return pool;
  }
  function draw(ctx,now){
    ctx.clearRect(0,0,innerWidth,innerHeight);
    const wrap=p=>{if(p.y>innerHeight+20){p.y=-18;p.x=Math.random()*innerWidth;}if(p.y<-20){p.y=innerHeight+18;p.x=Math.random()*innerWidth;}if(p.x>innerWidth+20)p.x=-18;if(p.x<-20)p.x=innerWidth+18;};
    fill('stars',170).forEach((p,i)=>{const s=1+p.r*2.2,t=.5+.5*Math.sin(now/600+i*7.3);ctx.fillStyle=`rgba(255,244,214,${.2+.75*t*(.4+p.a*.6)})`;ctx.fillRect(p.x,p.y,s,s);if(p.r>.86&&t>.6){ctx.fillRect(p.x-s,p.y+s*.35,s*3,s*.3);ctx.fillRect(p.x+s*.35,p.y-s,s*.3,s*3);}});
    fill('particles',90).forEach((p,i)=>{ctx.fillStyle=`rgba(140,190,255,${.25+p.a*.4})`;ctx.beginPath();ctx.arc(p.x,p.y,1.6+p.r*3.2,0,Math.PI*2);ctx.fill();p.x+=p.w*.5+Math.sin(now/900+i)*.2;p.y-=p.v*.5;wrap(p);});
    ctx.lineCap='round';
    fill('rain',230).forEach(p=>{ctx.strokeStyle=`rgba(150,200,255,${.35+p.a*.4})`;ctx.lineWidth=1+p.r*.8;const len=10+p.r*14;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x-len*.2,p.y+len);ctx.stroke();p.y+=8+p.v*9;p.x-=2;wrap(p);});
    fill('snow',190).forEach((p,i)=>{ctx.fillStyle=`rgba(245,250,255,${.55+p.a*.4})`;ctx.beginPath();ctx.arc(p.x,p.y,1.3+p.r*2.8,0,Math.PI*2);ctx.fill();p.y+=p.v*1.4;p.x+=Math.sin(now/1100+i)*.5;wrap(p);});
    if(settings.effects?.cursorTrail&&trail.length>1){const s=level('cursorTrail');for(let i=1;i<trail.length;i++){const a=i/trail.length;ctx.strokeStyle=`rgba(130,190,255,${a*(.35+s*.6)})`;ctx.lineWidth=1+a*(3+s*10);ctx.beginPath();ctx.moveTo(trail[i-1].x,trail[i-1].y);ctx.lineTo(trail[i].x,trail[i].y);ctx.stroke();}}
  }
  function renderEffects(){
    const canvas=$('#qa-effects-canvas');if(!canvas)return;
    const particles=()=>['snow','rain','particles','stars'].some(k=>settings.effects?.[k]);
    const stop=()=>{cancelAnimationFrame(frame);frame=0;canvas.getContext('2d')?.clearRect(0,0,innerWidth,innerHeight);};
    if(!(particles()||settings.effects?.cursorTrail&&trail.length)||reduced.matches||document.hidden){trail=[];stop();return;}
    if(frame)return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const resize=()=>{const dpr=Math.min(devicePixelRatio||1,1.5);canvas.width=Math.floor(innerWidth*dpr);canvas.height=Math.floor(innerHeight*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);};
    if(!canvas.dataset.ready){resize();addEventListener('resize',resize,{passive:true});canvas.dataset.ready='1';}
    const tick=now=>{frame=requestAnimationFrame(tick);if(now-lastFrame<28)return;lastFrame=now;draw(ctx,now);
      // The trail fades when the pointer rests; with nothing else to draw, the loop stops.
      trail.shift();if(!settings.effects.cursorTrail)trail=[];
      if(!trail.length&&!particles())stop();
    };
    frame=requestAnimationFrame(tick);
  }
  function follow(x,y){
    document.documentElement.style.setProperty('--qa-mx',x+'px');document.documentElement.style.setProperty('--qa-my',y+'px');
    if(settings.effects?.cursorTrail&&!reduced.matches){trail.push({x,y});while(trail.length>12+Math.round(level('cursorTrail')*30))trail.shift();renderEffects();}
  }
  // Effect test: shows each visual effect alone, checks it is really on screen, then restores the user's choice.
  const shows={snow:'#qa-effects-canvas',rain:'#qa-effects-canvas',particles:'#qa-effects-canvas',stars:'#qa-effects-canvas',cursorTrail:'#qa-effects-canvas',aurora:'#qa-aurora',gradient:'#qa-gradient',reflections:'#qa-reflect',mouseGlow:'#qa-glow',ambient:'#qa-ambient',scanlines:'#qa-scanlines',frosted:'#c'};
  function visible(id){
    const el=$(shows[id]);if(!el)return false;
    if(id==='frosted'){const s=getComputedStyle(el);return /blur/.test(s.backdropFilter||s.webkitBackdropFilter||'');}
    if(el.tagName==='CANVAS'){const d=el.getContext('2d').getImageData(0,0,el.width,el.height).data;for(let i=3;i<d.length;i+=4)if(d[i])return true;return false;}
    return Number(getComputedStyle(el).opacity)>0;
  }
  function stopTest(){
    if(!testing)return;const t=testing;testing=null;clearTimeout(t.timer);clearInterval(t.mover);t.banner.remove();
    settings.effects=t.before;trail=[];apply();
  }
  function runTest(){
    stopTest();
    const before=settings.effects,list=effects.filter(([id])=>shows[id]),passed=[],failed=[],paused=[];
    const banner=document.createElement('div');banner.id='qa-test-banner';banner.setAttribute('role','status');banner.innerHTML='<span></span><button class="qa-action">Stop</button>';document.body.append(banner);
    let n=0,angle=0;
    testing={before,banner,mover:setInterval(()=>{if(testing&&(settings.effects.cursorTrail||settings.effects.mouseGlow)){angle+=.22;follow(innerWidth/2+Math.cos(angle)*innerWidth*.3,innerHeight/2+Math.sin(angle)*innerHeight*.22);}},30)};
    const done=()=>{stopTest();openLab();const r=$('#qa-test-result');if(r)r.textContent=`${passed.length}/${list.length} visible`+(paused.length?` · paused by Reduced Motion: ${paused.join(', ')}`:'')+(failed.length?` · not showing: ${failed.join(', ')}`:'');};
    banner.querySelector('button').onclick=done;
    const next=()=>{
      if(n>=list.length)return done();
      const [id,label]=list[n++];settings.effects={[id]:true};trail=[];apply();
      banner.firstElementChild.textContent=`${n}/${list.length} · ${label}`;
      testing.timer=setTimeout(()=>{(reduced.matches&&animated.includes(id)?paused:visible(id)?passed:failed).push(label);next();},2500);
    };
    $('#qa-appearance').close();next();
  }
  function pollMetrics(){clearInterval(metricTimer);const run=async()=>{try{const m=await api('/api/metrics');$('#qa-cpu').textContent=m.cpu==null?'—':m.cpu+'%';$('#qa-ram').textContent=`${(m.memory.used/1073741824).toFixed(1)} / ${(m.memory.total/1073741824).toFixed(1)} GB (${m.memory.percent}%)`;$('#qa-gpu').textContent=m.gpu?`${m.gpu.vendor} ${m.gpu.utilization}% · ${m.gpu.memoryUsedMiB}/${m.gpu.memoryTotalMiB} MiB`:'Not detected';}catch{}};run();metricTimer=setInterval(()=>{if($('#qa-appearance')?.open)run();},4000);}
  function init(){
    createUI();api('/api/state').then(s=>{settings={...defaults,...(s.settings?.appearance||{}),colors:{...defaults.colors,...(s.settings?.appearance?.colors||{})},effects:{...defaults.effects,...(s.settings?.appearance?.effects||{})},levels:{...(s.settings?.appearance?.levels||{})}};apply();}).catch(apply);
    $('#qa-appearance')?.addEventListener('close',()=>clearInterval(metricTimer));
    addEventListener('keydown',e=>{if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='p'){e.preventDefault();openCommands();}});
    addEventListener('pointermove',e=>follow(e.clientX,e.clientY),{passive:true});
    // A scrolling finger cancels pointer events; touch events keep coming.
    for(const t of ['touchstart','touchmove'])addEventListener(t,e=>follow(e.touches[0].clientX,e.touches[0].clientY),{passive:true});
    reduced.addEventListener?.('change',apply);document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;}else renderEffects();});
    const messages=$('#msgs');if(messages)new MutationObserver(()=>{if(settings.effects?.typing&&!reduced.matches){messages.classList.remove('qa-arrival');void messages.offsetWidth;messages.classList.add('qa-arrival');}}).observe(messages,{childList:true});
  }
  const layer=document.createElement('div');layer.id='qa-effects';layer.setAttribute('aria-hidden','true');layer.innerHTML='<div id="qa-reflect"></div><div id="qa-ambient"></div><canvas id="qa-effects-canvas"></canvas><div id="qa-scanlines"></div>';document.body.prepend(layer);
  // Behind the panels when they are see-through, over them when they are solid.
  const back=document.createElement('div');back.id='qa-back';back.setAttribute('aria-hidden','true');back.innerHTML='<div id="qa-wallpaper"></div><div id="qa-gradient"></div><div id="qa-aurora"></div>';document.body.prepend(back);const glow=document.createElement('div');glow.id='qa-glow';document.body.prepend(glow);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
