import http from 'node:http';
import worker from './build/server/index.js';
http.createServer(async(req,res)=>{try{const response=await worker.fetch(new Request('http://127.0.0.1:8936'+req.url,{method:req.method}));res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500);res.end('Local preview failed');}}).listen(8936,'127.0.0.1');
