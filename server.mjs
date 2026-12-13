import http from 'node:http';
const PORT = Number(process.env.PORT || 3000);
const KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
const html = await (await import('node:fs/promises')).readFile(new URL('./index.html', import.meta.url));
const server = http.createServer(async (req,res) => {
  const headers = {'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'same-origin','X-Content-Type-Options':'nosniff'};
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'});res.end(html);return;}
  if (req.method === 'POST' && req.url === '/api/chat') {
    let body=''; for await (const chunk of req) {body+=chunk;if(body.length>1_000_000){res.writeHead(413,headers);res.end(JSON.stringify({error:'Request too large'}));return;}}
    if(!KEY){res.writeHead(503,headers);res.end(JSON.stringify({error:'OPENAI_API_KEY is not configured'}));return;}
    try {
      const input=JSON.parse(body); const messages=Array.isArray(input.messages)?input.messages.slice(-30):[];
      const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Authorization':'Bearer '+KEY,'Content-Type':'application/json'},body:JSON.stringify({model:MODEL,instructions:'Ти си SKOLKA META HERMETIK. Одговарај јасно, директно и на јазикот на корисникот. Користи ја само достапната содржина од разговорот; не тврди дека имаш пристап до надворешна база ако не е поврзана.',input:messages.map(m=>({role:m.role==='assistant'?'assistant':'user',content:[{type:'input_text',text:String(m.content||'')}]}))})});
      const data=await response.json();if(!response.ok){res.writeHead(response.status,headers);res.end(JSON.stringify({error:data.error?.message||'Model request failed'}));return;}
      const reply=data.output?.flatMap(o=>o.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n')||'Моделот не врати текст.';
      res.writeHead(200,headers);res.end(JSON.stringify({reply}));
    } catch {res.writeHead(400,headers);res.end(JSON.stringify({error:'Invalid request'}));}return;
  }
  res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');
});
server.listen(PORT,'0.0.0.0',()=>console.log('SKOLKA listening on '+PORT));
