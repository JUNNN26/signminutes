// SignMinutes — ASL video -> English captions, transcript and meeting notes.
// Sign-Speak IRIS 5 Hackathon prototype. Node.js stdlib only, zero npm deps.
// The Sign-Speak API key lives ONLY in the server env (SIGN_SPEAK_API_KEY).
// Without a key the app runs in a clearly labelled demo mode with sample data.
'use strict';
const http = require('http');
const https = require('https');

const PORT = process.env.PORT || 8080;
const API_KEY = process.env.SIGN_SPEAK_API_KEY || '';
const API_BASE = process.env.SIGN_SPEAK_API_BASE || 'https://api.sign-speak.com';
const MODELS = ['iris.5.glimpse', 'iris.5.glance', 'iris.5.view', 'iris.5.gaze'];

// ---------- helpers ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
// Basic SSRF guard: only public http(s) video URLs are forwarded to Sign-Speak.
function validPublicUrl(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return null;
  if (h === '::1' || h.startsWith('[')) return null;
  return u.toString();
}
const hits = new Map(); // simple per-IP rate limit
function rateLimited(ip) {
  const now = Date.now(); const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now); hits.set(ip, arr); return arr.length > 20;
}
function apiRequest(method, path, payload) {
  return new Promise((resolve, reject) => {
    const url = new URL(API_BASE + path);
    const data = payload ? JSON.stringify(payload) : null;
    const req = https.request(url, {
      method, timeout: 30000,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch { /* keep raw */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Sign-Speak API timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Normalize the many shapes a translation job result can take into segments.
function normalizeSegments(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const lists = [obj.segments, obj.captions, obj.results, obj.transcript,
    obj.output && obj.output.segments, obj.data && obj.data.segments,
    obj.result && obj.result.segments, obj.translation && obj.translation.segments];
  for (const list of lists) {
    if (Array.isArray(list) && list.length) {
      return list.map((s) => ({
        start: Number(s.start ?? s.start_time ?? s.begin ?? 0),
        end: Number(s.end ?? s.end_time ?? s.finish ?? 0),
        text: String(s.text ?? s.translation ?? s.caption ?? '').trim(),
        confidence: (s.confidence ?? s.score ?? null),
      })).filter((s) => s.text);
    }
  }
  const text = obj.text || obj.translation_text || (obj.output && obj.output.text) ||
    (obj.result && obj.result.text) || (typeof obj.translation === 'string' ? obj.translation : null);
  if (text) return [{ start: 0, end: 0, text: String(text).trim(), confidence: obj.confidence ?? null }];
  return null;
}
function jobDone(obj) {
  const st = String((obj && (obj.status || obj.state)) || '').toLowerCase();
  return ['completed', 'complete', 'succeeded', 'success', 'done', 'finished'].includes(st);
}
function jobFailed(obj) {
  const st = String((obj && (obj.status || obj.state)) || '').toLowerCase();
  return ['failed', 'error', 'cancelled', 'canceled'].includes(st);
}

const DEMO_SEGMENTS = [
  { start: 0.0, end: 3.2, text: 'Hello everyone, thank you for joining today.', confidence: 0.94 },
  { start: 3.2, end: 7.5, text: 'We are here to talk about making our meetings accessible for everyone.', confidence: 0.91 },
  { start: 7.5, end: 11.8, text: 'When captions are automatic, nobody has to ask for them.', confidence: 0.93 },
  { start: 11.8, end: 16.0, text: 'Please share your questions in the chat, and we will answer them together.', confidence: 0.89 },
];

async function translate(videoUrl, model) {
  if (!API_KEY) return { demo: true, model, segments: DEMO_SEGMENTS, note: 'Demo mode: no SIGN_SPEAK_API_KEY on the server, so these are sample captions, not a live IRIS 5 result.' };
  const created = await apiRequest('POST', '/v1/sign/translations', {
    model, input: { url: videoUrl }, sign_language: 'ase', language: 'en',
  });
  if (created.status >= 400) throw new Error(`Sign-Speak API ${created.status}: ${(created.json && (created.json.message || created.json.error)) || 'request rejected'}`);
  let job = created.json || {};
  let segments = normalizeSegments(job);
  if (segments && (created.status === 200 || jobDone(job))) return { demo: false, model, segments };
  const id = job.id || job.job_id || job.translation_id || (job.data && job.data.id);
  const pollPath = (job.links && (job.links.self || job.links.status)) ||
    (created.headers.location ? new URL(created.headers.location, API_BASE).pathname : null) ||
    (id ? `/v1/sign/translations/${encodeURIComponent(id)}` : null);
  if (!pollPath) throw new Error('Sign-Speak accepted the job but returned no job id or polling link.');
  const deadline = Date.now() + 8 * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(4000);
    const polled = await apiRequest('GET', pollPath.startsWith('http') ? new URL(pollPath).pathname : pollPath);
    if (polled.status >= 400) throw new Error(`Sign-Speak polling ${polled.status}`);
    job = polled.json || {};
    if (jobFailed(job)) throw new Error('Sign-Speak translation job failed.');
    segments = normalizeSegments(job);
    if (segments && jobDone(job)) return { demo: false, model, segments, srt: job.srt || null, vtt: job.vtt || null };
    if (segments && !job.status && !job.state) return { demo: false, model, segments };
  }
  throw new Error('Translation is still processing after 8 minutes. Try a shorter clip or the iris.5.glimpse model.');
}

// ---------- page ----------
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SignMinutes — ASL video to English captions and notes</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1020;color:#f2f5ff;line-height:1.55}
main{max-width:980px;margin:0 auto;padding:28px 18px 60px}
h1{font-size:2.2rem;margin:.2em 0}.sub{color:#b9c4e6;max-width:44em}
.card{background:#141b33;border:1px solid #2a3763;border-radius:16px;padding:20px;margin:18px 0}
label{font-weight:650;display:block;margin:12px 0 6px}
input,select,textarea{width:100%;padding:12px;border-radius:10px;border:1px solid #3a4a86;background:#0d1430;color:#fff;font-size:1rem}
button{background:#ffd23f;color:#141414;border:0;border-radius:10px;padding:12px 18px;font-weight:750;cursor:pointer;font-size:1rem}
button.secondary{background:#26315c;color:#fff}button:disabled{opacity:.55;cursor:wait}
button:focus-visible,input:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #7dd3fc;outline-offset:2px}
.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
video{width:100%;border-radius:12px;background:#000;aspect-ratio:16/9}
#caption{font-size:1.5rem;font-weight:700;text-align:center;min-height:2.4em;padding:14px;background:#000;border-radius:12px;margin-top:12px}
.seg{padding:10px 12px;border-radius:10px;cursor:pointer;border:1px solid transparent}
.seg:hover,.seg.active{background:#1d2950;border-color:#3a4a86}
.time{color:#93a7dd;font-variant-numeric:tabular-nums;margin-right:10px}
.badge{display:inline-block;background:#26315c;border-radius:999px;padding:2px 12px;font-size:.85rem}
#status{margin-top:12px;color:#b9c4e6}.err{color:#fda4af}
</style></head><body><main>
<span class="badge">Built with Sign-Speak IRIS 5</span>
<h1>SignMinutes</h1>
<p class="sub">Paste a link to a video of someone signing ASL. SignMinutes turns it into timed English captions you can read along with, search, download as SRT/VTT, and keep as meeting or class notes — so a Deaf signer&rsquo;s words are in the record, not lost.</p>

<section class="card" aria-labelledby="h-try">
<h2 id="h-try">Try it</h2>
<label for="url">Public video URL (MP4/WebM of ASL signing)</label>
<input id="url" type="url" inputmode="url" placeholder="https://example.com/hello-in-asl.mp4" autocomplete="off">
<label for="model">IRIS 5 model</label>
<select id="model">
<option value="iris.5.glance" selected>iris.5.glance — balanced (recommended)</option>
<option value="iris.5.glimpse">iris.5.glimpse — fastest</option>
<option value="iris.5.view">iris.5.view — most accurate short utterances</option>
<option value="iris.5.gaze">iris.5.gaze — best for long video</option>
</select>
<div class="row"><button id="go" type="button">Translate signing to English captions</button></div>
<p id="status" role="status" aria-live="polite"></p>
</section>

<section class="card" id="result" hidden aria-labelledby="h-result">
<h2 id="h-result">Captions</h2>
<video id="player" controls playsinline crossorigin="anonymous"></video>
<div id="caption" aria-live="polite">Press play — captions appear here in large type.</div>
<label for="search">Search the transcript</label>
<input id="search" type="search" placeholder="Type a word to filter lines">
<div id="segments"></div>
<div class="row">
<button class="secondary" id="dl-srt" type="button">Download .srt</button>
<button class="secondary" id="dl-vtt" type="button">Download .vtt</button>
<button class="secondary" id="dl-notes" type="button">Download notes (.txt)</button>
<button class="secondary" id="copy" type="button">Copy transcript</button>
<button class="secondary" id="speak" type="button">Listen to captions (text to speech)</button>
</div>
</section>

<section class="card"><h2>How it works</h2>
<p>The server sends your video link to the Sign-Speak API (<code>POST /v1/sign/translations</code>, model <code>iris.5.glance</code> by default, <code>sign_language: ase</code>, <code>language: en</code>), waits for the background job, and shows the timed English segments. The API key never reaches your browser. &ldquo;Listen&rdquo; uses <code>POST /v1/audio/speech</code>. If the server has no key configured, the page says so and shows clearly labelled sample captions instead of pretending.</p>
<p>For Deaf and hard-of-hearing people, students, teams and creators everywhere: recorded signing becomes searchable, shareable text.</p></section>
</main>
<script>
const $=id=>document.getElementById(id);let segs=[];
const fmt=t=>{t=Math.max(0,t||0);const m=Math.floor(t/60),s=Math.floor(t%60);return m+':'+String(s).padStart(2,'0')};
const stamp=(t,vtt)=>{t=Math.max(0,t||0);const h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=(t%60).toFixed(3).padStart(6,'0');return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+s.replace('.',vtt?'.':',')};
function render(filter=''){const box=$('segments');box.innerHTML='';
 segs.forEach((s,i)=>{if(filter&&!s.text.toLowerCase().includes(filter.toLowerCase()))return;
  const d=document.createElement('div');d.className='seg';d.tabIndex=0;d.dataset.i=i;
  d.innerHTML='<span class="time"></span><span></span>';d.children[0].textContent=fmt(s.start);d.children[1].textContent=s.text;
  const seek=()=>{const p=$('player');if(p.src){p.currentTime=s.start;p.play().catch(()=>{})}$('caption').textContent=s.text};
  d.addEventListener('click',seek);d.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();seek()}});
  box.appendChild(d);});}
$('search').addEventListener('input',e=>render(e.target.value));
$('player').addEventListener('timeupdate',e=>{const t=e.target.currentTime;
 const cur=segs.find(s=>t>=s.start&&t<Math.max(s.end,s.start+0.1));
 if(cur)$('caption').textContent=cur.text;
 document.querySelectorAll('.seg').forEach(el=>el.classList.toggle('active',segs[el.dataset.i]===cur));});
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)}
$('dl-srt').onclick=()=>download('signminutes.srt',segs.map((s,i)=>(i+1)+'\\n'+stamp(s.start)+' --> '+stamp(s.end||s.start+3)+'\\n'+s.text+'\\n').join('\\n'),'text/plain');
$('dl-vtt').onclick=()=>download('signminutes.vtt','WEBVTT\\n\\n'+segs.map(s=>stamp(s.start,true)+' --> '+stamp(s.end||s.start+3,true)+'\\n'+s.text+'\\n').join('\\n'),'text/vtt');
$('dl-notes').onclick=()=>download('signminutes-notes.txt','SignMinutes notes\\n\\n'+segs.map(s=>'['+fmt(s.start)+'] '+s.text).join('\\n'),'text/plain');
$('copy').onclick=async()=>{await navigator.clipboard.writeText(segs.map(s=>s.text).join(' '));$('status').textContent='Transcript copied.'};
$('speak').onclick=async()=>{const text=segs.map(s=>s.text).join(' ').slice(0,900);if(!text)return;
 $('status').textContent='Making audio...';
 try{const r=await fetch('/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||'Speech failed');
  new Audio('data:audio/mpeg;base64,'+d.audioBase64).play();$('status').textContent='Playing captions as speech.';
 }catch(e){$('status').innerHTML='<span class="err"></span>';$('status').firstChild.textContent=e.message}};
$('go').onclick=async()=>{const url=$('url').value.trim();const st=$('status');
 if(!url){st.textContent='Paste a public video URL first.';return}
 $('go').disabled=true;st.textContent='Sending the video to IRIS 5... longer clips take a little while.';
 try{const r=await fetch('/api/translate',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({url,model:$('model').value})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||'Translation failed');
  segs=d.segments||[];$('result').hidden=false;
  const p=$('player');p.src=url;
  st.textContent=(d.demo?'Demo mode (sample captions): ':'Done: ')+segs.length+' caption lines from '+d.model+'.'+(d.note?' '+d.note:'');
  render();$('caption').textContent=segs[0]?segs[0].text:'No captions returned.';
 }catch(e){st.innerHTML='<span class="err"></span>';st.firstChild.textContent=e.message}
 finally{$('go').disabled=false}};
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; media-src https: http: data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      });
      return res.end(PAGE);
    }
    if (req.method === 'GET' && path === '/health') {
      return sendJson(res, 200, { ok: true, liveApiConfigured: Boolean(API_KEY), models: MODELS });
    }
    if (req.method === 'POST' && (path === '/api/translate' || path === '/api/speak')) {
      if (rateLimited(req.socket.remoteAddress || 'unknown')) return sendJson(res, 429, { error: 'Too many requests, wait a minute.' });
      const body = JSON.parse(await readBody(req) || '{}');
      if (path === '/api/translate') {
        const url = validPublicUrl(String(body.url || ''));
        if (!url) return sendJson(res, 400, { error: 'Give a public http(s) video URL (no localhost or private addresses).' });
        const model = MODELS.includes(body.model) ? body.model : 'iris.5.glance';
        return sendJson(res, 200, await translate(url, model));
      }
      const text = String(body.text || '').slice(0, 900).trim();
      if (!text) return sendJson(res, 400, { error: 'No text to speak.' });
      if (!API_KEY) return sendJson(res, 501, { error: 'Demo mode: text-to-speech needs SIGN_SPEAK_API_KEY on the server.' });
      const r = await apiRequest('POST', '/v1/audio/speech', { input: text, language: 'en' });
      if (r.status >= 400) return sendJson(res, 502, { error: `Sign-Speak speech API ${r.status}` });
      const b64 = (r.json && (r.json.audio || r.json.audio_base64)) ||
        Buffer.from(r.text, 'binary').toString('base64');
      return sendJson(res, 200, { audioBase64: b64 });
    }
    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    return sendJson(res, 502, { error: String(err.message || err).slice(0, 300) });
  }
});
server.listen(PORT, () => console.log(`SignMinutes on :${PORT} liveApi=${Boolean(API_KEY)}`));
