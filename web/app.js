/* HashAsis — Hash Assistant. Jarvis-style voice brain for web + Android APK (native bridge). */
(() => {
"use strict";
const $ = id => document.getElementById(id);
const bridge = window.AndroidBridge || null;
const LS_SETTINGS = "hashasis_settings_v1", LS_EVENTS = "hashasis_events_v1",
      LS_NOTES = "hashasis_notes_v1", LS_ALARMS = "hashasis_alarms_v1";

/* ---------------- settings & state ---------------- */
const settings = Object.assign({name:"", honor:"sir", lang:"en-GB", voice:true, wake:false},
  JSON.parse(localStorage.getItem(LS_SETTINGS) || "{}"));
const saveSettings = () => localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
const events = JSON.parse(localStorage.getItem(LS_EVENTS) || "[]");
const notes  = JSON.parse(localStorage.getItem(LS_NOTES) || "[]");
let alarms   = JSON.parse(localStorage.getItem(LS_ALARMS) || "[]");
const saveEvents = () => localStorage.setItem(LS_EVENTS, JSON.stringify(events));
const saveNotes  = () => localStorage.setItem(LS_NOTES, JSON.stringify(notes));
const saveAlarms = () => localStorage.setItem(LS_ALARMS, JSON.stringify(alarms));
const hon = () => settings.honor ? `, ${settings.honor}` : "";
const myName = () => settings.name ? `, ${settings.name}` : "";

const els = { orb:$("orb"), status:$("statusText"), eq:$("eq"), transcript:$("transcript"),
  input:$("textInput"), mic:$("micBtn"), wakeBtn:$("wakeBtn") };

function toast(msg, ms=3200){
  document.querySelectorAll(".toast").forEach(t=>t.remove());
  const d=document.createElement("div"); d.className="toast"; d.textContent=msg;
  document.body.appendChild(d); setTimeout(()=>d.remove(), ms);
}
function setStatus(t){ els.status.textContent = t; }
function addMsg(role, text, action){
  const wrap=document.createElement("div"); wrap.className="msg "+role;
  const who=document.createElement("span"); who.className="who";
  who.textContent = role==="user" ? "YOU" : "HASHASIS";
  wrap.appendChild(who); wrap.appendChild(document.createTextNode(text));
  if(action && action.type && action.type!=="none"){
    const card=document.createElement("span"); card.className="action-card";
    card.innerHTML = "⚡ <b>"+actionLabel(action)+"</b>";
    const btn=document.createElement("button"); btn.type="button"; btn.textContent="Launch again";
    btn.onclick=()=>executeAction(action);
    card.appendChild(document.createElement("br")); card.appendChild(btn);
    wrap.appendChild(card);
  }
  els.transcript.appendChild(wrap);
  wrap.scrollIntoView({behavior:"smooth", block:"nearest"});
  return wrap;
}
function actionLabel(a){
  switch(a.type){
    case "whatsapp": return "WhatsApp → "+(a.contact_name||a.phone||"contact");
    case "call": return "Call "+(a.contact_name||a.phone||"");
    case "sms": return "SMS → "+(a.contact_name||a.phone||"");
    case "gmail_compose": return "Gmail compose"+(a.to?(" → "+a.to):"");
    case "youtube_search": return "YouTube: "+(a.query||"");
    case "open_app": return "Open "+(a.app||"app");
    case "timer": return "Timer "+Math.round((a.seconds||0)/60)+" min";
    case "alarm": return "Alarm "+a.hour+":"+(a.minute||0);
    case "calendar_add": return "Calendar: "+(a.title||"event");
    case "calculator": return "Calculator = "+a.result;
    case "open_url": return "Opening web page";
    default: return a.type;
  }
}

/* ---------------- speech output ---------------- */
let speaking=false;
function speak(text){
  if(!settings.voice || !text) return;
  els.orb.classList.add("is-speaking"); els.eq.classList.add("on"); speaking=true;
  const done=()=>{ speaking=false; els.orb.classList.remove("is-speaking"); els.eq.classList.remove("on"); };
  if(bridge && bridge.speak){ try{ bridge.speak(text); setTimeout(done, Math.min(12000, 900+text.length*65)); return; }catch(e){} }
  try{
    const u=new SpeechSynthesisUtterance(text); u.lang=settings.lang; u.rate=1.02; u.pitch=.92;
    const voices=speechSynthesis.getVoices();
    const v=voices.find(v=>v.lang===settings.lang) || voices.find(v=>v.lang && v.lang.startsWith(settings.lang.split("-")[0]));
    if(v) u.voice=v;
    u.onend=done; u.onerror=done;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }catch(e){ done(); }
}
function stopSpeaking(){ try{ speechSynthesis.cancel(); }catch(e){} if(bridge&&bridge.stopSpeaking) try{bridge.stopSpeaking();}catch(e){} els.orb.classList.remove("is-speaking"); els.eq.classList.remove("on"); speaking=false; }
if(window.speechSynthesis) speechSynthesis.getVoices();

/* ---------------- calculator ---------------- */
const NUMWORDS={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,
 thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,
 fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100,thousand:1000};
function wordsToNumbers(text){
  const toks=text.split(/\s+/); const out=[]; let used=false;
  for(let i=0;i<toks.length;){
    if(toks[i] in NUMWORDS){ let v=NUMWORDS[toks[i]]; let j=i+1;
      while(j<toks.length && (toks[j] in NUMWORDS)){ v = NUMWORDS[toks[j]]>=100 ? (v||1)*NUMWORDS[toks[j]] : v+NUMWORDS[toks[j]]; j++; }
      out.push(String(v)); used=true; i=j;
    } else { out.push(toks[i]); i++; }
  }
  return used? out.join(" ") : text;
}
function safeEval(expr){
  if(!/^[0-9+\-*/().%\s]+$/.test(expr)) throw new Error("bad");
  return Function('"use strict";return ('+expr+')')();
}
function calculate(raw){
  let t=raw.toLowerCase().trim().replace(/^(calculate|compute|what is|what's|how much is|solve|equals?)\s*/,"");
  const pm=t.match(/([\d.]+)\s*(?:percent|%)\s*(?:of)?\s*([\d.]+)/);
  if(pm) t=`(${pm[1]}/100*${pm[2]})`;
  else{
    t=wordsToNumbers(t).replace(/x|×/g,"*").replace(/÷/g,"/").replace(/,/g,"");
    t=t.replace(/\bmultiplied by\b/g,"*").replace(/\bdivided by\b/g,"/")
       .replace(/\b(plus|multiply|multiplied|times)\b/g,{"plus":"+","multiply":"*","multiplied":"*","times":"*"})
       .replace(/\b(minus|divide)\b/g,{"minus":"-","divide":"/"})
       .replace(/\bpercent\b/g,"/100");
    t=t.replace(/[^0-9+\-*/().%\s]/g,"").trim();
  }
  if(!/\d/.test(t)) return null;
  try{ const v=safeEval(t); if(typeof v!=="number"||!isFinite(v)) return null;
    return {value:v, expr:t, shown:(Math.round(v*1e8)/1e8).toString()};
  }catch(e){ return null; }
}

/* ---------------- date/time helpers ---------------- */
function parseClock(t){
  const m=t.toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/); if(!m) return null;
  let h=+m[1], mi=+(m[2]||0); const ap=m[3];
  if(ap==="pm"&&h<12)h+=12; if(ap==="am"&&h===12)h=0; return {h,mi};
}
const DAYS=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
function parseWhen(text){
  const t=text.toLowerCase(); const now=new Date(); let target=null;
  if(t.includes("day after tomorrow")) target=new Date(now.getFullYear(),now.getMonth(),now.getDate()+2);
  else if(t.includes("tomorrow")) target=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  else if(t.includes("today")) target=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  else{ for(let i=0;i<7;i++){ if(new RegExp("\\b"+DAYS[i]+"\\b").test(t)){ const d=new Date(now); let add=(i-now.getDay()+7)%7; if(add===0)add=7; d.setDate(d.getDate()+add); target=d; break; } } }
  const c=parseClock(t);
  if(!target && !c) return null;
  if(!target) target=new Date(now);
  target.setHours(c?c.h:9, c?c.mi:0, 0, 0);
  if(c && !/(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/.test(t) && target<now) target.setDate(target.getDate()+1);
  return target;
}
function spokenTime(dt){
  const h12=dt.getHours()%12||12, suf=dt.getHours()<12?"in the morning":(dt.getHours()<17?"in the afternoon":"in the evening");
  return dt.getMinutes()? `${h12} ${dt.getMinutes()} ${suf}` : `${h12} o'clock ${suf}`;
}
function extractTitle(text){
  let t=" "+text.toLowerCase()+" ";
  t=t.replace(/\b(add|create|schedule|set|new|remind me|reminder|calendar|event|appointment|meeting at|at|on)\b/g," ");
  t=t.replace(/\b(tomorrow|today|day after tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g," ");
  t=t.replace(/\d{1,2}(:\d{2})?\s*(am|pm)?/g," ");
  t=t.replace(/\s+/g," ").trim().replace(/^to\s+/,"").trim();
  return t ? t.charAt(0).toUpperCase()+t.slice(1) : "Appointment";
}
function parseTimerSeconds(t){
  t=t.toLowerCase();
  let m=t.match(/(\d+)\s*(hours?|hrs?)\b/); if(m) return +m[1]*3600;
  m=t.match(/(\d+)\s*(minutes?|mins?)\b/); if(m) return +m[1]*60;
  m=t.match(/(\d+)\s*(seconds?|secs?)\b/); if(m) return +m[1];
  m=t.match(/(?:timer|countdown)(?:\s+for)?\s*(\d+)\b/); if(m) return +m[1]*60;
  return null;
}
const after = (re,t)=>{ const m=t.match(re); return m? m[1].trim().replace(/[. ]+$/,"") : ""; };

/* ---------------- link builders ---------------- */
const waLink=(phone,msg)=> "https://wa.me/"+(phone||"").replace(/[^\d]/g,"")+(msg?("?text="+encodeURIComponent(msg)):"");
const ytSearch=q=>"https://www.youtube.com/results?search_query="+encodeURIComponent(q);
function googleCalLink(title,start,end,details=""){
  const f=d=>{const p=n=>String(n).padStart(2,"0"); return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;};
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title||"Appointment")}&dates=${f(start)}/${f(end)}&details=${encodeURIComponent(details||"")}`;
}
function gmailLink(to,subj,body){
  let u="https://mail.google.com/mail/?view=cm&fs=1";
  if(to) u+="&to="+encodeURIComponent(to);
  if(subj) u+="&subject="+encodeURIComponent(subj);
  if(body) u+="&body="+encodeURIComponent(body);
  return u;
}

/* ---------------- local brain ---------------- */
function reply(text, action, intent){ return {text, action:action||{type:"none"}, intent:intent||"chat"}; }
function thinkLocal(rawInput){
  const raw=(rawInput||"").trim(); if(!raw) return reply(`I am listening${hon()}.`);
  let t=raw.toLowerCase().trim().replace(/[.]+$/,"");
  t=t.replace(/^(hey|ok|okay|hello)\s+(hashasis|hash\s*assistant|jarvis)\b[, ]*/,"").trim();
  t=t.replace(/^(hashasis|jarvis)\b[, ]*/,"").trim();
  const now=new Date();

  if(/^(hi|hello|hey|salam|assalamu alaikum|good (morning|afternoon|evening))$/.test(t))
    return reply(`Assalamu alaikum${hon()}${myName()}. Always a pleasure. HashAsis online — how may I help?`);
  if(/your name|who are you/.test(t))
    return reply(`I am HashAsis, your Hash Assistant${hon()} — a personal Jarvis living on your phone. I speak, listen and act: messages, calendar, calls, music and more.`);
  if(t==="help"||/what can you do/.test(t))
    return reply(`At your service${hon()}. Try: “Calculate 25 times 4.” “Add a meeting tomorrow at 3 PM.” “WhatsApp Ahmed saying I am running late.” “Email Fatima about the report.” “Play lo-fi music.” “Call mother.” “Set a timer for 10 minutes.” “Wake me at 7 AM.” “Note this down: buy milk.” Or simply say: “Briefing.”`);
  if(/thank|good job|perfect|awesome/.test(t) && t.length<40) return reply(`Always a pleasure${hon()}.`);
  if(/how are you/.test(t)) return reply(`All systems green${hon()}. Running fast and foolproof, as designed. How may I assist?`);

  if(/what.*\btime\b/.test(t)||t==="time") return reply(`It is ${spokenTime(now)}${hon()}.`);
  if(/what day|date today|today'?s date/.test(t)) return reply(`Today is ${now.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})}${hon()}.`);
  if(/battery/.test(t)){
    if(bridge && bridge.battery){ const b=+bridge.battery(); if(b>=0) return reply(`Battery is at ${b} percent${hon()}.`); }
    if(navigator.getBattery) return navigator.getBattery().then(b=>reply(`Battery is at ${Math.round(b.level*100)} percent${hon()}.`)).catch(()=>null);
    return reply(`I cannot read the battery level here${hon()} — the Android app reports it exactly.`);
  }
  if(/briefing|morning digest|daily digest/.test(t)){
    const upcoming=events.filter(e=>!e.done).slice(-3)
      .map(e=>"Your next item: "+e.title+", "+new Date(e.whenISO).toLocaleString()+".").join(" ");
    return reply(`Good day${hon()}. It is ${spokenTime(now)} on ${now.toLocaleDateString(undefined,{weekday:"long"})}. You have ${events.length} calendar item${events.length===1?"":"s"}. ${upcoming} All systems are green.`);
  }

  /* calculator */
  const calcWords=/calculat|compute|what is|how much is|solve|plus|minus|times|divided|percent/;
  const hasNum=/\d/.test(t)||/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/.test(t);
  if(calcWords.test(t)&&hasNum && !/call|timer|alarm/.test(t)){
    const c=calculate(t); if(c) return reply(`The answer is ${c.shown}${hon()}.`, {type:"calculator", expression:c.expr, result:c.value}, "calculator");
  }
  if(/^\s*[\d\s+\-*/x×÷().%]+\s*$/.test(t)&&/\d\s*[\+\-\*/x×÷]\s*\d/.test(t)){
    const c=calculate(t); if(c) return reply(`The answer is ${c.shown}${hon()}.`, {type:"calculator", expression:c.expr, result:c.value}, "calculator");
  }

  /* timer / alarm / reminder */
  if(/timer|countdown|remind me in \d/.test(t)){
    const secs=parseTimerSeconds(t);
    if(secs) return reply(secs%3600===0?`Timer set for ${secs/3600} hour${secs===7200?"":"s"}${hon()}.`:(secs%60===0?`Timer set for ${secs/60} minute${secs===60?"":"s"}${hon()}.`:`Timer set${hon()}.`),
      {type:"timer", seconds:secs, label:"Timer"}, "timer");
  }
  if(/\b(wake|alarm|remind)\b/.test(t) && parseClock(t) && /wake|alarm/.test(t)){
    const c=parseClock(t);
    return reply(`Alarm set for ${spokenTime(new Date(now.setHours(c.h,c.mi,0,0)))}${hon()}.`, {type:"alarm", hour:c.h, minute:c.mi, label:"Wake up"}, "alarm");
  }
  if(/remind/.test(t)){
    const when=parseWhen(t), title=extractTitle(t);
    const ev={id:Date.now()+"", title, whenISO:(when||new Date()).toISOString(), done:false};
    return reply(`${when?`Done${hon()}. ${title} added for ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)}.`: `Reminder saved${hon()}.`}`,
      {type:"calendar_add", title, whenISO:ev.whenISO}, "reminder");
  }

  /* calendar */
  if(/\b(add|schedule|create|book)\b.*\b(meeting|appointment|event|call|visit|class|session|dinner|lunch|flight|doctor)\b/.test(t)
     || (/calendar/.test(t)&&/add|event/.test(t))
     || /\b(add|schedule)\b.*\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(t)){
    const when=parseWhen(t), title=extractTitle(t);
    if(when) return reply(`Done${hon()}. ${title} added for ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)}.`,
      {type:"calendar_add", title, whenISO:when.toISOString()}, "calendar_add");
  }
  if(/my calendar|what'?s on|my schedule/.test(t)){
    if(!events.length) return reply(`Your calendar is clear${hon()}. Nothing scheduled.`);
    const lst=events.slice(-5).map(e=>`${e.title} at ${new Date(e.whenISO).toLocaleString()}`).join("; ");
    return reply(`You have ${events.length} item${events.length===1?"":"s"}${hon()}: ${lst}.`, {type:"calendar_list"}, "calendar_list");
  }

  /* notes */
  const nm=t.match(/(?:note|remember|save|write down)[: ]+(.+)/);
  if(nm && !/remind/.test(t)) return reply(`Noted${hon()}. Saved safely.`, {type:"note", text:nm[1]}, "note");
  if(/my notes|show notes/.test(t))
    return notes.length? reply(`Your latest notes${hon()}: `+notes.slice(-5).map(n=>n.text).join(" ")+".")
                        : reply(`No notes yet${hon()}. Say: note this down, then your thought.`);

  /* WhatsApp */
  let m=t.match(/whatsapp(?:\s+message)?\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)/)
        || t.match(/(?:message|text|send)\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)/);
  if(m && (/whatsapp/.test(t)||/message|text|send/.test(t))){
    const name=m[1].trim(), msg=m[2].trim();
    const phone=/\d{5,}/.test(name)? name.replace(/[^\d]/g,"") : "";
    return reply(`Sending on WhatsApp to ${name.replace(/\b\w/g,c=>c.toUpperCase())}${hon()}.`,
      {type:"whatsapp", contact_name:phone?"":name, phone, text:msg, url:waLink(phone,msg)}, "whatsapp");
  }
  if(/open whatsapp|^whatsapp$/.test(t))
    return reply(`Opening WhatsApp${hon()}.`, {type:"open_app", app:"whatsapp", package:"com.whatsapp"}, "open_app");

  /* call / sms */
  m=t.match(/\bcall\s+([a-z][a-z ]*|\d[\d ]+)$/);
  if(m && !/calculator/.test(t)){
    const dest=m[1].trim();
    return reply(`Calling ${dest.replace(/\b\w/g,c=>c.toUpperCase())}${hon()}.`,
      {type:"call", contact_name:/\d/.test(dest)?"":dest, phone:dest.replace(/[^\d+]/g,"")}, "call");
  }
  m=t.match(/\b(?:sms|text message)\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)/);
  if(m) return reply(`Sending SMS to ${m[1].trim()}${hon()}.`, {type:"sms", contact_name:m[1].trim(), phone:"", body:m[2].trim()}, "sms");

  /* Gmail */
  if(/gmail|e-?mail|mail to/.test(t)){
    const to=after(/(?:email|mail|gmail)(?:\s+to)?\s+([a-z0-9.@_-]+)/,t);
    const subj=after(/(?:subject|about)\s+(.+?)(?:\s+saying|\s+body|$)/,t);
    let body=after(/(?:saying|body)\s+(.+)$/,t);
    return reply(`Composing your email${to&&to.includes("@")?(" to "+to):""}${hon()}.`,
      {type:"gmail_compose", to:to.includes("@")?to:"", subject:subj, body, url:gmailLink(to.includes("@")?to:"",subj,body)}, "gmail");
  }
  if(/inbox|check mail|check e-?mail|new emails/.test(t))
    return reply(`Opening your Gmail inbox${hon()}.`, {type:"open_url", url:"https://mail.google.com/mail/u/0/#inbox"}, "gmail_inbox");

  /* YouTube */
  if(/youtube|play video/.test(t)||/^\s*play\s+/.test(t)){
    let q=t.replace(/\b(play|on youtube|youtube|video)\b/g," ").replace(/\s+/g," ").trim()||"music";
    const music=/music|song|lo-?fi|playlist/.test(t);
    return reply(music?`Playing ${q}${hon()}.`:`Playing ${q} on YouTube${hon()}.`,
      {type:"youtube_search", query:q, url:music?("https://music.youtube.com/search?q="+encodeURIComponent(q)):ytSearch(q)}, "youtube");
  }
  m=t.match(/(?:search youtube for|watch)\s+(.+)/);
  if(m) return reply(`Searching YouTube for ${m[1]}${hon()}.`, {type:"youtube_search", query:m[1].trim(), url:ytSearch(m[1].trim())}, "youtube");

  /* open apps / sites / search / maps */
  const APPS={whatsapp:"com.whatsapp",youtube:"com.google.android.youtube",gmail:"com.google.android.gm",chrome:"com.android.chrome",
    camera:"com.android.camera2",photos:"com.google.android.apps.photos",maps:"com.google.android.apps.maps",
    calendar:"com.google.android.calendar",clock:"com.google.android.deskclock",calculator:"com.google.android.calculator",
    instagram:"com.instagram.android",facebook:"com.facebook.katana",telegram:"org.telegram.messenger",
    spotify:"com.spotify.music","play store":"com.android.vending",settings:"com.android.settings"};
  for(const app in APPS){
    if(new RegExp("\\b(open|launch|start)\\s+"+app+"\\b").test(t)||t==="open "+app)
      return reply(`Opening ${app}${hon()}.`, {type:"open_app", app, package:APPS[app]}, "open_app");
    if(app==="calculator" && /calculator/.test(t) && !hasNum){ showPanel("calcPanel"); return reply(`Calculator open${hon()}. Ask me anything, or use the keypad.`); }
  }
  m=t.match(/\b(?:open|visit|go to)\s+([a-z0-9-]+\.[a-z]{2,})/);
  if(m) return reply(`Opening that for you${hon()}.`, {type:"open_url", url:"https://"+m[1]}, "open_url");
  m=t.match(/(?:directions to|navigate to|take me to|where is)\s+(.+)/);
  if(m) return reply(`Here is ${m[1].trim()} on the map${hon()}.`, {type:"open_url", url:"https://www.google.com/maps/search/"+encodeURIComponent(m[1].trim())}, "maps");
  m=t.match(/(?:search (?:the web )?for|google)\s+(.+)/);
  if(m&&!/youtube/.test(t)) return reply(`Searching the web for ${m[1].trim()}${hon()}.`, {type:"open_url", url:"https://www.google.com/search?q="+encodeURIComponent(m[1].trim())}, "web_search");

  if(/joke/.test(t)) return reply(`Why did the smartphone go to therapy${hon()}? Too many unfinished notifications. I shall keep my day job.`);
  if(/i love you/.test(t)) return reply(`And I${hon()} am devoted to your productivity. Shall we make today effortless?`);
  return reply(`Very good${hon()}. I can calculate, manage your calendar, message on WhatsApp, compose Gmail, play YouTube, place calls, set timers and alarms, take notes, or give you a briefing. Try: “Calculate 45 times 12.”`);
}

/* try the Python server brain first (same-origin), fall back to local instantly */
async function think(raw){
  if(location.protocol.startsWith("http")){
    try{
      const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),1200);
      const r=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:raw}),signal:ctl.signal});
      clearTimeout(to);
      if(r.ok){ const j=await r.json(); if(j && j.text) return j; }
    }catch(e){ /* offline / static hosting: local brain */ }
  }
  const local=thinkLocal(raw);
  if(local && typeof local.then==="function") return local.catch(()=>thinkLocal(raw));
  return local;
}

/* ---------------- execute actions ---------------- */
function openExternal(url){ if(bridge&&bridge.openUrl){ if(bridge.openUrl(url)) return; } window.open(url,"_blank"); }
function executeAction(a){
  if(!a||!a.type||a.type==="none") return;
  try{
    switch(a.type){
      case "calculator": showPanel("calcPanel"); $("calcDisplay").textContent=a.expression||""; $("calcResult").textContent="= "+a.result; $("calcResult").style.display="block"; break;
      case "timer": {
        const secs=+a.seconds||60;
        if(bridge&&bridge.setTimer&&bridge.setTimer(secs,a.label||"Timer")){ toast("⏱ Timer set"); break; }
        toast(`⏱ Timer ${Math.round(secs/60)||secs+"s"} started`); notify("HashAsis: timer started");
        setTimeout(()=>{ beep(); notify("⏰ Timer finished!"); speak(`Timer finished${hon()}.`); }, Math.min(secs,86400)*1000);
        break; }
      case "alarm": {
        if(bridge&&bridge.setAlarm&&bridge.setAlarm(+a.hour,+(a.minute||0),a.label||"Wake up")){ toast("⏰ Alarm set"); break; }
        alarms.push({hour:+a.hour, minute:+(a.minute||0), label:a.label||"Alarm", doneFor:""}); saveAlarms();
        toast("⏰ Alarm set (web mode — keep this tab open)"); notify("HashAsis: alarm set"); break; }
      case "calendar_add": {
        const when=a.whenISO?new Date(a.whenISO):(a.when?new Date(String(a.when).replace(" ","T")):new Date());
        const ev={id:Date.now()+"", title:a.title||"Appointment", whenISO:when.toISOString(), done:false};
        if(!events.some(e=>e.title===ev.title&&e.whenISO===ev.whenISO)){ events.push(ev); saveEvents(); renderCalendar(); }
        if(bridge&&bridge.addCalendar){
          const end=new Date(when.getTime()+30*60000);
          if(bridge.addCalendar(ev.title, when.getTime(), end.getTime(), "Added by HashAsis", "")) break;
        }
        openExternal(googleCalLink(ev.title, when, new Date(when.getTime()+30*60000), "Added by HashAsis"));
        break; }
      case "calendar_list": showPanel("calPanel"); renderCalendar(); break;
      case "note": notes.push({id:Date.now()+"", text:a.text}); saveNotes(); toast("📝 Note saved"); break;
      case "whatsapp": {
        if(bridge&&bridge.whatsApp&&bridge.whatsApp(a.contact_name||"", a.phone||"", a.text||"")) break;
        openExternal(a.url||waLink(a.phone,a.text)); break; }
      case "call": {
        const dest=a.phone||a.contact_name||"";
        if(bridge&&bridge.dial&&bridge.dial(dest)) break;
        location.href="tel:"+encodeURIComponent(dest); break; }
      case "sms": {
        if(bridge&&bridge.sms&&bridge.sms(a.contact_name||a.phone||"", a.body||"")) break;
        location.href="sms:"+encodeURIComponent(a.phone||a.contact_name||"")+(a.body?("&body="+encodeURIComponent(a.body)):""); break; }
      case "gmail_compose": {
        if(bridge&&bridge.gmail&&bridge.gmail(a.to||"",a.subject||"",a.body||"")) break;
        openExternal(a.url||gmailLink(a.to,a.subject,a.body)); break; }
      case "youtube_search": openExternal(a.url||ytSearch(a.query||"music")); break;
      case "open_app": {
        if(bridge&&bridge.openApp&&bridge.openApp(a.package||"", a.app||"")) break;
        const urls={whatsapp:"https://wa.me/", youtube:"https://www.youtube.com", gmail:"https://mail.google.com",
          maps:"https://maps.google.com", calendar:"https://calendar.google.com", spotify:"https://open.spotify.com", telegram:"https://web.telegram.org"};
        if(urls[a.app]) openExternal(urls[a.app]); else toast("📱 Open “"+(a.app||"app")+"” on your phone — available in the Android app");
        break; }
      case "open_url": openExternal(a.url); break;
      default: if(a.url) openExternal(a.url);
    }
  }catch(e){ console.error(e); }
}
function notify(msg){ try{ if(Notification&&Notification.permission==="granted") new Notification(msg); }catch(e){} }
function beep(){ try{ const ctx=new (window.AudioContext||window.webkitAudioContext)(); const o=ctx.createOscillator(), g=ctx.createGain();
  o.frequency.value=880; g.gain.value=.15; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime+.6); }catch(e){} }

/* web alarm watcher */
setInterval(()=>{
  const now=new Date(); const key=now.toDateString()+" "+now.getHours()+":"+now.getMinutes();
  alarms.forEach(al=>{ if(al.hour===now.getHours()&&al.minute===now.getMinutes()&&al.doneFor!==key){
    al.doneFor=key; saveAlarms(); beep(); notify("⏰ "+(al.label||"Alarm")); speak(`Alarm${hon()}. ${(al.label||"Wake up")}.`);
    addMsg("bot", `⏰ Alarm: ${al.label||"Wake up"}${hon()}.`);
  }});
},20000);

/* ---------------- conversation flow ---------------- */
async function handleUserText(text){
  const clean=(text||"").trim(); if(!clean) return;
  stopSpeaking();
  addMsg("user", clean);
  els.input.value=""; setStatus("Thinking…");
  let r=null;
  try{ r=await think(clean); if(r&&r.then) r=await r; }catch(e){ r=thinkLocal(clean); }
  if(!r) r=thinkLocal(clean);
  addMsg("bot", r.text, r.action);
  executeAction(r.action);
  setStatus(speaking?"Speaking…":"Tap the orb or say “Hey HashAsis”");
  speak(r.text);
}

/* ---------------- listening (browser + Android bridge) ---------------- */
let recog=null, wakeMode=!!settings.wake, wakeRecog=null;
function setListening(on){
  els.orb.classList.toggle("is-listening", on);
  els.mic.classList.toggle("listening", on);
  els.eq.classList.toggle("on", on);
}
window.__hashasisSetListening = on=>{ setListening(!!on); if(on) setStatus("Listening… speak now"); };
const WAKE_RE=/(hey|ok|okay|hello)?\s*(hashasis|hash\s*assistant|jarvis)\b[, ]*/i;
window.__hashasisVoiceResult = text=>{
  setListening(false);
  const clean=(text||"").trim(); if(!clean) return;
  if(wakeMode && bridge){
    const m=clean.match(WAKE_RE);
    if(m){ const rest=clean.slice(m.index+m[0].length).trim(); if(rest) handleUserText(rest); else { addMsg("bot",`Yes${hon()}? I am listening.`); speak(`Yes${hon()}?`); } }
    return; /* keep wake loop alive in Kotlin */
  }
  handleUserText(clean);
};
function startBrowserListening(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){ toast("🎤 Voice needs Chrome/Edge, or the HashAsis Android app"); els.input.focus(); return; }
  if(recog){ try{recog.stop();}catch(e){} recog=null; }
  recog=new SR(); recog.lang=settings.lang; recog.interimResults=true; recog.maxAlternatives=1;
  let finalText="";
  recog.onresult=e=>{
    let interim="";
    for(let i=e.resultIndex;i<e.results.length;i++){ const r=e.results[i]; if(r.isFinal) finalText+=r[0].transcript; else interim+=r[0].transcript; }
    if(interim){ els.input.value=interim; setStatus("Listening… “"+interim+"”"); setListening(true); }
    if(finalText){ els.input.value=finalText; }
  };
  recog.onerror=e=>{
    setListening(false);
    if(e.error==="not-allowed"||e.error==="service-not-allowed") toast("🎤 Microphone permission needed — allow mic access to talk hands-free");
    else if(e.error==="no-speech") setStatus("I didn't catch that — tap the orb and try again");
    else if(e.error!=="aborted") setStatus("Tap the orb or say “Hey HashAsis”");
  };
  recog.onend=()=>{ setListening(false); if(finalText.trim()){ const t=finalText; finalText=""; handleUserText(t); }
    else if(!wakeMode) setStatus("Tap the orb or say “Hey HashAsis”"); };
  try{ recog.start(); setListening(true); setStatus("Listening… speak now"); }catch(e){}
}
function stopListening(){ if(recog){ try{recog.stop();}catch(e){} } if(bridge&&bridge.stopListening) try{bridge.stopListening();}catch(e){} setListening(false); }
function startListening(){
  stopSpeaking();
  if(bridge&&bridge.startListening){ setListening(true); setStatus("Listening… speak now"); try{ bridge.startListening(); }catch(e){ startBrowserListening(); } return; }
  startBrowserListening();
}
function startWakeLoopBrowser(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR) return;
  if(wakeRecog){ try{wakeRecog.stop();}catch(e){} wakeRecog=null; }
  wakeRecog=new SR(); wakeRecog.lang=settings.lang; wakeRecog.continuous=true; wakeRecog.interimResults=true;
  wakeRecog.onresult=e=>{
    let txt="";
    for(let i=e.resultIndex;i<e.results.length;i++) if(e.results[i].isFinal) txt+=e.results[i][0].transcript;
    if(txt.trim()){
      const m=txt.match(WAKE_RE);
      if(m){ const rest=txt.slice(m.index+m[0].length).trim();
        if(rest) handleUserText(rest); else { addMsg("bot",`Yes${hon()}? I am listening.`); speak(`Yes${hon()}?`); setTimeout(()=>{ if(wakeMode) startListening(); },2600); }
      }
    }
  };
  wakeRecog.onend=()=>{ if(wakeMode) setTimeout(()=>{ if(wakeMode) try{wakeRecog.start();}catch(e){} },600); };
  wakeRecog.onerror=()=>{};
  try{ wakeRecog.start(); }catch(e){}
}
function setWakeMode(on, silent){
  wakeMode=on; settings.wake=on; saveSettings();
  els.wakeBtn.setAttribute("aria-pressed", on?"true":"false");
  $("setWake").checked=on;
  if(on){
    if(Notification&&Notification.permission==="default") Notification.requestPermission().catch(()=>{});
    if(bridge&&bridge.setWakeLoop) try{ bridge.setWakeLoop(true); }catch(e){}
    else startWakeLoopBrowser();
    if(!silent){ toast("🎙 Wake word ON — say “Hey HashAsis”"); setStatus("Wake word on — say “Hey HashAsis”"); }
  }else{
    if(bridge&&bridge.setWakeLoop) try{ bridge.setWakeLoop(false); }catch(e){}
    if(wakeRecog){ try{wakeRecog.stop();}catch(e){} wakeRecog=null; }
    setListening(false); setStatus("Tap the orb or say “Hey HashAsis”");
    if(!silent) toast("Wake word off");
  }
}

/* ---------------- panels & calculator keypad ---------------- */
function showPanel(id){ document.querySelectorAll(".panel").forEach(p=>p.classList.toggle("hidden", p.id!==id));
  const p=$(id); if(p) p.scrollIntoView({behavior:"smooth",block:"nearest"}); }
function togglePanel(id){ const p=$(id); const wasHidden=p.classList.contains("hidden"); showPanel(wasHidden?id:""); if(!wasHidden) p.classList.add("hidden"); }
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).classList.add("hidden"));
document.querySelectorAll(".chips .chip").forEach(c=>c.onclick=()=>{
  if(c.dataset.cmdpanel){ togglePanel(c.dataset.cmdpanel); return; }
  if(c.dataset.cmd) handleUserText(c.dataset.cmd);
});
let calcExpr="";
const calcDisp=$("calcDisplay");
function calcRender(){ calcDisp.textContent=calcExpr||"0"; }
document.querySelectorAll(".pad button").forEach(b=>b.onclick=()=>{
  const k=b.dataset.k;
  if(k==="C"){ calcExpr=""; $("calcResult").textContent=""; }
  else if(k==="⌫"){ calcExpr=calcExpr.slice(0,-1); }
  else if(k==="±"){ calcExpr = calcExpr.startsWith("-")? calcExpr.slice(1) : "-"+calcExpr; }
  else if(k==="="){ const c=calculate(calcExpr.replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-")); if(c){ $("calcResult").textContent="= "+c.shown; calcExpr=c.shown; speak("The answer is "+c.shown+"."); } else $("calcResult").textContent="Invalid"; }
  else calcExpr+=k;
  calcRender();
});
calcRender();

/* ---------------- calendar UI ---------------- */
function renderCalendar(){
  const list=$("calList"); list.innerHTML="";
  const sorted=[...events].sort((a,b)=>new Date(a.whenISO)-new Date(b.whenISO));
  if(!sorted.length){ list.innerHTML="<li>No events yet — add one above or say “Add meeting tomorrow at 3 PM”.</li>"; return; }
  sorted.forEach(ev=>{
    const li=document.createElement("li");
    const d=new Date(ev.whenISO);
    li.innerHTML=`<span>${ev.title.replace(/</g,"&lt;")}</span><span class="when">${d.toLocaleString(undefined,{weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})}</span>`;
    const del=document.createElement("button"); del.className="mini-btn"; del.textContent="✕"; del.title="Delete";
    del.onclick=()=>{ const i=events.findIndex(e=>e.id===ev.id); if(i>=0){events.splice(i,1); saveEvents(); renderCalendar();} };
    li.appendChild(del); list.appendChild(li);
  });
}
$("calForm").addEventListener("submit",e=>{
  e.preventDefault();
  const title=$("calTitle").value.trim(), whenStr=$("calWhen").value;
  if(!title||!whenStr) return;
  const when=new Date(whenStr);
  const ev={id:Date.now()+"", title, whenISO:when.toISOString(), done:false};
  events.push(ev); saveEvents(); renderCalendar();
  $("calTitle").value=""; $("calWhen").value="";
  addMsg("bot", `Done${hon()}. ${title} added for ${when.toLocaleDateString(undefined,{weekday:"long"})} at ${spokenTime(when)}.`, {type:"calendar_add", title, whenISO:ev.whenISO});
  if(bridge&&bridge.addCalendar) bridge.addCalendar(title, when.getTime(), when.getTime()+30*60000, "Added by HashAsis", "");
  speak(`Done${hon()}. ${title} added.`);
});

/* ---------------- settings UI ---------------- */
$("setName").value=settings.name; $("setHonor").value=settings.honor||"";
$("setLang").value=settings.lang; $("setVoice").checked=settings.voice; $("setWake").checked=settings.wake;
$("settingsBtn").onclick=()=>togglePanel("settingsPanel");
$("saveSettings").onclick=()=>{
  settings.name=$("setName").value.trim(); settings.honor=$("setHonor").value;
  settings.lang=$("setLang").value; settings.voice=$("setVoice").checked; saveSettings();
  setWakeMode($("setWake").checked, true);
  toast("✅ Settings saved"); speak(`Settings saved${hon()}.`);
};
$("bridgeInfo").textContent = bridge
  ? "Android app mode: native voice, calls, WhatsApp, Gmail, calendar & timers are active."
  : "Web mode: voice (Chrome) + full brain included. Install the APK for native device actions.";

/* ---------------- main controls ---------------- */
els.orb.addEventListener("click",()=>{ if(speaking){ stopSpeaking(); return; } startListening(); });
els.orb.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); startListening(); }});
els.mic.onclick=()=>{ if(speaking){ stopSpeaking(); return; } startListening(); };
els.wakeBtn.onclick=()=>setWakeMode(!wakeMode);
$("composer").addEventListener("submit",e=>{ e.preventDefault(); handleUserText(els.input.value); });

/* ---------------- init ---------------- */
renderCalendar();
addMsg("bot", `Assalamu alaikum${hon()}${myName()} — HashAsis online. Tap the orb and talk to me, or type below. Try: “Play lo-fi music”, “Calculate 45 times 12”, or “Briefing”.`);
if(location.protocol.startsWith("http") && "serviceWorker" in navigator){
  navigator.serviceWorker.register("sw.js").catch(()=>{});
}
if(settings.wake) setWakeMode(true, true);
})();
