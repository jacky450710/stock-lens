import {emitKeypressEvents} from 'node:readline';
// Local terminal only: no frontend, key file, environment variable or echo.
export function hiddenTestKey(label,{input=process.stdin,output=process.stdout}={}){
 if(!input.isTTY||typeof input.setRawMode!=='function')throw Error('SECURE_TERMINAL_REQUIRED');
 emitKeypressEvents(input);const prior=Boolean(input.isRaw);let value='';
 return new Promise((resolve,reject)=>{
  const finish=(error)=>{input.off('keypress',key);input.setRawMode(prior);input.pause();output.write('\n');if(error){value='';reject(error);}else resolve(value);};
  const key=(character,event={})=>{
   if(event.ctrl&&event.name==='c'){finish(Error('SECRET_ENTRY_CANCELLED'));return;}
   if(event.name==='return'||event.name==='enter'){finish();return;}
   if(event.name==='backspace'){value=value.slice(0,-1);return;}
   if(event.ctrl||event.meta||!character)return;
   if(!/^[\x21-\x7e]$/.test(character)||value.length>=256){finish(Error('ASCII_TEST_KEY_REQUIRED'));return;}
   value+=character; // intentionally print neither characters nor mask length
  };
  input.on('keypress',key);input.setRawMode(true);output.write(label);input.resume();
 });
}
