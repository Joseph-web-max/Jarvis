import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { chromium } from 'playwright';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';

const app = express();
const port = Number(process.env.PORT || 3210);
const token = process.env.CONTROL_TOKEN || '';
const allowedHosts = (process.env.CONTROL_ALLOWED_HOSTS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const allowedOrigins = (process.env.CONTROL_ALLOWED_ORIGINS || 'http://localhost:8080,http://127.0.0.1:8080').split(',').map(x => x.trim()).filter(Boolean);
let browser;
let page;
let routeGuardInstalled = false;

if (token.length < 24) throw new Error('Set CONTROL_TOKEN to a private random value of at least 24 characters.');
if (!allowedHosts.length) throw new Error('Set CONTROL_ALLOWED_HOSTS to one or more exact trusted hostnames.');
app.disable('x-powered-by');
app.use(cors({ origin(origin, cb) { if (!origin || allowedOrigins.includes(origin)) return cb(null, true); return cb(new Error('Origin not allowed.')); }, methods: ['GET','POST'], allowedHeaders: ['Content-Type','Authorization'] }));
app.use(express.json({ limit: '8kb' }));
const auth = (req, res, next) => {
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const suppliedBuffer = Buffer.from(supplied); const tokenBuffer = Buffer.from(token);
  if (suppliedBuffer.length !== tokenBuffer.length || !crypto.timingSafeEqual(suppliedBuffer, tokenBuffer)) return res.status(401).json({ error: 'Local control token is invalid.' });
  next();
};
function isPrivateIp(address) {
  if (net.isIPv4(address)) {
    const p = address.split('.').map(Number);
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || p[0] >= 224;
  }
  if (net.isIPv6(address)) {
    const v = address.toLowerCase();
    return v === '::1' || v === '::' || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.') || v.startsWith('::ffff:192.168.');
  }
  return true;
}
async function safePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('Enter a valid website URL.'); }
  if (!['https:','http:'].includes(url.protocol) || url.username || url.password) throw new Error('Only public HTTP or HTTPS URLs are allowed.');
  const host = url.hostname.toLowerCase();
  if (!allowedHosts.includes(host)) throw new Error(`This hostname is not approved. Add ${host} to CONTROL_ALLOWED_HOSTS and restart the local service.`);
  if (host === 'localhost' || host.endsWith('.local') || net.isIP(host)) throw new Error('Local and raw IP addresses are blocked.');
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some(record => isPrivateIp(record.address))) throw new Error('The website resolves to a private or reserved network address and was blocked.');
  return url.toString();
}
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'jarvis-local-control', browserOpen: Boolean(page), allowedHosts }));
app.post('/api/open', auth, async (req, res) => {
  try {
    const url = await safePublicUrl(String(req.body?.url || ''));
    if (!browser || !browser.isConnected()) { browser = await chromium.launch({ headless: false }); page = null; routeGuardInstalled = false; }
    if (!page || page.isClosed()) { page = await browser.newPage({ acceptDownloads: false }); routeGuardInstalled = false; }
    if (!routeGuardInstalled) await page.route('**/*', async route => {
      try {
        const target = new URL(route.request().url());
        if (!['http:','https:'].includes(target.protocol) || target.hostname === 'localhost' || target.hostname.endsWith('.local') || net.isIP(target.hostname)) return route.abort();
        if (route.request().resourceType() === 'document' && !allowedHosts.includes(target.hostname.toLowerCase())) return route.abort();
        const addresses = await dns.lookup(target.hostname, { all: true });
        if (!addresses.length || addresses.some(x => isPrivateIp(x.address))) return route.abort();
        return route.continue();
      } catch { return route.abort(); }
    });
    routeGuardInstalled = true;
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const finalUrl = new URL(page.url());
    if (!allowedHosts.includes(finalUrl.hostname.toLowerCase())) throw new Error('The website redirected to a hostname that is not allowlisted. Add it explicitly before opening.');
    return res.json({ opened: true, url: page.url(), title: await page.title(), status: response?.status() ?? null, note: 'JARVIS opened the approved website in its dedicated local browser. It has not clicked, typed, submitted, purchased or changed anything.' });
  } catch (error) { return res.status(400).json({ error: error.message || 'Could not open the approved website.' }); }
});

app.get('/api/inspect', auth, async (_req,res)=>{
  if(!page||page.isClosed()) return res.status(409).json({error:'No browser page is open.'});
  try {
    const info=await page.evaluate(()=>({title:document.title,url:location.href,text:(document.body?.innerText||'').slice(0,9000),controls:[...document.querySelectorAll('button,a,input:not([type=password]),textarea,[role=button]')].slice(0,60).map(el=>({tag:el.tagName.toLowerCase(),role:el.getAttribute('role')||'',text:(el.innerText||el.getAttribute('aria-label')||el.getAttribute('placeholder')||'').trim().slice(0,120),type:el.getAttribute('type')||'',disabled:!!el.disabled,insideForm:!!el.closest('form')})).filter(x=>x.text)}));
    const host=new URL(info.url).hostname.toLowerCase(); if(!allowedHosts.includes(host)) return res.status(403).json({error:'Current page is outside the allowlist.'});
    res.json(info);
  } catch(error){res.status(400).json({error:error.message||'Could not inspect page.'})}
});
app.post('/api/action', auth, async (req,res)=>{
  if(!page||page.isClosed()) return res.status(409).json({error:'No browser page is open.'});
  if(req.body?.confirmed!==true) return res.status(400).json({error:'Explicit confirmation is required for every computer action.'});
  const action=String(req.body?.action||''); const target=String(req.body?.target||'').trim().slice(0,160); const value=String(req.body?.value||'').slice(0,2000);
  if(!target) return res.status(400).json({error:'Provide exact visible text or a field label.'});
  try {
    const host=new URL(page.url()).hostname.toLowerCase(); if(!allowedHosts.includes(host)) throw new Error('Current page is outside the allowlist.');
    if(action==='click'){
      if(/\b(send|submit|buy|purchase|pay|transfer|delete|remove|confirm|checkout|publish|sign out|log out|place order)\b/i.test(target)) throw new Error('This action is blocked because it may create a sensitive external side effect. Complete it manually in the browser.');
      const candidates=[page.getByRole('button',{name:target,exact:true}),page.getByRole('link',{name:target,exact:true})]; let clicked=false;
      for(const locator of candidates){if(await locator.count()){const meta=await locator.first().evaluate(el=>({type:el.getAttribute('type')||'',insideForm:!!el.closest('form'),disabled:!!el.disabled}));if(meta.disabled||meta.insideForm||meta.type==='submit')throw new Error('Buttons and links inside forms or disabled controls cannot be activated by JARVIS.');await locator.first().click({timeout:5000});clicked=true;break;}}
      if(!clicked) throw new Error('No exact matching visible button or link was found.');
      const landed=new URL(page.url()).hostname.toLowerCase(); if(!allowedHosts.includes(landed)) throw new Error('The action navigated outside the configured hostname allowlist.');
      return res.json({performed:true,action:'click',target,url:page.url(),title:await page.title(),note:'A single user-approved visible control was clicked. Review the browser result.'});
    }
    if(action==='fill'){
      const locator=page.getByLabel(target,{exact:true}); if(!(await locator.count())) throw new Error('No exactly labelled field was found.');
      const meta=await locator.first().evaluate(el=>({tag:el.tagName.toLowerCase(),type:(el.getAttribute('type')||'text').toLowerCase(),disabled:!!el.disabled,readOnly:!!el.readOnly,insideForm:!!el.closest('form')}));
      if(!['input','textarea'].includes(meta.tag)||!['text','email','search','url','tel','textarea'].includes(meta.type)||meta.disabled||meta.readOnly) throw new Error('Only enabled text, email, search, URL, telephone and textarea fields can be filled. Passwords, payment fields and form submissions are blocked.');
      await locator.first().fill(value,{timeout:5000});
      return res.json({performed:true,action:'fill',target,note:'Text was entered into the labelled field. JARVIS did not submit the form.'});
    }
    return res.status(400).json({error:'Supported actions are click and fill.'});
  } catch(error){return res.status(400).json({error:error.message||'The requested computer action was blocked.'})}
});
app.get('/api/screenshot', auth, async (_req,res)=>{if(!page||page.isClosed())return res.status(409).json({error:'No browser page is open.'});try{const shot=await page.screenshot({type:'jpeg',quality:65});res.json({image:`data:image/jpeg;base64,${shot.toString('base64')}`})}catch(e){res.status(400).json({error:e.message})}});

app.post('/api/close', auth, async (_req, res) => {
  if (browser) await browser.close();
  browser = null; page = null; routeGuardInstalled = false;
  res.json({ closed: true });
});
app.use((err, _req, res, _next) => res.status(403).json({ error: err.message || 'Request blocked.' }));
app.listen(port, '127.0.0.1', () => console.log(`JARVIS local browser control listening at http://127.0.0.1:${port}`));
