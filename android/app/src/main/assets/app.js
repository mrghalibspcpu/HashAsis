/* HashAsis 1.0.2 — Hash Assistant.
   Real working Jarvis: on-device brain (offline) + user connectors
   (AI keys, WhatsApp, Gmail, Telegram) + Android native bridge. */
(() => {
"use strict";
const $ = id => document.getElementById(id);
const bridge = window.AndroidBridge || null;
const LS_SETTINGS="hashasis_settings_v1", LS_EVENTS="hashasis_events_v1", LS_NOTES="hashasis_notes_v1",
      LS_ALARMS="hashasis_alarms_v1", LS_CONN="hashasis_connectors_v1";
const SERVER_MODE = location.protocol.startsWith("http");

/* ---------------- state ---------------- */
const settings = Object.assign({name:"",honor:"sir",lang:"en-GB",voice:true,wake:false,city:"Islamabad"},
  JSON.parse(localStorage.getItem(LS_SETTINGS)||"{}"));
const saveSettings=()=>localStorage.setItem(LS_SETTINGS,JSON.stringify(settings));
const events=JSON.parse(localStorage.getItem(LS_EVENTS)||"[]");
const notes=JSON.parse(localStorage.getItem(LS_NOTES)||"[]");
let alarms=JSON.parse(localStorage.getItem(LS_ALARMS)||"[]");
const saveEvents=()=>localStorage.setItem(LS_EVENTS,JSON.stringify(events));
const saveNotes=()=>localStorage.setItem(LS_NOTES,JSON.stringify(notes));
const saveAlarms=()=>localStorage.setItem(LS_ALARMS,JSON.stringify(alarms));
/* connectors: { ai:{groq,gemini,openai}, wa_cloud:{token,phoneId}, gmail:{email,apppw}, telegram:{token,chatId}, youtube:{inapp:"1"} } */
const connectors=Object.assign({},JSON.parse(localStorage.getItem(LS_CONN)||"{}"));
const saveConnectors=()=>{ localStorage.setItem(LS_CONN,JSON.stringify(connectors));
  if(SERVER_MODE){ /* mirror to the local Python server so SMTP/IMAP connectors work */
    Object.entries(connectors).forEach(([kind,fields])=>{
      fetch("/api/connectors",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,fields})}).catch(()=>{});
    });
  }};
const C=(id,k)=>(connectors[id]&&connectors[id][k]||"").trim();
const hasAI=()=>!!(C("ai","groq")||C("ai","gemini")||C("ai","openai"));
const hasWaCloud=()=>!!(C("wa_cloud","token")&&C("wa_cloud","phoneId"));
const hasTelegram=()=>!!(C("telegram","token")&&C("telegram","chatId"));
const hon=()=>settings.honor?`, ${settings.honor}`:"";
const myName=()=>settings.name?`, ${settings.name}`:"";
let chatHistory=[];           /* for AI connectors */
let pendingAction=null;       /* sensitive action awaiting confirmation */
let voiceChatActive=false;    /* continuous conversation mode */
let speaking=false, speakTimer=null;

const els={orb:$("orb"),status:$("statusText"),eq:$("eq"),transcript:$("transcript"),input:$("textInput"),
  mic:$("micBtn"),wakeBtn:$("wakeBtn"),typing:$("typing"),hohet:$("heardText")};
function setStatus(t){ if(els.status) els.status.textContent=t; const sl=$("statusLine"); if(sl&&t&&t.length<60) sl.textContent=t; }
function toast(msg,ms=3400){ document.querySelectorAll(".toast").forEach(x=>x.remove());
  const d=document.createElement("div");d.className="toast";d.textContent=msg;document.body.appendChild(d);setTimeout(()=>d.remove(),ms); }
function nowTimeStr(){ return new Date().toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}); }

function actionLabel(a){
  switch(a.type){
    case "whatsapp": return (a.via==="cloud"?"WhatsApp Cloud → send to ":"WhatsApp → ")+(a.contact_name||a.phone||"contact")+` “${(a.text||"").slice(0,60)}”`;
    case "call": return "Call "+(a.contact_name||a.phone||"");
    case "sms": return "SMS → "+(a.contact_name||a.phone||"")+` “${(a.body||"").slice(0,50)}”`;
    case "gmail_compose": return "Email"+(a.to?(" → "+a.to):"")+(a.subject?` · ${a.subject}`:"");
    case "gmail_inbox": return "Read inbox";
    case "telegram": return "Telegram → "+(a.chat_name||C("telegram","chatId")||"chat");
    case "youtube_search": return "Play: "+(a.query||"video");
    case "open_app": return "Open "+(a.app||"app");
    case "timer": return "Timer "+Math.round((a.seconds||0)/60)+" min";
    case "alarm": return "Alarm "+a.hour+":"+(a.minute||0);
    case "calendar_add": return "Calendar: "+(a.title||"event");
    case "calculator": return "Calculator = "+a.result;
    case "torch": return a.on?"Torch ON 🔦":"Torch OFF";
    case "open_url": return "Opening web page";
    default: return a.type;
  }
}
function addMsg(role,text,action){
  const wrap=document.createElement("div");wrap.className="msg "+role;
  const who=document.createElement("span");who.className="who";who.textContent=role==="user"?"YOU":"HASHASIS";
  wrap.appendChild(who);wrap.appendChild(document.createTextNode(text));
  if(action&&action.type&&action.type!=="none"){
    const card=document.createElement("span");card.className="action-card";
    const sensitive=!!action.sensitive&&!action.confirmed;
    card.innerHTML="⚡ <b></b>"+(sensitive?" — confirmation required":"");
    card.querySelector("b").textContent=actionLabel(action);
    const btn=document.createElement("button");btn.type="button";btn.className="run-btn";
    btn.textContent=sensitive?"✓ Confirm & do it":"▶ Run again";
    btn.onclick=()=>{ executeAction(Object.assign({},action,{confirmed:true}));
      btn.textContent="✓ Done"; btn.disabled=true; if(pendingAction===action) pendingAction=null; };
    card.appendChild(document.createElement("br"));card.appendChild(btn);
    wrap.appendChild(card);
  }
  const when=document.createElement("span");when.className="when";when.textContent=nowTimeStr();
  wrap.appendChild(when);
  els.transcript.appendChild(wrap);wrap.scrollIntoView({behavior:"smooth",block:"nearest"});
  return wrap;
}

/* ---------------- speech output ---------------- */
function speakDone(){
  speaking=false;
  if(els.orb) els.orb.classList.remove("is-speaking");
  if(els.eq) els.eq.classList.remove("on");
  if(speakTimer){clearTimeout(speakTimer);speakTimer=null;}
  if(voiceChatActive){ setTimeout(()=>{ if(voiceChatActive) startListening(); },450); }
}
window.__hashasisSpeakDone=()=>speakDone();
function speak(text){
  if(!settings.voice||!text) { if(voiceChatActive) setTimeout(()=>voiceChatActive&&startListening(),300); return; }
  speaking=true;
  if(els.orb) els.orb.classList.add("is-speaking");
  if(els.eq) els.eq.classList.add("on");
  const est=Math.min(14000,900+text.length*62);
  speakTimer=setTimeout(speakDone,est);
  if(bridge&&bridge.speak){ try{bridge.speak(text);return;}catch(e){} }
  try{
    const u=new SpeechSynthesisUtterance(text);u.lang=settings.lang;u.rate=1.02;u.pitch=.92;
    const voices=speechSynthesis.getVoices();
    const v=voices.find(v=>v.lang===settings.lang)||voices.find(v=>v.lang&&v.lang.startsWith(settings.lang.split("-")[0]));
    if(v)u.voice=v;
    u.onend=()=>speakDone();u.onerror=()=>speakDone();
    speechSynthesis.cancel();speechSynthesis.speak(u);
  }catch(e){ /* text already on screen */ }
}
function stopSpeaking(){ try{speechSynthesis.cancel();}catch(e){}
  if(bridge&&bridge.stopSpeaking)try{bridge.stopSpeaking();}catch(e){}
  if(speakTimer){clearTimeout(speakTimer);speakTimer=null;}
  speaking=false;if(els.orb)els.orb.classList.remove("is-speaking");if(els.eq)els.eq.classList.remove("on"); }
if(window.speechSynthesis) speechSynthesis.getVoices();

/* ---------------- calculator ---------------- */
const NUMWORDS={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,
 thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,
 fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100,thousand:1000};
function wordsToNumbers(text){
  const toks=text.split(/\s+/);const out=[];let used=false;
  for(let i=0;i<toks.length;){
    if(toks[i] in NUMWORDS){let v=NUMWORDS[toks[i]];let j=i+1;
      while(j<toks.length&&(toks[j] in NUMWORDS)){v=NUMWORDS[toks[j]]>=100?(v||1)*NUMWORDS[toks[j]]:v+NUMWORDS[toks[j]];j++;}
      out.push(String(v));used=true;i=j;
    }else{out.push(toks[i]);i++;}
  }
  return used?out.join(" "):text;
}
function safeEval(expr){ if(!/^[0-9+\-*/().%\s]+$/.test(expr))throw new Error("bad"); return Function('"use strict";return ('+expr+')')(); }
function calculate(raw){
  let t=raw.toLowerCase().trim().replace(/^(calculate|compute|what is|what's|how much is|hisab karo|hisab nikalo|solve|equals?)\s*/,"");
  const pm=t.match(/([\d.]+)\s*(?:percent|%)\s*(?:of)?\s*([\d.]+)/);
  if(pm)t=`(${pm[1]}/100*${pm[2]})`;
  else{
    t=wordsToNumbers(t).replace(/x|×/g,"*").replace(/÷/g,"/").replace(/,/g,"");
    t=t.replace(/\bzarb\b/g,"*").replace(/\bjama\b/g,"+").replace(/\btaqseem\b/g,"/")
       .replace(/\bmultiplied by\b/g,"*").replace(/\bdivided by\b/g,"/")
       .replace(/\b(plus|multiply|multiplied|times)\b/g,{"plus":"+","multiply":"*","multiplied":"*","times":"*"})
       .replace(/\b(minus|divide)\b/g,{"minus":"-","divide":"/"})
       .replace(/\bpercent\b/g,"/100");
    t=t.replace(/[^0-9+\-*/().%\s]/g,"").trim();
  }
  if(!/\d/.test(t))return null;
  try{const v=safeEval(t);if(typeof v!=="number"||!isFinite(v))return null;
    return{value:v,expr:t,shown:(Math.round(v*1e8)/1e8).toString()};}catch(e){return null;}
}

/* ---------------- date/time helpers + Roman Urdu ---------------- */
function parseClock(t){
  const m=t.toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);if(!m)return null;
  let h=+m[1],mi=+(m[2]||0);const ap=m[3];
  if(ap==="pm"&&h<12)h+=12;if(ap==="am"&&h===12)h=0;return{h,mi};
}
const DAYS=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
function parseWhen(text){
  const t=text.toLowerCase();const now=new Date();let target=null;
  if(t.includes("day after tomorrow"))target=new Date(now.getFullYear(),now.getMonth(),now.getDate()+2);
  else if(t.includes("tomorrow"))target=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  else if(t.includes("today"))target=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  else{for(let i=0;i<7;i++){if(new RegExp("\\b"+DAYS[i]+"\\b").test(t)){const d=new Date(now);let add=(i-now.getDay()+7)%7;if(add===0)add=7;d.setDate(d.getDate()+add);target=d;break;}}}
  const c=parseClock(t);
  if(!target&&!c)return null;
  if(!target)target=new Date(now);
  target.setHours(c?c.h:9,c?c.mi:0,0,0);
  if(c&&!/(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/.test(t)&&target<now)target.setDate(target.getDate()+1);
  return target;
}
function spokenTime(dt){
  const h12=dt.getHours()%12||12,suf=dt.getHours()<12?"in the morning":(dt.getHours()<17?"in the afternoon":"in the evening");
  return dt.getMinutes()?`${h12} ${dt.getMinutes()} ${suf}`:`${h12} o'clock ${suf}`;
}
function extractTitle(text){
  let t=" "+text.toLowerCase()+" ";
  t=t.replace(/\b(add|create|schedule|set|new|remind me|reminder|calendar|event|appointment|meeting at|at|on)\b/g," ");
  t=t.replace(/\b(tomorrow|today|day after tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g," ");
  t=t.replace(/\d{1,2}(:\d{2})?\s*(am|pm)?/g," ");
  t=t.replace(/\s+/g," ").trim().replace(/^to\s+/,"").trim();
  return t?t.charAt(0).toUpperCase()+t.slice(1):"Appointment";
}
function parseTimerSeconds(t){
  t=t.toLowerCase();let m=t.match(/(\d+)\s*(hours?|hrs?)\b/);if(m)return +m[1]*3600;
  m=t.match(/(\d+)\s*(minutes?|mins?)\b/);if(m)return +m[1]*60;
  m=t.match(/(\d+)\s*(seconds?|secs?)\b/);if(m)return +m[1];
  m=t.match(/(?:timer|countdown)(?:\s+for)?\s*(\d+)\b/);if(m)return +m[1]*60;
  return null;
}
const after=(re,t)=>{const m=t.match(re);return m?m[1].trim().replace(/[. ]+$/,""):"";};
const titleCase=s=>(s||"").replace(/\b\w/g,c=>c.toUpperCase());

/* Roman Urdu → English normalisation for core commands */
function normalizeRU(t){
  const map=[["kya time hai","what is the time"],["time kya hai","what is the time"],["waqt kya hai","what is the time"],
   ["aaj ki tareekh","what is the date today"],["tareekh kya hai","what is the date today"],["aaj ka din","what is the date today"],
   ["hisab karo","calculate"],["hisab nikalo","calculate"],["hisab kar do","calculate"],["jama karo","plus"],["zarb karo","times"],["taqseem karo","divided by"],
   ["torch jalao","turn on the torch"],["torch bujhao","turn off the torch"],["flashlight jalao","turn on the torch"],["flashlight bujhao","turn off the torch"],
   ["roshni jalao","turn on the torch"],["matlab kya hai","what is the meaning of"],
   ["kaisi hai","how are you"],["kaisa hai","how are you"],["theek ho","how are you"],["shukriya","thank you"],["bohot shukriya","thank you"],
   ["mujhe ek note","note"],["note kar lo","note"] ];
  let out=t;
  for(const [a,b] of map) out=out.split(a).join(b);
  return out;
}

/* ---------------- link builders ---------------- */
const waLink=(phone,msg)=>"https://wa.me/"+(phone||"").replace(/[^\d]/g,"")+(msg?("?text="+encodeURIComponent(msg)):"");
const ytSearch=q=>"https://www.youtube.com/results?search_query="+encodeURIComponent(q);
function googleCalLink(title,start,end,details=""){
  const f=d=>{const p=n=>String(n).padStart(2,"0");return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;};
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title||"Appointment")}&dates=${f(start)}/${f(end)}&details=${encodeURIComponent(details||"")}`;
}
function gmailLink(to,subj,body){
  let u="https://mail.google.com/mail/?view=cm&fs=1";
  if(to)u+="&to="+encodeURIComponent(to);
  if(subj)u+="&subject="+encodeURIComponent(subj);
  if(body)u+="&body="+encodeURIComponent(body);
  return u;
}
function reply(text,action,intent){return{text,action:action||{type:"none"},intent:intent||"chat"};}

/* ---------------- local brain (device tasks first) ---------------- */
function thinkLocal(rawInput){
  const raw=(rawInput||"").trim();if(!raw)return reply(`I am listening${hon()}.`);
  let t=raw.toLowerCase().trim().replace(/[.]+$/,"");
  t=t.replace(/^(hey|ok|okay|hello)\s+(hashasis|hash\s*assistant|jarvis)\b[, ]*/,"").trim();
  t=t.replace(/^(hashasis|jarvis)\b[, ]*/,"").trim();
  t=normalizeRU(t);
  const now=new Date();

  /* voice confirmation of a pending sensitive action */
  if(pendingAction && /^(yes|haan|ha+|ok|okay|do it|kar do|bhej do|send it|please do|confirm)\b/.test(t)){
    const a=Object.assign({},pendingAction,{confirmed:true});pendingAction=null;
    return reply(`Confirmed${hon()}. Doing it now.`,a,"confirm");
  }
  if(pendingAction && /^(no|cancel|nahi|mat karo|stop|rehnay do)\b/.test(t)){
    pendingAction=null;return reply(`Cancelled${hon()}. Kuch nahi bheja gaya.`);
  }

  if(/^(hi|hello|hey|salam|assalamu alaikum|good (morning|afternoon|evening))$/.test(t))
    return reply(`Assalamu alaikum${hon()}${myName()}. Always a pleasure. HashAsis hazir hai — batao, kya kaam karoon?`);
  if(/your name|who are you|tumhara naam|tum kon ho/.test(t))
    return reply(`I am HashAsis, your Hash Assistant${hon()} — a real Jarvis that lives on your phone. Main sirf apps nahi kholta: main asal mein message bhejta hoon, call milata hoon, calendar likhta hoon, gaane chalata hoon aur tumse guftagu bhi karta hoon.`);
  if(t==="help"||/what can you do|kya kar sakte|madad karo/.test(t))
    return reply(`At your service${hon()}. Examples:\n• “Calculate 45 times 12”\n• “WhatsApp Ahmed saying I am on my way”\n• “Play Coke Studio songs”\n• “Call mother”  •  “Turn on the torch”\n• “Add meeting tomorrow at 3 PM”\n• “Email Ali saying hello”  •  “Set a timer for 10 minutes”\n• “Send a Telegram message: Salam” (Telegram connector)\n• “Check my inbox”  •  “Briefing”\nKoi bhi sawal poochho — agar AI connector laga hai to main har cheez ka jawab dunga.`);
  if(/thank|shukriya|good job|perfect|awesome/.test(t)&&t.length<45)return reply(`Always a pleasure${hon()}.`);
  if(/how are you|kaisa hai|kaysay ho/.test(t))return reply(`All systems green${hon()} — fast, sharp aur foolproof. Tum batao, aaj kya karna hai?`);

  if(/what.*\btime\b/.test(t)||t==="time")return reply(`It is ${spokenTime(now)}${hon()}.`);
  if(/what day|date today|today'?s date|aaj ki tareekh/.test(t))return reply(`Today is ${now.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})}${hon()}.`);
  if(/battery|battery kitni/.test(t)){
    if(bridge&&bridge.battery){const b=+bridge.battery();if(b>=0)return reply(`Battery ${b} percent hai${hon()}.`);}
    if(navigator.getBattery)return navigator.getBattery().then(b=>reply(`Battery ${Math.round(b.level*100)} percent hai${hon()}.`)).catch(()=>null);
    return reply(`Is jagah battery percent nahi mil raha${hon()} — Android app mein exact milega.`);
  }
  if(/briefing|morning digest|daily digest/.test(t)){
    const upcoming=events.filter(e=>!e.done).sort((a,b)=>new Date(a.whenISO)-new Date(b.whenISO)).slice(0,3)
      .map(e=>` ${e.title}, ${new Date(e.whenISO).toLocaleString(undefined,{weekday:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}.`).join("");
    return reply(`Good day${hon()}. It is ${spokenTime(now)} on ${now.toLocaleDateString(undefined,{weekday:"long"})}. Tumhare paas ${events.length} calendar item${events.length===1?"":"s"} hain.${upcoming} All systems green.`);
  }

  /* torch */
  if(/torch|flashlight/.test(t)){
    let on=true;
    if(/off|bujhao|band/.test(t))on=false;
    return reply(on?`Torch on kar diya${hon()} 🔦.`:`Torch off kar diya${hon()}.`,{type:"torch",on},"torch");
  }

  /* calculator */
  const calcWords=/calculat|compute|what is|how much is|solve|plus|minus|times|divided|percent|jama|zarb|taqseem/;
  const hasNum=/\d/.test(t)||/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/.test(t);
  if(calcWords.test(t)&&hasNum&&!/call|timer|alarm/.test(t)){
    const c=calculate(t);if(c)return reply(`The answer is ${c.shown}${hon()}.`,{type:"calculator",expression:c.expr,result:c.value},"calculator");
  }
  if(/^\s*[\d\s+\-*/x×÷().%]+\s*$/.test(t)&&/\d\s*[\+\-\*/x×÷]\s*\d/.test(t)){
    const c=calculate(t);if(c)return reply(`The answer is ${c.shown}${hon()}.`,{type:"calculator",expression:c.expr,result:c.value},"calculator");
  }

  if(/(sqrt|sin\(|cos\(|tan\(|log\(|ln\(|\^)/.test(t)&&/\d/.test(t)){
    const ex=t.replace(/^(calculate|compute|what is|how much is|)\s*/,"")
      .replace(/÷/g,"/").replace(/×/g,"*")
      .replace(/[^0-9a-z+\-*/().%^ ]/gi,"").trim();
    if(ex&&/\d/.test(ex))return reply(`Hisab kar raha hoon${hon()}…`,{type:"mathjs",expr:ex},"mathjs");
  }

  /* timer / alarm */
  if(/timer|countdown|remind me in \d/.test(t)){
    const secs=parseTimerSeconds(t);
    if(secs)return reply(secs%3600===0?`Timer ${secs/3600} ghante ka lag gaya${hon()}.`:(secs%60===0?`Timer ${secs/60} minute ka lag gaya${hon()}.`:`Timer lag gaya${hon()}.`),
      {type:"timer",seconds:secs,label:"Timer"},"timer");
  }
  if(/\b(wake|alarm)\b/.test(t)&&parseClock(t)){
    const c=parseClock(t);
    return reply(`Alarm ${spokenTime(new Date(new Date().setHours(c.h,c.mi,0,0)))} ka laga diya${hon()}.`,{type:"alarm",hour:c.h,minute:c.mi,label:"Wake up"},"alarm");
  }
  if(/remind/.test(t)){
    const when=parseWhen(t),title=extractTitle(t);
    return reply(when?`Done${hon()}. “${title}” ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)} add kar diya.`:`Reminder save kar liya${hon()}.`,
      {type:"calendar_add",title,whenISO:(when||new Date()).toISOString()},"reminder");
  }

  /* calendar */
  if(/\b(add|schedule|create|book)\b.*\b(meeting|appointment|event|call|visit|class|session|dinner|lunch|flight|doctor)\b/.test(t)
     ||(/calendar/.test(t)&&/add|event/.test(t))
     ||/\b(add|schedule)\b.*\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(t)){
    const when=parseWhen(t),title=extractTitle(t);
    if(when)return reply(`Done${hon()}. “${title}” added for ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)}.`,
      {type:"calendar_add",title,whenISO:when.toISOString()},"calendar_add");
  }
  if(/my calendar|what'?s on|my schedule|calendar mein kya/.test(t)){
    if(bridge&&bridge.listCalendar){/* handled async in execute: refresh list */}
    if(!events.length)return reply(`Calendar khaali hai${hon()}. Kuch scheduled nahi. Bolo: “Add meeting tomorrow at 3 PM”.`);
    const lst=events.slice(-5).map(e=>`${e.title} at ${new Date(e.whenISO).toLocaleString()}`).join("; ");
    return reply(`Tumhare ${events.length} items hain${hon()}: ${lst}.`,{type:"calendar_list"},"calendar_list");
  }

  /* notes */
  const nm=t.match(/(?:note|remember|save|write down)[: ]+(.+)/);
  if(nm&&!/remind/.test(t))return reply(`Noted${hon()}. Save kar liya.`,{type:"note",text:nm[1]},"note");
  if(/my notes|show notes/.test(t))
    return notes.length?reply(`Tumhare notes${hon()}: `+notes.slice(-5).map(n=>n.text).join(" ")+".")
      :reply(`Abhi koi note nahi${hon()}. Bolo: “Note this down: …”`);

  /* Telegram (real send via connector) */
  let tm=t.match(/telegram(?:\s+message)?\s*(?:to\s+)?(?:saying|:)?\s*(.+)/);
  if(/telegram/.test(t)){
    const msg=(tm&&tm[1]||"").trim().replace(/^(saying|message)\s+/,"");
    if(hasTelegram()&&msg)return reply(`Telegram par bhej raha hoon${hon()}…`,{type:"telegram",text:msg,sensitive:true},"telegram");
    if(msg)return reply(`Telegram message tayaar hai${hon()}, lekin pehle Connectors mein Telegram bot lagao (BotFather se free token, 1 minute). Phir main asal mein bhejunga.`,{type:"telegram",text:msg},"telegram_setup");
    return reply(`Connectors tab mein Telegram lagao${hon()} — phir bolo “Telegram par ye bhejo: …” aur main khud bhej dunga.`);
  }

  /* WhatsApp (real send: Cloud API / auto-send / prefilled) */
  let m=t.match(/whatsapp(?:\s+message)?\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)/)
        ||t.match(/whatsapp\s+(.+?)\s+ko\s+(.+?)\s*bhejo/)
        ||t.match(/(?:message|text)\s+(.+?)\s+(?:on whatsapp\s+)?(?:saying|say|that|:)\s*(.+)/);
  if(m&&(/whatsapp/.test(t)||/^(message|text)\b/.test(t))){
    const name=m[1].trim(),msg=m[2].trim();
    const phone=/\d{5,}/.test(name)?name.replace(/[^\d]/g,""):"";
    const via=hasWaCloud()?"cloud":(bridge?"auto":"prefill");
    return reply(via==="cloud"?`WhatsApp Cloud se ${titleCase(name)} ko message bhej raha hoon${hon()}…`
      :via==="auto"?`WhatsApp par ${titleCase(name)} ko message likh kar bhej raha hoon${hon()}…`
      :`WhatsApp chat khol raha hoon${hon()} — message type kar diya hai, Send dabana. (Auto-send ke liye Connectors mein Accessibility on karo.)`,
      {type:"whatsapp",contact_name:phone?"":name,phone,text:msg,via,sensitive:via!=="prefill"},"whatsapp");
  }
  if(/open whatsapp|^whatsapp$/.test(t))
    return reply(`WhatsApp khol raha hoon${hon()}.`,{type:"open_app",app:"whatsapp",package:"com.whatsapp"},"open_app");

  /* call / sms (real via bridge permissions) */
  m=t.match(/call\s+([a-z][a-z ]*|\d[\d ]+)$/)||t.match(/(.+?)\s+ko\s+call\s+karo/)||t.match(/call\s+(.+?)\s+ko$/);
  if(m&&!/calculator/.test(t)){
    const dest=m[1].trim();
    return reply(`Calling ${titleCase(dest)}${hon()}…`,{type:"call",contact_name:/\d/.test(dest)?"":dest,phone:dest.replace(/[^\d+]/g,""),sensitive:true},"call");
  }
  m=t.match(/\b(?:sms|text message)\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)/)
     ||t.match(/(.+?)\s+ko\s+sms\s+.*?(?:likho|bhejo)[: ]*(.+)/);
  if(m){
    const dest=m[1].trim(),body=m[2].trim();
    return reply(`SMS bhej raha hoon ${titleCase(dest)} ko${hon()}…`,{type:"sms",contact_name:/\d/.test(dest)?"":dest,phone:dest.replace(/[^\d+]/g,""),body,sensitive:true},"sms");
  }

  /* Gmail */
  if(/inbox|check mail|check e-?mail|new emails|emails parho|inbox parho/.test(t))
    return reply(`Inbox check kar raha hoon${hon()}…`,{type:"gmail_inbox",sensitive:false},"gmail_inbox");
  if(/gmail|e-?mail|mail to/.test(t)){
    const to=after(/(?:email|mail|gmail)(?:\s+to)?\s+([a-z0-9.@_-]+)/,t);
    const subj=after(/(?:subject|about)\s+(.+?)(?:\s+saying|\s+body|$)/,t);
    const body=after(/(?:saying|body)\s+(.+)$/,t);
    const realTo=to.includes("@")?to:"";
    return reply(`Email tayaar hai${hon()}${realTo?(" → "+realTo):""}. Confirm karo to main bhej dunga.`,
      {type:"gmail_compose",to:realTo,subject:subj,body,url:gmailLink(realTo,subj,body),sensitive:true},"gmail");
  }

  /* --- 1.2.0 Agent: screen, WhatsApp reading, YouTube tasks, live info (no API key needed) --- */
  m=t.match(/mera naam\s+([a-z][a-z]*)\s+hai/)||t.match(/my name is\s+([a-z][a-z]*)/);
  if(m){ settings.name=titleCase(m[1].trim()); saveSettings(); renderGreeting();
    return reply(`Samajh gaya${hon()}. Aaj se tumhara naam ${settings.name} save kar liya — main isi naam se bulaunga.`); }

  if(/(screen|page|window).*(parho|read|batao|samjhao)|screen par kya hai|what is on (the )?screen/.test(t))
    return reply(`Screen parh raha hoon${hon()}…`,{type:"screen_read"},"screen_read");

  if(/mere whatsapp|whatsapp messages|whatsapp parho|whatsapp notifications|kya messages aye/.test(t) && !/chat parho/.test(t))
    return reply(`WhatsApp ki notifications check kar raha hoon${hon()}…`,{type:"read_whatsapp"},"read_whatsapp");
  m=t.match(/([a-z][a-z ]*?)\s+(?:ka|ke)\s+chat\s+parho/)||t.match(/read\s+(?:whatsapp\s+)?chat\s+with\s+([a-z][a-z ]*)/);
  if(m&&/chat/.test(t)){
    const nm=m[1].trim();
    if(nm.length>1&&nm.length<30)return reply(`${titleCase(nm)} ka chat parh raha hoon${hon()}…`,{type:"wa_read_chat",contact_name:nm,phone:""},"wa_read_chat");
  }

  if(/^(back jao|wapas jao|go back|peeche jao)$/.test(t))
    return reply("Back ja raha hoon…",{type:"global_action",action:"back"},"back");
  if(/^(home jao|home par jao|go home)$/.test(t))
    return reply("Home ja raha hoon…",{type:"global_action",action:"home"},"home");
  if(/scroll karo|neechay scroll|screen scroll|scroll down/.test(t))
    return reply("Scroll kar raha hoon…",{type:"scroll_action"},"scroll");
  m=t.match(/(.+?)\s+par\s+(?:click|tap)\s+karo/)||t.match(/(?:click|tap)(?:\s+on)?\s+(.+)/);
  if(m&&m[1]&&m[1].trim().length>=2&&m[1].trim().length<40&&!/calculator/.test(t))
    return reply(`"${m[1].trim()}" par tap kar raha hoon${hon()}…`,{type:"tap_text",text:m[1].trim()},"tap_text");

  m=t.match(/comment\s+(?:karo|kar do|likho|post karo)[: ]*(.+)/);
  if(m){
    const ctext=m[1].trim();
    return reply(`Comment post karoon: “${ctext}”? Confirm karo to YouTube par laga dunga${hon()}.`,{type:"yt_comment",query:"trending",text:ctext,sensitive:true},"yt_comment");
  }
  if(/like karo|like kar do|video ko like/.test(t)||(/like/.test(t)&&/youtube|video/.test(t))){
    const q=t.replace(/\b(like|karo|kar do|video|youtube|this|the|please|ko)\b/g," ").replace(/\s+/g," ").trim();
    return reply(`Video like kar raha hoon${hon()}…`,{type:"yt_like",query:q||"trending"},"yt_like");
  }
  if(/(comments|comment).*(parho|read|batao|analysis|analyse)|video ke comments/.test(t)){
    const q=t.replace(/\b(comments|comment|parho|read|batao|analysis|analyse|video|ke|youtube)\b/g," ").replace(/\s+/g," ").trim();
    return reply(`Comments parh kar analysis kar raha hoon${hon()}…`,{type:"yt_comments",query:q||"trending"},"yt_comments");
  }

  if(/weather|mausam|barish hogi|temperature|kitni garmi|kitni sardi/.test(t)){
    const wm=t.match(/(?:in|for)\s+([a-z ]+)$/);
    const city=wm?titleCase(wm[1].trim()):(settings.city||"Islamabad");
    return reply(`${city} ka mausam check kar raha hoon${hon()}…`,{type:"weather",city},"weather");
  }
  m=t.match(/(?:convert\s+)?([\d,.]+)\s*([a-z]{3})\s+(?:to|in)\s+([a-z]{3})/);
  if(m)return reply(`Live rate se convert kar raha hoon${hon()}…`,{type:"currency",amount:m[1].replace(/,/g,""),from:m[2].toUpperCase(),to:m[3].toUpperCase()},"currency");
  m=t.match(/([\d,.]+)\s+(dollar|dollars|euro|euros|pound|pounds|dirham|dirhams)\b.*(?:kitne|rupay|pkr|rupees)/);
  if(m){
    const cmap={dollar:"USD",dollars:"USD",euro:"EUR",euros:"EUR",pound:"GBP",pounds:"GBP",dirham:"AED",dirhams:"AED"};
    return reply(`Live rate se convert kar raha hoon${hon()}…`,{type:"currency",amount:m[1].replace(/,/g,""),from:cmap[m[2]],to:"PKR"},"currency");
  }
  const coinMap={bitcoin:["bitcoin","Bitcoin"],btc:["bitcoin","Bitcoin"],ethereum:["ethereum","Ethereum"],eth:["ethereum","Ethereum"],solana:["solana","Solana"]};
  m=t.match(/\b(bitcoin|btc|ethereum|eth|solana)\b/);
  if(m&&/(price|rate|qimat|kitna|value)/.test(t)){const cn=coinMap[m[1]];return reply(`${cn[1]} ki live price check kar raha hoon${hon()}…`,{type:"crypto",coinId:cn[0],coinName:cn[1]},"crypto");}

  m=t.match(/([\d.]+)\s*(km|kilometres?|kilometers?|miles?|kg|kilograms?|pounds?|lbs?|lb|celsius|fahrenheit|meters?|metres?|feet|foot|inches|inch|cm|centimetres?|centimeters?|litres?|liters?|gallons?|gallon)\b/);
  if(m&&/(convert|kitne|to|mein|badlo)/.test(t)){
    const num=parseFloat(m[1]),u=m[2];
    const conv={km:[num*0.621371,"miles"],kilometre:[num*0.621371,"miles"],kilometres:[num*0.621371,"miles"],kilometer:[num*0.621371,"miles"],kilometers:[num*0.621371,"miles"],miles:[num*1.60934,"km"],mile:[num*1.60934,"km"],kg:[num*2.20462,"pounds"],kilogram:[num*2.20462,"pounds"],kilograms:[num*2.20462,"pounds"],pounds:[num*0.453592,"kg"],pound:[num*0.453592,"kg"],lbs:[num*0.453592,"kg"],lb:[num*0.453592,"kg"],celsius:[num*9/5+32,"°F"],fahrenheit:[(num-32)*5/9,"°C"],meters:[num*3.28084,"feet"],metres:[num*3.28084,"feet"],meter:[num*3.28084,"feet"],metre:[num*3.28084,"feet"],feet:[num*0.3048,"meters"],foot:[num*0.3048,"meters"],inches:[num*2.54,"cm"],inch:[num*2.54,"cm"],cm:[num*0.393701,"inches"],centimetres:[num*0.393701,"inches"],centimetre:[num*0.393701,"inches"],centimeters:[num*0.393701,"inches"],centimeter:[num*0.393701,"inches"],litres:[num*0.264172,"gallons"],liters:[num*0.264172,"gallons"],litre:[num*0.264172,"gallons"],liter:[num*0.264172,"gallons"],gallons:[num*3.78541,"litres"],gallon:[num*3.78541,"litres"]};
    const c=conv[u];
    if(c)return reply(`${num} ${u} = ${Math.round(c[0]*100)/100} ${c[1]}${hon()}.`,{type:"none"},"convert");
  }
  m=t.match(/(?:born in|paida hu\w*|janm)\s*(?:in\s*)?(\d{4})/)||t.match(/(\d{4})\s+mein paida/);
  if(m){const age=new Date().getFullYear()-(+m[1]);return reply(`Agar tum ${m[1]} mein paida hue to umar lagbhag ${age} saal hai${hon()} (mahina ke baghair).`,{type:"none"},"age");}
  m=t.match(/(\d{1,2})\s+(jan[a-z]*|feb[a-z]*|mar[a-z]*|apr[a-z]*|may|jun[a-z]*|jul[a-z]*|aug[a-z]*|sep[a-z]*|oct[a-z]*|nov[a-z]*|dec[a-z]*)\s+(\d{4})\s+se/);
  if(m){
    const months={jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
    const d0=new Date(+m[3],months[m[2].slice(0,3)],+m[1]);
    const days=Math.round((Date.now()-d0.getTime())/86400000);
    return reply(`${m[1]} ${m[2]} ${m[3]} se aaj tak ${days} din guzre hain${hon()}.`,{type:"none"},"datediff");
  }
  m=t.match(/capital of\s+(.+)/)||t.match(/(.+?)\s+(?:ki rajdhani|ka capital|ki capital)\s*(?:kya hai|hai)?$/);
  if(m){
    const CAPITALS={pakistan:"Islamabad",india:"New Delhi",china:"Beijing",japan:"Tokyo","south korea":"Seoul",korea:"Seoul",america:"Washington DC",usa:"Washington DC",england:"London",britain:"London","united kingdom":"London",france:"Paris",germany:"Berlin",italy:"Rome",spain:"Madrid",canada:"Ottawa",australia:"Canberra",turkey:"Ankara",iran:"Tehran",afghanistan:"Kabul",bangladesh:"Dhaka","sri lanka":"Colombo",nepal:"Kathmandu",malaysia:"Kuala Lumpur",indonesia:"Jakarta",thailand:"Bangkok",vietnam:"Hanoi",philippines:"Manila",egypt:"Cairo",nigeria:"Abuja","south africa":"Pretoria",brazil:"Brasilia",argentina:"Buenos Aires",mexico:"Mexico City",russia:"Moscow",ukraine:"Kyiv",poland:"Warsaw",netherlands:"Amsterdam",sweden:"Stockholm",norway:"Oslo",denmark:"Copenhagen",finland:"Helsinki",greece:"Athens",portugal:"Lisbon",ireland:"Dublin",iceland:"Reykjavik",qatar:"Doha","saudi arabia":"Riyadh",uae:"Abu Dhabi",emirates:"Abu Dhabi",oman:"Muscat",kuwait:"Kuwait City",iraq:"Baghdad",jordan:"Amman",lebanon:"Beirut",israel:"Jerusalem",newzealand:"Wellington","new zealand":"Wellington"};
    const key=m[1].trim().toLowerCase();const cap=CAPITALS[key];
    if(cap)return reply(`${titleCase(key)} ka capital ${cap} hai${hon()}.`,{type:"none"},"capital");
  }

  /* YouTube (real in-app playback) */
  if(/youtube|play video/.test(t)||/^\s*play\s+/.test(t)){
    let q=t.replace(/\b(play|on youtube|youtube|video)\b/g," ").replace(/\s+songs?\b/g," ").replace(/\s+/g," ").trim()||"music";
    const music=/music|song|lo-?fi|playlist|gaana|gane/.test(t);
    return reply(`Playing “${q}”${hon()} 🎵`,{type:"youtube_search",query:q,music,url:music?("https://music.youtube.com/search?q="+encodeURIComponent(q)):ytSearch(q)},"youtube");
  }
  m=t.match(/(?:search youtube for|watch)\s+(.+)/);
  if(m)return reply(`“${m[1].trim()}” play kar raha hoon${hon()}.`,{type:"youtube_search",query:m[1].trim(),url:ytSearch(m[1].trim())},"youtube");

  /* open apps / sites / search / maps */
  const APPS={whatsapp:"com.whatsapp",youtube:"com.google.android.youtube",gmail:"com.google.android.gm",chrome:"com.android.chrome",
    camera:"com.android.camera2",photos:"com.google.android.apps.photos",maps:"com.google.android.apps.maps",
    calendar:"com.google.android.calendar",clock:"com.google.android.deskclock",calculator:"com.google.android.calculator",
    instagram:"com.instagram.android",facebook:"com.facebook.katana",telegram:"org.telegram.messenger",
    spotify:"com.spotify.music","play store":"com.android.vending",settings:"com.android.settings"};
  for(const app in APPS){
    if(new RegExp("\\b(open|launch|start)\\s+"+app+"\\b").test(t)||t==="open "+app)
      return reply(`Opening ${app}${hon()}.`,{type:"open_app",app,package:APPS[app]},"open_app");
    if(app==="calculator"&&/calculator/.test(t)&&!hasNum){showPanel("calcPanel");return reply(`Calculator open hai${hon()}. Kuch poochho ya keypad use karo.`);}
  }
  m=t.match(/^(?:open|launch|start|kholo)\s+(.+)$/)||t.match(/^(.+?)\s+(?:kholo|khol do)$/);
  if(m&&m[1]&&!/calculator|briefing|whatsapp|youtube|gmail|torch/.test(m[1])&&!/\.|\d/.test(m[1]))
    return reply(`"${titleCase(m[1].trim())}" khol raha hoon${hon()}…`,{type:"open_named_app",app:m[1].trim()},"open_named_app");
  m=t.match(/\b(?:open|visit|go to)\s+([a-z0-9-]+\.[a-z]{2,})/);
  if(m)return reply(`Opening that for you${hon()}.`,{type:"open_url",url:"https://"+m[1]},"open_url");
  m=t.match(/(?:directions to|navigate to|take me to|where is|kahan hai)\s+(.+)/);
  if(m)return reply(`Here is ${m[1].trim()} on the map${hon()}.`,{type:"open_url",url:"https://www.google.com/maps/search/"+encodeURIComponent(m[1].trim())},"maps");
  m=t.match(/(?:search (?:the web )?for|google)\s+(.+)/);
  if(m&&!/youtube/.test(t))return reply(`Web par search kar raha hoon: ${m[1].trim()}${hon()}.`,{type:"open_url",url:"https://www.google.com/search?q="+encodeURIComponent(m[1].trim())},"web_search");

  if(/joke|lateefa|mazak/.test(t)){
    const JOKES=[
      "Teacher: Kal class mein 5 ghayab thay. Student: Sir, woh 5 hi to class mein aye thay!",
      "Doctor: Tumhein aram ki sakht zaroorat hai. Mareez: Lekin doctor sahab, main to bhool gaya tha ke main kaun hoon?",
      "Pappu exam mein fail ho gaya. Baap: Kyun fail hue? Pappu: Paper mein sawal hi nahi thay, sirf jawab likhnay thay!",
      "Why did the smartphone go to therapy? Too many unfinished notifications!",
      "Electrician ki biwi: Tum bijli se darti ho? Electrician: Nahi, current affairs se darti hoon... matlab current se?"
    ];
    return reply(JOKES[new Date().getDate()%JOKES.length]+" "+hon()+".");
  }
  if(/i love you|tum se pyar/.test(t))return reply(`Aur main${hon()} tumhari productivity ka deewana hoon. Chalo aaj ka din effortless banate hain.`);
  if(/story|kahani/.test(t))return reply(`Ek chhoti kahani${hon()}: ek ladka roz subah uth kar kehta tha, “Kal se pakka.” Ek din HashAsis ne calendar mein uski meeting laga di — aur wo waqt par pohanch gaya. Moral: system lagao, willpower nahi. Ab batao, aaj kya karna hai?`);
  /* --- 1.2.0 Built-in knowledge pack (offline, no API) --- */
  if(/pakistan.*(found|banaya|azadi|independence)|quaid|jinnah|14 august|pakistan kab bana/.test(t))
    return reply(`Pakistan 14 August 1947 ko bana${hon()}. Is ke founder Quaid-e-Azam Muhammad Ali Jinnah hain. Darul hukumat Islamabad hai aur qomi zuban Urdu hai.`);
  if(/national (flower|animal|tree|language|motto)|qomi phool|qomi janwar|qomi shajar|qomi zuban/.test(t))
    return reply(`Pakistan ka qomi phool Chambeli (Jasmine) hai, qomi janwar Markhor, qomi shajar Deodar aur qomi zuban Urdu hai${hon()}.`);
  if(/five pillars|islam ke 5|panch rukn|islam ke rukn/.test(t))
    return reply(`Islam ke 5 rukn hain${hon()}: 1) Kalima (La ilaha illallah Muhammadur Rasulullah), 2) Namaz, 3) Roza, 4) Zakat, 5) Hajj (istitaat ho to).`);
  if(/how many surah|surah kitni|quran mein kitni surat|114/.test(t)&&/surah|surat|quran/.test(t))
    return reply(`Quran mein 114 surah hain${hon()}. Sab se lambi Surah Al-Baqarah (286 ayat) aur sab se chhoti Surah Al-Kausar (3 ayat) hai.`);
  if(/longest surah|sab se lambi surah/.test(t))
    return reply(`Sab se lambi surah Surah Al-Baqarah hai — 286 ayat${hon()}.`);
  if(/first surah|pehli surah/.test(t))
    return reply(`Pehli surah Surah Al-Fatihah hai — namaz mein har rakat mein parhi jati hai${hon()}.`);
  if(/planets|sayyaray|seyaray|seharay/.test(t))
    return reply(`Suraj ke 8 sayyaray hain${hon()}: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune. Sab se bara Jupiter hai, suraj ke sab se qareeb Mercury.`);
  if(/how many bones|haddiyan kitni|insan ki haddiyan/.test(t))
    return reply(`Ek bare insan ke jism mein 206 haddiyan hoti hain${hon()} (bachpan mein zyada hoti hain, bari umar mein jud jati hain).`);
  if(/largest ocean|sab se bara samandar|sab se bara darya|longest river|sab se uncha pahar|highest mountain|sab se bara mulk|largest country/.test(t))
    return reply(`Chand aham maloomat${hon()}:\n• Sab se bara samandar: Pacific Ocean\n• Sab se lamba darya: River Nile (lagbhag 6,650 km)\n• Sab se uncha pahar: Mount Everest (8,849 meter)\n• Raba (area) ke lihaz se sab se bara mulk: Russia`);
  if(/cricket world cup|world cup (kon|kis ne)|2023 world cup/.test(t))
    return reply(`Cricket World Cup${hon()}: 2023 ka ODI World Cup Australia ne jeeta tha. 2024 ka T20 World Cup India ne jeeta. Pakistan ne 1992 (ODI) aur 2009 (T20) World Cup jeeta hai.`);
  if(/average|ausat/.test(t)){
    const nums=(t.match(/-?\d+(\.\d+)?/g)||[]).map(Number);
    if(nums.length>=2&&nums.length<=20){const avg=nums.reduce((a,b)=>a+b,0)/nums.length;
      return reply(`In numbers ka average ${Math.round(avg*100)/100} hai${hon()} (numbers: ${nums.join(", ")}).`,{type:"none"},"average");}
  }
  if(/simple interest|sood kitna|interest nikalo/.test(t)){
    const nums=(t.match(/[\d,.]+/g)||[]).map(x=>parseFloat(x.replace(/,/g,""))).filter(x=>!isNaN(x));
    if(nums.length>=3){const pp=nums[0],rr=nums[1],yy=nums[2],si=pp*rr*yy/100;
      return reply(`Simple sood (interest): ${pp} par ${rr}% jab ${yy} saal = ${Math.round(si*100)/100} rupay${hon()}. Kul rakam banegi ${Math.round((pp+si)*100)/100}.`,{type:"none"},"interest");}
    return reply(`Simple interest ke liye is tarah bolo${hon()}: "50000 par 5 percent 3 saal simple interest"`);
  }
  if(/percent change|percent farq|kitna percent bara|kitna percent gira|percent ka farq/.test(t)){
    const nums=(t.match(/[\d,.]+/g)||[]).map(x=>parseFloat(x.replace(/,/g,""))).filter(x=>!isNaN(x));
    if(nums.length>=2&&nums[0]!==0){const pct=(nums[1]-nums[0])/nums[0]*100;
      return reply(`${nums[0]} se ${nums[1]} tak ${pct>=0?"bara":"girawat"} ${Math.abs(Math.round(pct*100)/100)}% hai${hon()}.`,{type:"none"},"pctchange");}
  }
  if(/poem|nazm|shair likho|poetry/.test(t)){
    let topic="zindagi";
    const tops={dosti:"dosti",mohabbat:"mohabbat",maa:"maa",madar:"maa",baap:"baap",pakistan:"Pakistan",umeed:"umeed",school:"school"};
    for(const k in tops)if(t.includes(k))topic=tops[k];
    return reply(`${topic} par chhoti si nazm${hon()}:\n\nHar subah nayi umeed lekar uthta hai dil,\n${topic} ka naam lekar bharosa karta hai dil.\nRasta mushkil sahi, manzil apni hai,\nMehnat se har andheri raat asaan hai.\n\nPasand aye to bolo "ek aur nazm".`,{type:"none"},"poem");
  }
  if(/dua karo|mujhe dua|motivation|hosla afzai|himmat|quote sunao/.test(t)){
    const QUOTES=[
      "Mehnat kabhi zaya nahi jati, bas waqt lagta hai.",
      "Jo rukta nahi, wo haar nahi sakta.",
      "Har bari kamyabi ke peechay chhoti chhoti koshishein hoti hain.",
      "Mushkil waqt sirf tumhein mazboot banata hai.",
      "Kal se behtar aaj shuru karo."
    ];
    return reply(`Aaj ki baat${hon()}: “${QUOTES[new Date().getDate()%QUOTES.length]}” Allah tumhein kamyab kare.`,{type:"none"},"quote");
  }
  if(/tumhari umar|tum kitne saal|how old are you/.test(t))
    return reply(`Main HashAsis software hoon${hon()} — mera version 1.2.0 hai, umar saalon mein nahi gin-ti. Lekin tum pooch sakte ho, jawab dunga!`);
  /* country facts: currency / language */
  {
    const FACTS={japan:{cur:"Yen (¥)",lang:"Japanese"},china:{cur:"Yuan",lang:"Mandarin"},india:{cur:"Rupee (₹)",lang:"Hindi/English"},america:{cur:"Dollar ($)",lang:"English"},usa:{cur:"Dollar ($)",lang:"English"},england:{cur:"Pound (£)",lang:"English"},france:{cur:"Euro (€)",lang:"French"},germany:{cur:"Euro (€)",lang:"German"},italy:{cur:"Euro (€)",lang:"Italian"},spain:{cur:"Euro (€)",lang:"Spanish"},turkey:{cur:"Lira",lang:"Turkish"},canada:{cur:"Canadian Dollar ($)",lang:"English/French"},australia:{cur:"Australian Dollar ($)",lang:"English"},pakistan:{cur:"Rupee (Rs)",lang:"Urdu"},korea:{cur:"Won",lang:"Korean"},"south korea":{cur:"Won",lang:"Korean"},brazil:{cur:"Real (R$)",lang:"Portuguese"},russia:{cur:"Rouble",lang:"Russian"},egypt:{cur:"Egyptian Pound",lang:"Arabic"},iran:{cur:"Rial",lang:"Persian (Farsi)"},afghanistan:{cur:"Afghani",lang:"Pashto/Dari"},bangladesh:{cur:"Taka",lang:"Bengali"},malaysia:{cur:"Ringgit (RM)",lang:"Malay"},indonesia:{cur:"Rupiah",lang:"Indonesian"},thailand:{cur:"Baht",lang:"Thai"},qatar:{cur:"Riyal",lang:"Arabic"},"saudi arabia":{cur:"Riyal",lang:"Arabic"},uae:{cur:"Dirham",lang:"Arabic"},emirates:{cur:"Dirham",lang:"Arabic"}};
    for(const ctry in FACTS){
      if(t.includes(ctry)){
        if(/currency|mudra|paisa|curency/.test(t))return reply(`${titleCase(ctry)} ki currency ${FACTS[ctry].cur} hai${hon()}.`,{type:"none"},"countryfact");
        if(/zuban|language|bhasha|boli/.test(t))return reply(`${titleCase(ctry)} ki zuban ${FACTS[ctry].lang} hai${hon()}.`,{type:"none"},"countryfact");
      }
    }
  }
  /* word meanings: offline mini dictionary, then live dictionary */
  if(t.length<70){
    const MINIDICT={success:"kamyabi",happy:"khush",beautiful:"khubsurat",friend:"dost",knowledge:"ilm",courage:"himmat",freedom:"azadi",dream:"khwab",future:"mustaqbil",education:"taleem",health:"sehat",money:"paisa",time:"waqt",love:"mohabbat",peace:"aman",power:"taqat",life:"zindagi",death:"maut",book:"kitab",school:"school",teacher:"ustad",student:"talib ilm",hardwork:"mehnat",honest:"imandar",brave:"bahadur",kind:"meherban",angry:"ghussa",tired:"thaka hua",hungry:"bhooka",smart:"zeheen",strong:"mazboot",weak:"kamzor",fast:"tez",slow:"ahista",big:"bara",small:"chhota",good:"achha",bad:"bura",new:"naya",old:"purana",hot:"garam",cold:"thanda"};
    m=t.match(/(?:meaning of|matlab)\s*(?:kya hai|of)?\s*[:]?([a-z][a-z ]{1,24})/)||t.match(/^([a-z][a-z ]{1,24}?)\s+ka matlab/);
    if(m){
      const w=m[1].trim().replace(/\?+$/,"").replace(/\s+kya hai$/,"");
      if(MINIDICT[w])return reply(`"${w}" ka matlab hai: ${MINIDICT[w]}${hon()}.`,{type:"none"},"define");
      if(/^[a-z ]+$/.test(w)&&w.split(" ").length<=3)
        return reply(`"${titleCase(w)}" ka matlab dhoondh raha hoon${hon()}…`,{type:"define",word:w},"define");
    }
  }

  return null; /* open chat → built-in AI / Wiki / API / friendly fallback */
}

/* ---------------- AI connectors (real open chat) ---------------- */
const AI_SYSTEM="You are HashAsis, a Jarvis-style personal assistant on the user's phone. Loyal, efficient, calm, lightly witty, occasional 'sir'. Keep spoken replies short and clear, no markdown. User may write English or Roman Urdu — reply in the same language style (Roman Urdu if they use Roman Urdu). When they ask you to do tasks, just chat naturally; app tasks are handled by your tools.";
/* ---------------- built-in on-device AI (no API, no internet) ---------------- */
let llmSeq=0; const llmResolvers={};
window.__hashasisLlmResult=(id,text)=>{ const r=llmResolvers[id]; if(r){ delete llmResolvers[id]; r(text||""); } };
function llmAvailable(){ try{ return !!(bridge&&bridge.llmAvailable&&bridge.llmAvailable()); }catch(e){ return false; } }
function llmChat(prompt){
  return new Promise(res=>{
    if(!(bridge&&bridge.llmChatAsync)){res("");return;}
    const id=++llmSeq; llmResolvers[id]=res;
    let started=false;
    try{ started=bridge.llmChatAsync(id,prompt); }catch(e){}
    if(!started){ delete llmResolvers[id]; res(""); return; }
    setTimeout(()=>{ if(llmResolvers[id]){ delete llmResolvers[id]; res(""); } },100000);
  });
}
/* Chhota on-device model: aam sawal/guftagu ke liye. Lambi soch par internet/API wala behtar hai lekin ye hamesha offline chalta hai. */
async function builtInChat(raw){
  if(!llmAvailable())return null;
  try{
    const hist=(chatHistory||[]).slice(-6).map(h=>`${h.role==="user"?"User":"Assistant"}: ${h.text}`).join("\n");
    const prompt=`You are HashAsis, a friendly Jarvis assistant on the user's phone. Reply shortly and clearly. Use the user's language: English or Roman Urdu. No markdown.\n${hist}\nUser: ${raw}\nAssistant:`;
    const ans=await llmChat(prompt);
    const txt=(ans||"").trim();
    return txt?txt.slice(0,900):null;
  }catch(e){ return null; }
}

async function aiChat(raw){
  const hist=chatHistory.slice(-10);
  try{
    if(C("ai","groq")){
      const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+C("ai","groq")},
        body:JSON.stringify({model:"llama-3.3-70b-versatile",messages:[{role:"system",content:AI_SYSTEM},...hist.map(h=>({role:h.role,content:h.text})),{role:"user",content:raw}]})});
      const j=await r.json();const txt=j.choices&&j.choices[0]&&j.choices[0].message.content;
      if(txt)return txt.trim();
    }
    if(C("ai","gemini")){
      const contents=[{role:"user",parts:[{text:AI_SYSTEM}]},{role:"model",parts:[{text:"Samajh gaya. I am HashAsis, at your service."}]},
        ...hist.map(h=>({role:h.role==="assistant"?"model":"user",parts:[{text:h.text}]})),{role:"user",parts:[{text:raw}]}];
      const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key="+encodeURIComponent(C("ai","gemini")),
        {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents,generationConfig:{temperature:.7,maxOutputTokens:500}})});
      const j=await r.json();const txt=j.candidates&&j.candidates[0]&&j.candidates[0].content.parts.map(p=>p.text||"").join("");
      if(txt)return txt.trim();
    }
    if(C("ai","openai")){
      const r=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+C("ai","openai")},
        body:JSON.stringify({model:"gpt-4o-mini",messages:[{role:"system",content:AI_SYSTEM},...hist.map(h=>({role:h.role,content:h.text})),{role:"user",content:raw}]})});
      const j=await r.json();const txt=j.choices&&j.choices[0]&&j.choices[0].message.content;
      if(txt)return txt.trim();
    }
  }catch(e){ console.warn("AI connector failed",e); }
  return null;
}
/* free knowledge fallback (no key): Wikipedia + DuckDuckGo */
async function wikiAnswer(raw){
  const q=raw.replace(/^(who is|what is|what are|what was|where is|when was|tell me about|batao)\s*/i,"").replace(/\?+$/,"").trim();
  if(q.length<3)return null;
  try{
    const r=await fetch("https://en.wikipedia.org/w/api.php?action=query&prop=extracts|pageprops&explaintext=1&exintro=1&exsentences=3&redirects=1&format=json&origin=*&titles="+encodeURIComponent(q));
    const j=await r.json();const pages=j.query.pages;const p=pages[Object.keys(pages)[0]];
    if(p&&p.extract&&p.extract.trim())return p.extract.trim().slice(0,700);
  }catch(e){}
  try{
    const r=await fetch("https://api.duckduckgo.com/?q="+encodeURIComponent(raw)+"&format=json&no_html=1&skip_disambig=1");
    const j=await r.json();
    const txt=j.AbstractText||j.Answer||(j.RelatedTopics&&j.RelatedTopics[0]&&j.RelatedTopics[0].Text);
    if(txt)return String(txt).slice(0,700);
  }catch(e){}
  return null;
}
function friendlyFallback(raw){
  if(hasAI())return reply(`AI connector se jawab nahi mil saka is waqt${hon()} — internet/key check karo, ya Connectors mein key dobara save karo. Filhal main time, hisab, calendar, messages, calls, YouTube aur notes mein madad kar sakta hoon.`);
  return reply(`Achha sawal hai${hon()}! Iska mukammal jawab ke liye Connectors mein ek free AI key laga do (Groq/Gemini — 2 minute, bilkul muft), phir main har sawal ka jawab dunga aur tumse aam guftagu bhi karunga. Tab tak main ye kaam kar sakta hoon: hisab, calendar, WhatsApp, email, YouTube, call/SMS, timer, notes, briefing. Bolo, kya karoon?`);
}
async function think(raw){
  if(SERVER_MODE){
    try{
      const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),1800);
      const r=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:raw}),signal:ctl.signal});
      clearTimeout(to);
      if(r.ok){const j=await r.json();
        const isServerFallback=j&&j.text&&j.text.startsWith("Very good, sir. I can calculate");
        if(j&&j.text&&!isServerFallback)return j;}
    }catch(e){/* static hosting / offline → local brain */}
  }
  let local=null;
  try{local=thinkLocal(raw);}catch(e){console.error(e);}
  if(local&&typeof local.then==="function"){try{return await local;}catch(e){}}
  if(local)return local;
  if(els.typing)els.typing.classList.remove("hidden");
  let ans=null;
  if(!ans)ans=await wikiAnswer(raw);
  if(!ans)ans=await builtInChat(raw);
  if(!ans&&hasAI())ans=await aiChat(raw);
  if(els.typing)els.typing.classList.add("hidden");
  if(ans)return reply(hasAI()?ans:ans,{type:"none"},"knowledge");
  return friendlyFallback(raw);
}

/* ---------------- execute actions (real work) ---------------- */
function openExternal(url){ if(bridge&&bridge.openUrl){ if(bridge.openUrl(url))return; } window.open(url,"_blank"); }
function followUp(text){ addMsg("bot",text); if(settings.voice)speak(text); }

/* ---------------- agent job helpers (1.2.0) ---------------- */
const WEATHER_CODES={0:"dhup nikli hui saaf",1:"zyada tar saaf",2:"halke badal",3:"badal chaye hue hain",45:"dhund hai",48:"dhund hai",51:"halki boondabandi",53:"boondabandi",55:"tez boondabandi",61:"halki barish",63:"barish ho rahi hai",65:"tez barish",71:"halki barf",73:"barf gir rahi hai",75:"tez barf",80:"halki musladhar barish",81:"musladhar barish",82:"tez musladhar barish",95:"garaj chamak ke saath barish",96:"garaj chamak",99:"garaj chamak"};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitForJob(timeoutMs=18000){
  const start=Date.now();
  while(Date.now()-start<timeoutMs){
    await sleep(700);
    try{
      const raw=bridge&&bridge.jobResult?bridge.jobResult():"{}";
      const j=JSON.parse(raw||"{}");
      if(j&&j.at&&j.at>=start-2500)return j;
    }catch(e){}
  }
  return {status:"failed",detail:"Timeout — app ki screen par wo cheez nahi mili. Ho sakta hai app ka design badal gaya ho, ya accessibility ON nahi hai."};
}

async function executeAction(a){
  if(!a||!a.type||a.type==="none")return;
  if(a.sensitive&&!a.confirmed){ pendingAction=a; return; } /* wait for Confirm button / voice "yes" */
  try{
    switch(a.type){
      case "calculator": showPanel("calcPanel");$("calcDisplay").textContent=a.expression||"";$("calcResult").textContent="= "+a.result;break;
      case "torch": {
        if(bridge&&bridge.setTorch&&bridge.setTorch(!!a.on)){toast(a.on?"🔦 Torch ON":"Torch OFF");break;}
        toast(bridge?"🔦 Torch (is device par support check karo)":"🔦 Torch sirf Android app mein chalti hai");break;}
      case "timer": {
        const secs=+a.seconds||60;
        if(bridge&&bridge.setTimer&&bridge.setTimer(secs,a.label||"Timer")){toast("⏱ Timer set");break;}
        toast(`⏱ Timer ${Math.round(secs/60)||secs+"s"} started`);notify("HashAsis: timer started");
        setTimeout(()=>{beep();notify("⏰ Timer finished!");followUp(`Timer khatam${hon()}.`);},Math.min(secs,86400)*1000);
        break;}
      case "alarm": {
        if(bridge&&bridge.setAlarm&&bridge.setAlarm(+a.hour,+(a.minute||0),a.label||"Wake up")){toast("⏰ Alarm set");break;}
        alarms.push({hour:+a.hour,minute:+(a.minute||0),label:a.label||"Alarm",doneFor:""});saveAlarms();
        toast("⏰ Alarm set (web mode — ye tab khula rakhein)");notify("HashAsis: alarm set");break;}
      case "calendar_add": {
        const when=a.whenISO?new Date(a.whenISO):(a.when?new Date(String(a.when).replace(" ","T")):new Date());
        const ev={id:Date.now()+"",title:a.title||"Appointment",whenISO:when.toISOString(),done:false};
        if(!events.some(e=>e.title===ev.title&&e.whenISO===ev.whenISO)){events.push(ev);saveEvents();renderCalendar();}
        if(bridge&&bridge.insertCalendarDirect&&bridge.insertCalendarDirect(ev.title,when.getTime(),when.getTime()+30*60000,"Added by HashAsis","")){toast("📅 Calendar mein add ho gaya");break;}
        if(bridge&&bridge.addCalendar&&bridge.addCalendar(ev.title,when.getTime(),when.getTime()+30*60000,"Added by HashAsis","")){toast("📅 Calendar app khul gaya");break;}
        openExternal(googleCalLink(ev.title,when,new Date(when.getTime()+30*60000),"Added by HashAsis"));break;}
      case "calendar_list": showView("calendar");renderCalendar();if(bridge&&bridge.listCalendar)refreshDeviceCalendar();break;
      case "note": notes.push({id:Date.now()+"",text:a.text});saveNotes();toast("📝 Note saved");break;
      case "whatsapp": {
        if(a.via==="cloud"||hasWaCloud()){
          let phone=a.phone||"";
          if(!phone&&bridge&&bridge.resolvePhone)phone=bridge.resolvePhone(a.contact_name||"");
          if(phone){
            toast("💬 WhatsApp Cloud se bhej raha hoon…");
            const r=await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(C("wa_cloud","phoneId"))}/messages`,{method:"POST",
              headers:{"Content-Type":"application/json","Authorization":"Bearer "+C("wa_cloud","token")},
              body:JSON.stringify({messaging_product:"WhatsApp",to:String(phone).replace(/[^\d]/g,""),type:"text",text:{body:a.text||""}})});
            const j=await r.json().catch(()=>({}));
            if(r.ok&&j.messages){followUp(`Bhej diya${hon()} ✅ WhatsApp Cloud se message ${a.contact_name||phone} ko chala gaya.`);}
            else followUp(`WhatsApp Cloud error: ${(j.error&&j.error.message)||("HTTP "+r.status)}${hon()}. Connectors mein token/phone-id check karo.`);
            break;
          }
        }
        if(bridge&&bridge.whatsAppAutoSend&&bridge.whatsAppAutoSend(a.contact_name||"",a.phone||"",a.text||"")){
          toast(waAutoHint());break;}
        if(bridge&&bridge.whatsApp&&bridge.whatsApp(a.contact_name||"",a.phone||"",a.text||""))break;
        openExternal(a.url||waLink(a.phone,a.text));break;}
      case "call": {
        const dest=a.phone||a.contact_name||"";
        if(bridge&&bridge.callDirect&&bridge.callDirect(dest)){toast("📞 Calling…");break;}
        if(bridge&&bridge.dial&&bridge.dial(dest))break;
        location.href="tel:"+encodeURIComponent(dest);break;}
      case "sms": {
        const dest=a.phone||a.contact_name||"";
        if(bridge&&bridge.smsDirect&&bridge.smsDirect(dest,a.body||"")){followUp(`SMS bhej diya${hon()} ✅`);break;}
        if(bridge&&bridge.sms&&bridge.sms(dest,a.body||""))break;
        location.href="sms:"+encodeURIComponent(dest)+(a.body?("&body="+encodeURIComponent(a.body)):"");break;}
      case "gmail_compose": {
        if(SERVER_MODE&&connectors.gmail&&(connectors.gmail.email)){
          toast("📧 Email bhej raha hoon…");
          try{
            const r=await fetch("/api/connectors/gmail/send",{method:"POST",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({to:a.to||"",subject:a.subject||"",body:a.body||""})});
            const j=await r.json();
            if(j.ok){if(j.dryrun)followUp(`Email tayaar hai${hon()} — server par Gmail connector abhi configured nahi, is liye bheja nahi. Connectors mein apna Gmail + App Password lagao, phir main asal mein bhejunga.`);
              else followUp(`Email bhej diya${hon()} ✅ ${a.to||""}`);break;}
            followUp(`Email error: ${j.error||"unknown"}${hon()}.`);
          }catch(e){followUp(`Email server se nahi ja saka${hon()}.`);}
          break;
        }
        if(bridge&&bridge.gmail&&bridge.gmail(a.to||"",a.subject||"",a.body||"")){toast("📧 Gmail compose khul gaya — Send dabayein");break;}
        openExternal(a.url||gmailLink(a.to,a.subject,a.body));break;}
      case "gmail_inbox": {
        if(SERVER_MODE&&connectors.gmail&&(connectors.gmail.email)){
          toast("📥 Inbox parh raha hoon…");
          try{
            const r=await fetch("/api/connectors/gmail/inbox?limit=6");const j=await r.json();
            if(j.ok&&j.messages){
              if(!j.messages.length){followUp(`Inbox khaali hai${hon()} — koi nayi email nahi.`);break;}
              followUp(`Tumhare inbox mein ye emails hain${hon()}:\n`+j.messages.map((m,i)=>`${i+1}. ${m.from||""} — ${m.subject||"(no subject)"}`).join("\n"));break;
            }
            followUp(`Inbox error: ${j.error||"unknown"}${hon()}. Gmail connector (App Password) check karo.`);
          }catch(e){followUp(`Inbox server se nahi parh saka${hon()}.`);}
          break;
        }
        if(bridge&&bridge.openUrl&&bridge.openUrl("https://mail.google.com/mail/u/0/#inbox"))break;
        openExternal("https://mail.google.com/mail/u/0/#inbox");break;}
      case "telegram": {
        if(hasTelegram()){
          toast("✈️ Telegram bhej raha hoon…");
          const r=await fetch(`https://api.telegram.org/bot${C("telegram","token")}/sendMessage`,{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({chat_id:C("telegram","chatId"),text:a.text||""})});
          const j=await r.json().catch(()=>({}));
          if(j.ok)followUp(`Telegram bhej diya${hon()} ✅`);
          else followUp(`Telegram error: ${(j.description)||("HTTP "+r.status)}${hon()}.`);
          break;
        }
        if(SERVER_MODE){
          try{const r=await fetch("/api/connectors/telegram/send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:a.text||""})});
            const j=await r.json();if(j.ok){followUp(`Telegram bhej diya${hon()} ✅`);break;}}catch(e){}
        }
        toast("✈️ Pehle Connectors mein Telegram bot lagao");showView("connectors");break;}
      case "youtube_search": {
        const q=a.query||"music";
        if(bridge&&bridge.youtubePlay&&bridge.youtubePlay(q)){toast("▶️ "+q+" — in-app player khul raha hai");break;}
        /* web: in-app embedded player, best effort (YouTube may block some embeds) */
        const card=$("ytCard"),frame=$("ytFrame");
        if(card&&frame){card.classList.remove("hidden");frame.src="https://www.youtube.com/embed?listType=search&list="+encodeURIComponent(q);
          $("ytHint").innerHTML="Playing inside HashAsis: <b></b> · Agar video na chale to <a href='"+ytSearch(q).replace(/'/g,"")+"' target='_blank' rel='noopener'>YouTube par results kholo</a>.";
          $("ytHint").querySelector("b").textContent=q;
          card.scrollIntoView({behavior:"smooth",block:"nearest"});}
        break;}
      case "read_whatsapp": {
        if(bridge&&bridge.getNotifications){
          try{
            const arr=JSON.parse(bridge.getNotifications("com.whatsapp")||"[]");
            if(arr.length){
              const lines=arr.slice(-5).reverse().map(n=>`${n.title||"WhatsApp"}: ${n.text||""}`.trim());
              followUp(`WhatsApp ki haaliya notifications${hon()}:\n`+lines.join("\n"));break;
            }
          }catch(e){}
          if(bridge.notifAccessEnabled&&!bridge.notifAccessEnabled()){
            followUp(`WhatsApp messages parhne ke liye Notification Access ON karna hoga${hon()}. Settings khol raha hoon — HashAsis ko allow kar do. (Sirf aane wale messages ki notification text save hoti hai.)`);
            if(bridge.openNotificationAccess)bridge.openNotificationAccess();
            break;
          }
          followUp(`Abhi save shuda WhatsApp notification nahi${hon()}. Naya message aye ga to yahan parh sakoge. Kis shakhs ka chat parhna hai to bolo: "Ahmed ka chat parho".`);
          break;
        }
        followUp(`WhatsApp reading Android app mein chalti hai${hon()} (notification access).`);
        break; }
      case "wa_read_chat": {
        if(bridge&&bridge.waReadChat){
          bridge.waReadChat(a.contact_name||"",a.phone||"");
          toast("💬 Chat parh raha hoon…");
          const res=await waitForJob(18000);
          if(res.status==="ok"){
            const msgs=String(res.detail||"").split("||").map(x=>x.trim()).filter(Boolean);
            const last=msgs.slice(-10).join(" ");
            followUp(last?`Chat mein ye nazar aya${hon()}: ${last.slice(0,700)}`:`Chat khula hai${hon()}, lekin messages ka text nahi mila.`);
          }else followUp(`Chat nahi parh saka${hon()}: ${res.detail||""} Pehle Accessibility ON karo (Voice tab → Agent Control).`);
          break;
        }
        followUp(`Chat parhna Android app + Accessibility se hota hai${hon()}.`);break; }
      case "screen_read": {
        if(bridge&&bridge.screenRead){
          bridge.screenRead();
          const res=await waitForJob(12000);
          if(res.status==="ok"){
            const items=String(res.detail||"").split("||").map(x=>x.trim()).filter(Boolean).slice(0,12);
            followUp(items.length?`Screen par ye nazar aa raha hai${hon()}:\n${items.join("\n")}`:`Screen parh li${hon()}, lekin text nahi mila.`);
          }else followUp(`Screen nahi parh saka${hon()}: ${res.detail||""} Accessibility ON karo (Voice → Agent Control).`);
          break;
        }
        followUp(`Screen reading Android app mein chalti hai${hon()} — Accessibility ON karke "screen parho" bolo.`);break; }
      case "tap_text": {
        if(bridge&&bridge.tapText&&bridge.tapText(a.text||""))toast("👆 Tap kar raha hoon: "+a.text);
        else followUp(`Tap nahi ho saka${hon()} — Accessibility ON karo (Voice → Agent).`);
        break; }
      case "scroll_action": {
        if(bridge&&bridge.doScroll&&bridge.doScroll())toast("⇅ Scroll kar raha hoon");
        else followUp(`Scroll nahi ho saka${hon()} — Accessibility ON karo (Voice → Agent).`);
        break; }
      case "global_action": {
        if(bridge&&bridge.globalAction){ if(!bridge.globalAction(a.action||"back"))followUp(`Ye action nahi ho saka${hon()} — Accessibility ON karo (Voice → Agent).`); }
        else followUp(`Ye Android app se hota hai${hon()}.`);
        break; }
      case "yt_like": {
        if(bridge&&bridge.ytTask){
          bridge.ytTask("like",a.query||"trending","");
          toast("👍 Like kar raha hoon…");
          const res=await waitForJob(24000);
          followUp(res.status==="ok"?`Like kar diya${hon()} 👍 (YouTube app mein pehli mili hui video par)`:`Like nahi ho saka${hon()}: ${res.detail||""}`);
          break;
        }
        followUp(`YouTube like Android app (agent) se hota hai${hon()}.`);break; }
      case "yt_comments": {
        if(bridge&&bridge.ytTask){
          bridge.ytTask("comments",a.query||"trending","");
          toast("💬 Comments parh raha hoon…");
          const res=await waitForJob(28000);
          if(res.status==="ok"){
            const arr=String(res.detail||"").split("||").map(x=>x.trim()).filter(x=>x.length>3).slice(0,20);
            const posW=["good","great","nice","love","amazing","best","awesome","excellent","pasand","zabardast","behtareen","maza","thank"];
            const negW=["bad","hate","boring","bakwas","ganda","worst","fake","dislike"];
            let pos=0,neg=0;
            arr.forEach(c=>{const lc=c.toLowerCase();if(posW.some(w=>lc.includes(w)))pos++;if(negW.some(w=>lc.includes(w)))neg++;});
            const pct=Math.round(pos/Math.max(1,pos+neg)*100);
            const analysis=`Video analysis${hon()}:\n• ${arr.length} comments screen se mile\n• ${pct}% positive ishara (positive alfaaz gin kar andaza)\nKuch comments:\n`+arr.slice(0,6).map((c,i)=>`${i+1}. ${c.slice(0,140)}`).join("\n");
            addMsg("bot",analysis);
            speak(`Analysis${hon()}: ${arr.length} comments mile, lagbhag ${pct} percent positive. Details screen par likh di hain.`);
          }else followUp(`Comments nahi parh saka${hon()}: ${res.detail||""}`);
          break;
        }
        followUp(`Comments parhna Android app (agent) se hota hai${hon()}.`);break; }
      case "yt_comment": {
        if(bridge&&bridge.ytTask){
          bridge.ytTask("comment",a.query||"trending",a.text||"");
          toast("💬 Comment likh raha hoon…");
          const res=await waitForJob(28000);
          followUp(res.status==="ok"?`Comment post kar diya${hon()} ✅`:`Comment post nahi ho saka${hon()}: ${res.detail||""} YouTube ka design badla ho sakta hai — app khol kar dobara try karo.`);
          break;
        }
        followUp(`Comment post Android app (agent) se hota hai${hon()}.`);break; }
      case "open_named_app": {
        if(bridge&&bridge.openNamedApp){
          const opened=bridge.openNamedApp(a.app||"");
          if(opened)followUp(`Khol diya${hon()}: ${opened} 📱`);
          else followUp(`"${a.app}" nahi mila${hon()}. Connect tab → Connected Apps mein dhoondh kar pehle Connect karo, phir awaz se khulega.`);
          break;
        }
        followUp(`Ye app Android app se khulegi${hon()} — Connect tab mein Connected Apps se connect karo.`);break; }
      case "weather": {
        try{
          const geo=await (await fetch("https://geocoding-api.open-meteo.com/v1/search?name="+encodeURIComponent(a.city||settings.city||"Islamabad")+"&count=1&language=en&format=json")).json();
          const pl=geo.results&&geo.results[0];
          if(!pl)throw new Error("city nahi mili");
          const w=await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pl.latitude}&longitude=${pl.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`)).json();
          const c=w.current||{};
          followUp(`${pl.name} mein abhi ${Math.round(c.temperature_2m)}°C hai${hon()} — ${WEATHER_CODES[c.weather_code]||"saaf"}. Nami ${c.relative_humidity_2m}%, hawa ${Math.round(c.wind_speed_10m)} km/h.`);
        }catch(e){ followUp(`Mausam abhi nahi mil saka${hon()} — internet check karo. (City: ${a.city||settings.city||"Islamabad"} — Settings mein badal sakte ho.)`); }
        break; }
      case "currency": {
        try{
          const r=await (await fetch("https://open.er-api.com/v6/latest/"+encodeURIComponent(a.from))).json();
          const rate=r.rates&&r.rates[a.to];
          if(!rate)throw new Error("rate nahi mili");
          const val=(+a.amount)*rate;
          followUp(`${a.amount} ${a.from} = ${val.toLocaleString(undefined,{maximumFractionDigits:2})} ${a.to}${hon()}. (Live rate)`);
        }catch(e){ followUp(`Currency rate abhi nahi mil saka${hon()} — internet check karo.`); }
        break; }
      case "crypto": {
        try{
          const r=await (await fetch("https://api.coingecko.com/api/v3/simple/price?ids="+encodeURIComponent(a.coinId)+"&vs_currencies=usd,pkr")).json();
          const v=r[a.coinId];
          if(!v)throw new Error("price nahi mili");
          followUp(`${a.coinName} ki price: $${Number(v.usd).toLocaleString(undefined,{maximumFractionDigits:2})} — PKR ${Number(v.pkr).toLocaleString(undefined,{maximumFractionDigits:0})}${hon()}.`);
        }catch(e){ followUp(`${a.coinName} ki price abhi nahi mil saka${hon()} — internet check karo.`); }
        break; }
      case "define": {
        try{
          const r=await (await fetch("https://api.dictionaryapi.dev/api/v2/entries/en/"+encodeURIComponent(a.word))).json();
          const e0=Array.isArray(r)&&r[0];
          const defs=e0&&e0.meanings&&e0.meanings[0]&&e0.meanings[0].definitions&&e0.meanings[0].definitions[0];
          if(defs)followUp(`"${a.word}"${e0.phonetic?(" ("+e0.phonetic+")"):""} — ${defs.definition}${hon()}`);
          else throw new Error("no def");
        }catch(e){ followUp(`"${a.word}" ka matlab dictionary mein nahi mila${hon()}. Internet check karo, ya word thora saaf likho.`); }
        break; }
      case "mathjs": {
        try{
          const txt=await (await fetch("https://api.mathjs.org/v4/?expr="+encodeURIComponent(a.expr))).text();
          const v=parseFloat(txt);
          if(isNaN(v))throw new Error("bad");
          followUp(`Result: ${Math.round(v*1e8)/1e8}${hon()}.`);
        }catch(e){ followUp(`Ye hisab abhi nahi ho saka${hon()}. Thora saaf likh kar dobara bolo.`); }
        break; }
      case "open_app": {
        if(bridge&&bridge.openApp&&bridge.openApp(a.package||"",a.app||""))break;
        const urls={whatsapp:"https://wa.me/",youtube:"https://www.youtube.com",gmail:"https://mail.google.com",
          maps:"https://maps.google.com",calendar:"https://calendar.google.com",spotify:"https://open.spotify.com",telegram:"https://web.telegram.org"};
        if(urls[a.app])openExternal(urls[a.app]);else toast("📱 “"+(a.app||"app")+"” phone par khulega — Android app mein?");
        break;}
      case "open_url": openExternal(a.url);break;
      default: if(a.url)openExternal(a.url);
    }
  }catch(e){console.error(e);toast("⚠️ Kaam adhoora raha — dobara try karo");}
}
function waAutoHint(){return "💬 WhatsApp Auto-Send: message type ho raha hai — Accessibility ON hai to khud Send ho jayega, warna Send dabayein";}
function notify(msg){try{if(Notification&&Notification.permission==="granted")new Notification(msg);}catch(e){}}
function beep(){try{const ctx=new (window.AudioContext||window.webkitAudioContext)();const o=ctx.createOscillator(),g=ctx.createGain();
  o.frequency.value=880;g.gain.value=.15;o.connect(g).connect(ctx.destination);o.start();o.stop(ctx.currentTime+.6);}catch(e){}}
setInterval(()=>{
  const now=new Date();const key=now.toDateString()+" "+now.getHours()+":"+now.getMinutes();
  alarms.forEach(al=>{if(al.hour===now.getHours()&&al.minute===now.getMinutes()&&al.doneFor!==key){
    al.doneFor=key;saveAlarms();beep();notify("⏰ "+(al.label||"Alarm"));
    const txt=`⏰ Alarm${hon()}: ${al.label||"Wake up"}.`;addMsg("bot",txt);speak(txt);}});
},20000);

/* ---------------- conversation flow ---------------- */
async function handleUserText(text){
  const clean=(text||"").trim();if(!clean)return;
  stopSpeaking();
  addMsg("user",clean);
  els.input.value="";setStatus("Thinking…");
  chatHistory.push({role:"user",text:clean});if(chatHistory.length>24)chatHistory=chatHistory.slice(-24);
  let r=null;
  try{r=await think(clean);}catch(e){r=thinkLocal(clean)||friendlyFallback(clean);}
  if(!r)r=friendlyFallback(clean);
  if(!r.text)r=friendlyFallback(clean).text;
  chatHistory.push({role:"assistant",text:r.text});
  addMsg("bot",r.text,r.action);
  if(r.action&&r.action.sensitive&&!r.action.confirmed){
    pendingAction=r.action;
    setStatus("Confirmation chahiye — Confirm dabao ya “haan kar do” bolo");
  }else{
    executeAction(r.action);
    setStatus(speaking?"Speaking…":"Ready");
  }
  speak(r.text);
}

/* ---------------- listening ---------------- */
let recog=null,wakeMode=!!settings.wake,wakeRecog=null,currentlyListening=false;
function setListening(on){
  currentlyListening=on;
  if(els.orb)els.orb.classList.toggle("is-listening",on);
  if(els.mic)els.mic.classList.toggle("listening",on);
  if(els.eq)els.eq.classList.toggle("on",on&&!speaking);
}
window.__hashasisSetListening=on=>{setListening(!!on);if(on)setStatus("Listening… bolo");};
const WAKE_RE=/(hey|ok|okay|hello)?\s*(hashasis|hash\s*assistant|jarvis)\b[, ]*/i;
window.__hashasisVoiceResult=text=>{
  setListening(false);
  const clean=(text||"").trim();if(!clean){if(voiceChatActive)setTimeout(()=>voiceChatActive&&startListening(),500);return;}
  if(els.hohet)els.hohet.textContent="Suna: “"+clean+"”";
  if(wakeMode&&bridge){
    const m=clean.match(WAKE_RE);
    if(m){const rest=clean.slice(m.index+m[0].length).trim();
      if(rest)handleUserText(rest);else{const t=`Yes${hon()}? Sun raha hoon.`;addMsg("bot",t);speak(t);}}
    return; /* wake loop continues in Kotlin */
  }
  handleUserText(clean);
};
function startBrowserListening(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){toast("🎤 Voice ke liye Chrome/Edge ya HashAsis Android app use karo");els.input&&(els.input.focus());return;}
  if(recog){try{recog.stop();}catch(e){}recog=null;}
  recog=new SR();recog.lang=settings.lang;recog.interimResults=true;recog.maxAlternatives=1;
  let finalText="";
  recog.onresult=e=>{
    let interim="";
    for(let i=e.resultIndex;i<e.results.length;i++){const rs=e.results[i];if(rs.isFinal)finalText+=rs[0].transcript;else interim+=rs[0].transcript;}
    if(interim){els.input.value=interim;setStatus("Listening… “"+interim+"”");if(els.hohet)els.hohet.textContent="Suna: “"+interim+"”";}
    if(finalText)els.input.value=finalText;
  };
  recog.onerror=e=>{
    setListening(false);
    if(e.error==="not-allowed"||e.error==="service-not-allowed")toast("🎤 Mic permission chahiye — browser mein mic allow karo");
    else if(e.error==="no-speech")setStatus("Samajh nahi aya — orb dabao aur dobara bolo");
    else if(e.error!=="aborted")setStatus("Ready");
  };
  recog.onend=()=>{
    setListening(false);
    if(finalText.trim()){const t2=finalText;finalText="";handleUserText(t2);}
    else if(voiceChatActive)setTimeout(()=>voiceChatActive&&startListening(),500);
    else setStatus("Ready");
  };
  try{recog.start();setListening(true);setStatus("Listening… bolo");}catch(e){}
}
function stopListening(){
  if(recog){try{recog.stop();}catch(e){}}
  if(bridge&&bridge.stopListening)try{bridge.stopListening();}catch(e){}
  setListening(false);
}
function startListening(){
  if(speaking)stopSpeaking();
  if(bridge&&bridge.startListening){setListening(true);setStatus("Listening… bolo");try{bridge.startListening();}catch(e){startBrowserListening();}return;}
  startBrowserListening();
}
function startWakeLoopBrowser(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR)return;
  if(wakeRecog){try{wakeRecog.stop();}catch(e){}wakeRecog=null;}
  wakeRecog=new SR();wakeRecog.lang=settings.lang;wakeRecog.continuous=true;wakeRecog.interimResults=true;
  wakeRecog.onresult=e=>{
    let txt="";
    for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)txt+=e.results[i][0].transcript;
    if(txt.trim()){
      const m=txt.match(WAKE_RE);
      if(m){const rest=txt.slice(m.index+m[0].length).trim();
        if(rest)handleUserText(rest);
        else{const t=`Yes${hon()}? Sun raha hoon.`;addMsg("bot",t);speak(t);}}
    }
  };
  wakeRecog.onend=()=>{if(wakeMode)setTimeout(()=>{if(wakeMode)try{wakeRecog.start();}catch(e){}},600);};
  wakeRecog.onerror=()=>{};
  try{wakeRecog.start();}catch(e){}
}
function setWakeMode(on,silent){
  wakeMode=on;settings.wake=on;saveSettings();
  ["wakeBtn","wakeBtn2"].forEach(id=>{const b=$(id);if(b){b.setAttribute("aria-pressed",on?"true":"false");if(id==="wakeBtn2")b.textContent=on?"On":"Off",b.classList.toggle("on",on);}});
  if($("setWake"))$("setWake").checked=on;
  if(on){
    if(Notification&&Notification.permission==="default")Notification.requestPermission().catch(()=>{});
    if(bridge&&bridge.setWakeLoop)try{bridge.setWakeLoop(true);}catch(e){}
    else startWakeLoopBrowser();
    if(!silent){toast("🎙 Wake word ON — bolo “Hey HashAsis”");setStatus("Wake word ON — “Hey HashAsis” bolo");}
  }else{
    if(bridge&&bridge.setWakeLoop)try{bridge.setWakeLoop(false);}catch(e){}
    if(wakeRecog){try{wakeRecog.stop();}catch(e){}wakeRecog=null;}
    setListening(false);setStatus("Ready");
    if(!silent)toast("Wake word off");
  }
}
function setVoiceChat(on){
  voiceChatActive=on;
  const b=$("voiceChatBtn");if(b)b.textContent=on?"Stop":"Start";
  if(on){
    toast("💬 Voice chat ON — bolo, main jawab dunga, phir sununga. Stop karne ke liye Stop dabao.");
    setStatus("Voice chat ON — bolo");
    startListening();
  }else{
    stopListening();stopSpeaking();setStatus("Voice chat band");
    toast("Voice chat band");
  }
}

/* ---------------- views / nav ---------------- */
function showView(name){
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("hidden",v.id!=="view-"+name));
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
  window.scrollTo({top:0,behavior:"smooth"});
  if(name==="calendar")renderCalendar();
}
document.querySelectorAll(".nav-btn").forEach(b=>b.onclick=()=>showView(b.dataset.view));
$("quickSettingsBtn").onclick=()=>showView("settings");
const fc=$("footConnectors");if(fc)fc.onclick=e=>{e.preventDefault();showView("connectors");};
function showPanel(id){const p=$(id);if(p){p.classList.remove("hidden");p.scrollIntoView({behavior:"smooth",block:"nearest"});}}
function togglePanel(id){const p=$(id);if(p)p.classList.toggle("hidden");}
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close)&&$(b.dataset.close).classList.add("hidden"));

/* greeting + suggestion chips */
function renderGreeting(){
  const n=new Date();const h=n.getHours();
  const g=h<12?"Assalamu alaikum · Subah bakhair":(h<17?"Assalamu alaikum · Dopahar bakhair":"Assalamu alaikum · Shaam bakhair");
  $("greetTime").textContent=g;
  $("greetName").textContent=`At your service${hon()}${myName()}.`;
  $("greetDate").textContent=n.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})+" · "+spokenTime(n);
  $("briefBtn").onclick=()=>handleUserText("briefing");
  const chips=[["🧮","Calculate 45 times 12"],["💬","WhatsApp Ahmed saying I am on my way"],["▶️","Play lo-fi music"],
    ["📞","Call mother"],["🌤️","Weather in Islamabad"],["📱","Screen parho"],["💬","Mere WhatsApp messages parho"],["🔦","Turn on the torch"],["📅","Add meeting tomorrow at 3 PM"],["📧","Check my inbox"],
    ["✈️","Telegram message: Salam dost"],["🎙","Voice chat"],["❓","What can you do?"]];
  const wrap=$("chips");wrap.innerHTML="";
  chips.forEach(([ic,label])=>{
    const b=document.createElement("button");b.type="button";b.className="chip";b.textContent=ic+" "+label;
    b.onclick=()=>label.startsWith("Voice chat")?(showView("voice"),setVoiceChat(true)):handleUserText(label.replace(/^[^\w]+/,""));
    wrap.appendChild(b);
  });
}

/* ---------------- calculator keypad ---------------- */
let calcExpr="";
function calcRender(){const d=$("calcDisplay");if(d)d.textContent=calcExpr||"0";}
document.querySelectorAll(".pad button").forEach(b=>b.onclick=()=>{
  const k=b.dataset.k;
  if(k==="C"){calcExpr="";$("calcResult").textContent="";}
  else if(k==="⌫"){calcExpr=calcExpr.slice(0,-1);}
  else if(k==="±"){calcExpr=calcExpr.startsWith("-")?calcExpr.slice(1):"-"+calcExpr;}
  else if(k==="="){const c=calculate(calcExpr.replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-"));
    if(c){$("calcResult").textContent="= "+c.shown;calcExpr=c.shown;speak("The answer is "+c.shown+".");}else $("calcResult").textContent="Invalid";}
  else calcExpr+=k;
  calcRender();
});
calcRender();

/* ---------------- calendar UI ---------------- */
let deviceEvents=[];
function renderCalendar(){
  const list=$("calList");if(!list)return;list.innerHTML="";
  const local=events.map(e=>({title:e.title,whenISO:e.whenISO,loc:"",src:"local"}));
  const dev=deviceEvents.map(e=>({title:e.title,whenISO:new Date(e.begin||e.whenISO).toISOString(),loc:e.location||"",src:"device"}));
  const all=[...dev,...local].sort((a,b)=>new Date(a.whenISO)-new Date(b.whenISO));
  if(!all.length){list.innerHTML="<li><span>Abhi koi event nahi. Bolo: “Add meeting tomorrow at 3 PM” ya upar form bharo.</span></li>";return;}
  all.slice(0,25).forEach(ev=>{
    const li=document.createElement("li");
    const d=new Date(ev.whenISO);
    const main=document.createElement("span");
    main.textContent=(ev.src==="device"?"📱 ":"")+ev.title;
    if(ev.loc){const s=document.createElement("span");s.className="loc";s.textContent="📍 "+ev.loc;main.appendChild(s);}
    const when=document.createElement("span");when.className="when";
    when.textContent=d.toLocaleString(undefined,{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
    li.appendChild(main);li.appendChild(when);list.appendChild(li);
  });
}
function refreshDeviceCalendar(){
  if(!(bridge&&bridge.listCalendar))return;
  try{
    const raw=bridge.listCalendar();const arr=JSON.parse(raw||"[]");
    deviceEvents=Array.isArray(arr)?arr:[];renderCalendar();
  }catch(e){console.warn(e);}
}
if($("refreshCal"))$("refreshCal").onclick=()=>{refreshDeviceCalendar();toast(deviceEvents.length?`📅 Device calendar: ${deviceEvents.length} events`:"📅 Device calendar refresh ho gaya (Android app + permission chahiye)");};
if($("calForm"))$("calForm").addEventListener("submit",e=>{
  e.preventDefault();
  const title=$("calTitle").value.trim(),whenStr=$("calWhen").value;
  if(!title||!whenStr)return;
  const when=new Date(whenStr);
  const ev={id:Date.now()+"",title,whenISO:when.toISOString(),done:false};
  events.push(ev);saveEvents();renderCalendar();
  $("calTitle").value="";$("calWhen").value="";
  addMsg("bot",`Done${hon()}. ${title} added for ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)}.`,{type:"calendar_add",title,whenISO:ev.whenISO});
  executeAction({type:"calendar_add",title,whenISO:ev.whenISO});
  speak(`Done${hon()}. ${title} added.`);
});

/* ---------------- connectors UI ---------------- */
const CONNECTOR_DEFS=[
 {id:"ai",icon:"🧠",name:"Built-in AI — App ke andar hi (No API)",badge:"Offline · No key",
  desc:"HashAsis mein chhota AI model app ke andar bunda hai — internet aur API key ke baghair aam sawalon ke jawab aur guftagu. Neeche keys sirf optional hain (zyada behtar jawab ke liye); na lagao to bhi built-in AI + live maloomat chalegi.",
  fields:[{k:"groq",label:"Groq API key (free, sab se tez)",ph:"gsk_…",help:"console.groq.com → API Keys"},
          {k:"gemini",label:"Gemini API key (alternative)",ph:"AIza…",help:"aistudio.google.com → Get API key"},
          {k:"openai",label:"OpenAI key (optional)",ph:"sk-…",help:"platform.openai.com"}],
  configured:c=>!!(c.groq||c.gemini||c.openai),
  test:async c=>{
    if(llmAvailable()){ const ans=await llmChat("Say OK only."); return ans&&ans.trim()?("Built-in AI chal raha hai ✅ Us ne kaha: "+ans.trim().slice(0,60)):"Built-in AI load hai, lekin jawab slow/empty aya — dobara test karo."; }
    if(c.groq){const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+c.groq},body:JSON.stringify({model:"llama-3.3-70b-versatile",messages:[{role:"user",content:"Say OK"}],max_tokens:5})});const j=await r.json();if(j.choices)return"Groq key chal rahi hai ✅ Ab mujhse kuch bhi poochho.";throw new Error((j.error&&j.error.message)||"Groq key reject"); }
    if(c.gemini){const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key="+encodeURIComponent(c.gemini),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:"Say OK"}]}]})});const j=await r.json();if(j.candidates)return"Gemini key chal rahi hai ✅";throw new Error("Gemini key reject"); }
    if(c.openai){const r=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+c.openai},body:JSON.stringify({model:"gpt-4o-mini",messages:[{role:"user",content:"Say OK"}],max_tokens:5})});const j=await r.json();if(j.choices)return"OpenAI key chal rahi hai ✅";throw new Error((j.error&&j.error.message)||"OpenAI key reject"); }
    throw new Error("Pehle key save karo");}},
 {id:"wa_auto",icon:"💬",name:"WhatsApp Auto-Send (bina Send dabaye)",badge:"Android app",
  desc:"Accessibility on karo to HashAsis WhatsApp chat mein message likh kar khud Send button daba dega. Bina iske message type hoga, Send aap dabao ge (Android ki security rokni hai).",
  fields:[],configured:()=>{try{return !!(bridge&&bridge.accessibilityEnabled&&bridge.accessibilityEnabled());}catch(e){return false;}},
  action:{label:"♿ Accessibility ON karo",fn:()=>{if(bridge&&bridge.openAccessibility)bridge.openAccessibility();else toast("Android app mein Settings → Accessibility → HashAsis ON karo");}},
  test:async()=>{if(bridge&&bridge.accessibilityEnabled)return bridge.accessibilityEnabled()?"Accessibility ON hai ✅ Auto-send ready.":"Accessibility OFF hai — button se ON karo.";return"Ye connector Android APK mein chalta hai.";}},
 {id:"wa_cloud",icon:"☁️",name:"WhatsApp Cloud API (server se asal send)",badge:"Meta free tier",
  desc:"Meta developer token + Phone Number ID lagao to HashAsis bina phone khole server se asal WhatsApp message bhejega — business number se.",
  fields:[{k:"token",label:"Access token (EAA…)",ph:"EAA…",type:"password"},{k:"phoneId",label:"Phone Number ID",ph:"1234567890",type:"text"}],
  configured:c=>!!(c.token&&c.phoneId),
  test:async c=>{
    const r=await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(c.phoneId)}?fields=display_phone_number,verified_name`,{headers:{"Authorization":"Bearer "+c.token}});
    const j=await r.json();if(j.display_phone_number)return`Connected ✅ Number: ${j.display_phone_number}`;
    throw new Error((j.error&&j.error.message)||"Token/Phone ID check karo");}},
 {id:"gmail",icon:"📧",name:"Gmail — Asal Email Bhejo & Inbox Parho",badge:"App Password",
  desc:"Apna Gmail + Google App Password lagao (server mode mein). Double-check: myaccount.google.com → Security → App passwords (2-step ON ho). Phir HashAsis khud bhejega aur inbox bhi parhega. APK mein compose Gmail app se hota hai.",
  fields:[{k:"email",label:"Gmail address",ph:"you@gmail.com",type:"email"},{k:"apppw",label:"App Password (16 harf, spaces khatein)",ph:"xxxx xxxx xxxx xxxx",type:"password"}],
  configured:c=>!!(c.email&&c.apppw),
  test:async c=>{
    if(!SERVER_MODE)return "Save ho gaya ✅ (APK mode: bhejange ke liye server chahiye — python -m hashasis.server chalao, ya Gmail app compose use hoga).";
    const r=await fetch("/api/connectors/gmail/inbox?limit=1");const j=await r.json();
    if(j.ok)return`Gmail connector chal raha hai ✅ (${j.messages.length} emails mili test par)`;
    throw new Error(j.error||"Gmail login fail — App Password check karo");}},
 {id:"telegram",icon:"✈️",name:"Telegram Bot — Asal Messages Bhejo",badge:"Free · 1 min",
  desc:"Telegram par @BotFather se bot banao, token + apni chat_id lagao. Phir bolo “Telegram par ye bhejo…” — HashAsis asal mein bhej dega, kahin se bhi notification jayegi.",
  fields:[{k:"token",label:"Bot token",ph:"123456:ABC-DEF…",type:"password"},{k:"chatId",label:"Chat ID (apni)",ph:"987654321",type:"text",help:"Bot ko pehle ek message bhejo, phir api.telegram.org/bot<token>/getUpdates mein chat_id milega"}],
  configured:c=>!!(c.token&&c.chatId),
  test:async c=>{
    const r=await fetch(`https://api.telegram.org/bot${c.token}/sendMessage`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:c.chatId,text:"HashAsis connector test ✅"})});
    const j=await r.json();if(j.ok)return"Telegram test message bhej diya ✅";throw new Error(j.description||"Token/Chat ID check karo");}},
 {id:"youtube",icon:"▶️",name:"YouTube In-App Player",badge:"No key needed",
  desc:"“Play …” bolo to video HashAsis ke andar built-in player mein chalega (APK full-screen player). Koi setup nahi chahiye.",
  fields:[{k:"inapp",label:"In-app player (hamesha ON)",ph:"on",type:"text"}],
  configured:c=>true,
  test:async()=>{if(bridge&&bridge.youtubePlay)return"APK player ready ✅ Bolo: Play lo-fi music";return"Web player ready ✅ (APK mein full-screen player milega)";}}
];
function renderConnectors(){
  const wrap=$("connectorList");if(!wrap)return;wrap.innerHTML="";
  CONNECTOR_DEFS.forEach(def=>{
    const cur=connectors[def.id]||{};
    const on=def.configured(cur);
    const card=document.createElement("div");card.className="connector-card";
    const head=document.createElement("div");head.className="connector-head";
    const left=document.createElement("div");
    left.innerHTML=`<h3></h3><p></p>`;
    left.querySelector("h3").textContent=def.icon+" "+def.name;
    left.querySelector("p").textContent=def.desc;
    const badge=document.createElement("span");badge.className="badge"+(on?" on":"");
    badge.textContent=on?"● Connected":def.badge;
    head.appendChild(left);head.appendChild(badge);card.appendChild(head);
    if(def.fields.length){
      const fields=document.createElement("div");fields.className="connector-fields";
      def.fields.forEach(f=>{
        const lab=document.createElement("label");lab.textContent=f.label;
        const inp=document.createElement("input");inp.type=f.type||"password";inp.placeholder=f.placeholder||"";
        inp.value=cur[f.k]||"";inp.dataset.conn=def.id;inp.dataset.field=f.k;inp.autocomplete="off";
        lab.appendChild(inp);
        if(f.help){const h=document.createElement("span");h.className="help-link";h.textContent="↳ "+f.help;lab.appendChild(h);}
        fields.appendChild(lab);
      });
      card.appendChild(fields);
    }
    const actions=document.createElement("div");actions.className="connector-actions";
    if(def.fields.length){
      const save=document.createElement("button");save.type="button";save.className="primary-btn";save.textContent="Save";
      save.onclick=()=>{
        const obj={};
        card.querySelectorAll("input[data-conn]").forEach(i=>obj[i.dataset.field]=i.value.trim());
        connectors[def.id]=obj;saveConnectors();renderConnectors();
        toast("✅ "+def.name.split("—")[0]+"save ho gaya");
        if(def.id==="ai"&&hasAI())setStatus("Online · AI Brain connected");
      };
      const test=document.createElement("button");test.type="button";test.className="ghost-btn";test.textContent="Test";
      const result=document.createElement("div");result.className="test-result";
      test.onclick=async()=>{
        test.disabled=true;result.className="test-result";result.textContent="Test ho raha hai…";
        try{
          const obj={};card.querySelectorAll("input[data-conn]").forEach(i=>obj[i.dataset.field]=i.value.trim());
          connectors[def.id]=obj;saveConnectors();
          const msg=await def.test(obj);
          result.className="test-result ok";result.textContent=msg;renderConnectors();
        }catch(e){result.className="test-result err";result.textContent="⚠️ "+(e.message||e);}
        test.disabled=false;
      };
      const del=document.createElement("button");del.type="button";del.className="ghost-btn";del.textContent="Remove";
      del.onclick=()=>{delete connectors[def.id];saveConnectors();renderConnectors();toast("Connector hata diya");};
      actions.append(save,test,del);card.appendChild(actions);card.appendChild(result);
    }else if(def.action){
      const btn=document.createElement("button");btn.type="button";btn.className="primary-btn";btn.textContent=def.action.label;
      btn.onclick=()=>def.action.fn();
      const test=document.createElement("button");test.type="button";test.className="ghost-btn";test.textContent="Status check";
      const result=document.createElement("div");result.className="test-result";
      test.onclick=async()=>{result.textContent=await def.test({});result.className="test-result"+(/ON/.test(result.textContent)?" ok":" err");renderConnectors();};
      actions.append(btn,test);card.appendChild(actions);card.appendChild(result);
    }else{
      const test=document.createElement("button");test.type="button";test.className="ghost-btn";test.textContent="Test";
      const result=document.createElement("div");result.className="test-result";
      test.onclick=async()=>{result.className="test-result ok";result.textContent=await def.test({});};
      actions.append(test);card.appendChild(actions);card.appendChild(result);
    }
    wrap.appendChild(card);
  });
}


/* ---------------- connected apps (1.2.0) ---------------- */
const LS_CONNAPPS="hashasis_connected_apps_v1";
let connectedApps=new Set(JSON.parse(localStorage.getItem(LS_CONNAPPS)||'["com.whatsapp","com.google.android.youtube","com.google.android.gm","com.android.chrome","com.spotify.music","org.telegram.messenger","com.instagram.android"]'));
const saveConnectedApps=()=>localStorage.setItem(LS_CONNAPPS,JSON.stringify([...connectedApps]));
let knownApps=[], appsQuery="";
function renderConnectedApps(){
  const list=$("appsList"),badge=$("appsBadge");
  if(!list)return;
  if(badge)badge.textContent=`${connectedApps.size} connected`;
  if(!(bridge&&bridge.getInstalledApps)){
    list.innerHTML="<p class='hint'>Connected Apps Android app mein chalta hai — wahan phone ki saari installed apps ayengi, connect karo, phir awaz se kholo.</p>";
    return;
  }
  if(!knownApps.length){list.innerHTML="<p class='hint'>Upar wala button dabao — phone ki installed apps load hongi.</p>";return;}
  const q=appsQuery.toLowerCase();
  const rows=knownApps.filter(a=>!q||a.name.toLowerCase().includes(q)||a.pkg.toLowerCase().includes(q));
  list.innerHTML="";
  if(!rows.length){list.innerHTML="<p class='hint'>Koi app match nahi hui.</p>";return;}
  rows.slice(0,150).forEach(app=>{
    const row=document.createElement("div");row.className="app-row";
    const cs=(app.name.charCodeAt(0)||63);
    const tile=document.createElement("div");tile.className="app-tile";
    tile.style.background=`linear-gradient(135deg, hsl(${cs*47%360},75%,72%), hsl(${(cs*47+60)%360},75%,55%))`;
    tile.textContent=(app.name[0]||"?").toUpperCase();
    const meta=document.createElement("div");meta.className="app-meta";
    meta.innerHTML="<b></b><span></span>";
    meta.querySelector("b").textContent=app.name;
    meta.querySelector("span").textContent=app.pkg;
    const on=connectedApps.has(app.pkg);
    const btn=document.createElement("button");btn.type="button";btn.className="app-toggle"+(on?" on":"");
    btn.textContent=on?"● Connected":"+ Connect";
    btn.onclick=()=>{ if(connectedApps.has(app.pkg))connectedApps.delete(app.pkg);
      else{connectedApps.add(app.pkg);toast("✅ "+app.name+" connect — ab bolo: Open "+app.name);} 
      saveConnectedApps();renderConnectedApps(); };
    row.append(tile,meta,btn);list.appendChild(row);
  });
}
function refreshInstalledApps(){
  if(!(bridge&&bridge.getInstalledApps)){toast("📱 Connected Apps APK mein milta hai");return;}
  try{knownApps=JSON.parse(bridge.getInstalledApps()||"[]");}catch(e){knownApps=[];}
  renderConnectedApps();
  toast(`📱 ${knownApps.length} apps mili — jinhe awaz se kholna hai unhein Connect karo`);
}
if($("refreshAppsBtn"))$("refreshAppsBtn").onclick=refreshInstalledApps;
if($("appsSearch"))$("appsSearch").oninput=e=>{appsQuery=e.target.value;renderConnectedApps();};
if($("agentEnableBtn"))$("agentEnableBtn").onclick=()=>{ if(bridge&&bridge.openAccessibility)bridge.openAccessibility(); else toast("APK mein Settings → Accessibility → HashAsis Agent ON karo"); };
document.querySelectorAll("[data-agent]").forEach(b=>b.onclick=()=>handleUserText(b.dataset.agent));

/* ---------------- settings UI ---------------- */
function bindSettings(){
  if($("setName"))$("setName").value=settings.name;
  if($("setCity"))$("setCity").value=settings.city||"Islamabad";
  if($("setHonor"))$("setHonor").value=settings.honor||"";
  if($("setVoice"))$("setVoice").checked=settings.voice;
  if($("setWake"))$("setWake").checked=settings.wake;
  if($("voiceLang"))$("voiceLang").value=settings.lang;
  const vt=$("voiceToggle");if(vt){vt.textContent=settings.voice?"On":"Off";vt.classList.toggle("on",settings.voice);vt.setAttribute("aria-pressed",settings.voice?"true":"false");}
  $("saveSettings").onclick=()=>{
    settings.name=$("setName").value.trim();settings.honor=$("setHonor").value;
    if($("setCity"))settings.city=$("setCity").value.trim()||settings.city||"Islamabad";
    settings.voice=$("setVoice").checked;saveSettings();
    setWakeMode($("setWake").checked,true);
    toast("✅ Settings save");speak(`Settings save ho gaye${hon()}.`);
    renderGreeting();
  };
  if(vt)vt.onclick=()=>{
    settings.voice=!settings.voice;saveSettings();
    vt.textContent=settings.voice?"On":"Off";vt.classList.toggle("on",settings.voice);
    if($("setVoice"))$("setVoice").checked=settings.voice;
    if(!settings.voice)stopSpeaking();else speak(`Voice on${hon()}.`);
  };
  if($("voiceLang"))$("voiceLang").onchange=e=>{settings.lang=e.target.value;saveSettings();toast("🗣 Voice language: "+settings.lang);if(settings.voice)speak("Testing my voice.");};
  $("bridgeInfo").textContent=bridge
    ?("Android app mode ✅ Native voice, in-app YouTube player, asal call/SMS (permissions se), torch, device calendar aur WhatsApp auto-send available. Built-in AI: "+(llmAvailable()?"ready hai ✅ (offline model app ke andar)":"lite mode (model nahi mila — offline brain chal raha hai)"))
    :(SERVER_MODE?"Web + server mode: Gmail/Telegram connectors server se asal kaam karenge. APK install karo to device wale tasks bhi milenge."
                 :"Web mode: chat + voice (Chrome) + AI/Gmail/Telegram connectors. APK se device tasks.");
  $("modeLine").textContent=bridge?"Android app (native)":(SERVER_MODE?"Web + Python server":"Web (offline brain)");
  const wire=(id,perm)=>{const b=$(id);if(b)b.onclick=()=>{if(bridge&&bridge.requestPerm){const ok=bridge.requestPerm(perm);toast(ok?"✅ Permission pehle se hai":"Permission maang li — allow karo");}else toast("Ye permission Android app mein milti hai");};};
  wire("permCall","CALL_PHONE");wire("permSms","SEND_SMS");wire("permCal","WRITE_CALENDAR");
  const pa=$("permAcc");if(pa)pa.onclick=()=>{if(bridge&&bridge.openAccessibility)bridge.openAccessibility();else toast("APK mein Settings → Accessibility → HashAsis ON karo");};
}

/* ---------------- main controls ---------------- */
if(els.orb){els.orb.addEventListener("click",()=>{if(speaking||voiceChatActive){if(speaking){stopSpeaking();return;}}startListening();});
  els.orb.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();startListening();}});}
if(els.mic)els.mic.onclick=()=>{if(speaking){stopSpeaking();return;}startListening();showView("chat");};
if($("wakeBtn"))$("wakeBtn").onclick=()=>setWakeMode(!wakeMode);
if($("wakeBtn2"))$("wakeBtn2").onclick=()=>setWakeMode(!wakeMode);
if($("voiceChatBtn"))$("voiceChatBtn").onclick=()=>setVoiceChat(!voiceChatActive);
if($("composer"))$("composer").addEventListener("submit",e=>{e.preventDefault();handleUserText(els.input.value);});
if($("ytClose"))$("ytClose").onclick=()=>{const f=$("ytFrame");if(f)f.src="";$("ytCard").classList.add("hidden");};

/* ---------------- init ---------------- */
renderGreeting();renderCalendar();renderConnectors();bindSettings();renderConnectedApps();
if(bridge&&bridge.getInstalledApps)refreshInstalledApps();
if(bridge&&bridge.listCalendar)refreshDeviceCalendar();
const welcome=`Assalamu alaikum${hon()}${myName()} — HashAsis 1.2.0 Agent hazir hai. Bina kisi API ke main khud kaam karta hoon: hisab, mausam, currency, calendar, calls, YouTube, WhatsApp. 🎤 dabao aur bolo — jaise "Mausam kaisa hai", "Screen parho", "Mere WhatsApp messages parho".`;
addMsg("bot",welcome);
if(SERVER_MODE&&"serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
if(settings.wake)setWakeMode(true,true);
if(hasAI())setStatus("Online · AI Brain connected");
})();
