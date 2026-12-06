// OFFLINE ONLY. No Site requests, production credentials, D1 or cloud storage.
// The owner supplies a fresh 32-byte key from independent secure key custody.
// This module never creates, stores, prints, or transmits that key.
import {createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {constants,openSync,closeSync,writeFileSync,readFileSync,fstatSync,lstatSync,mkdirSync,fsyncSync} from 'node:fs';
import {join} from 'node:path';
import {canonical,sha256} from '../lib/market-export-format.ts';

const FORMAT='stock-lens-private-backup-aes256gcm-v1';
const MAX_PLAINTEXT=262144,MAX_ENVELOPE=360000;
const allowedName=/^(?:start|complete|manifest|\d{6})\.json$/;
const aadFor=(name,exportId)=>canonical({format:FORMAT,objectName:name,exportId});
function validate(name,key,exportId) {
  if(!allowedName.test(name)||!Buffer.isBuffer(key)||key.length!==32||!/^[-a-zA-Z0-9]{16,80}$/.test(exportId))throw Error('BACKUP_PARAMETERS_INVALID');
}
export async function encryptBackupObject(value,key,{name,exportId}) {
  validate(name,key,exportId);
  const plain=Buffer.from(canonical(value),'utf8');
  if(plain.length>MAX_PLAINTEXT)throw Error('BACKUP_OBJECT_LIMIT');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(aadFor(name,exportId)));
  const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);
  return {format:FORMAT,objectName:name,exportId,algorithm:'AES-256-GCM',iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64'),plaintextBytes:plain.length,plaintextSha256:await sha256(plain.toString('utf8'))};
}
export async function decryptBackupObject(envelope,key,{name,exportId}) {
  validate(name,key,exportId);
  if(envelope?.format!==FORMAT||envelope.objectName!==name||envelope.exportId!==exportId||envelope.algorithm!=='AES-256-GCM'||!Number.isSafeInteger(envelope.plaintextBytes)||envelope.plaintextBytes<0||envelope.plaintextBytes>MAX_PLAINTEXT||!/^[a-f0-9]{64}$/.test(envelope.plaintextSha256)||typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>Math.ceil(MAX_PLAINTEXT/3)*4)throw Error('BACKUP_ENVELOPE_INVALID');
  const iv=Buffer.from(envelope.iv||'','base64'),tag=Buffer.from(envelope.tag||'','base64'),body=Buffer.from(envelope.ciphertext,'base64');
  if(iv.length!==12||tag.length!==16)throw Error('BACKUP_ENVELOPE_INVALID');
  const decipher=createDecipheriv('aes-256-gcm',key,iv);
  decipher.setAAD(Buffer.from(aadFor(name,exportId)));decipher.setAuthTag(tag);
  let plain;
  try{plain=Buffer.concat([decipher.update(body),decipher.final()]);}catch{throw Error('BACKUP_AUTHENTICATION_FAILED');}
  const text=new TextDecoder('utf-8',{fatal:true}).decode(plain),actual=await sha256(text);
  if(plain.length!==envelope.plaintextBytes||!timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(envelope.plaintextSha256,'hex')))throw Error('BACKUP_CHECKSUM_FAILED');
  const value=JSON.parse(text);
  if(canonical(value)!==text)throw Error('BACKUP_SERIALIZATION_INVALID');
  return value;
}

export function privateBackupStore(directory,key,exportId) {
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error('BACKUP_KEY_INVALID');
  try{mkdirSync(directory,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  const folder=lstatSync(directory);
  if(!folder.isDirectory()||folder.isSymbolicLink()||(folder.mode&0o077)!==0||folder.uid!==process.getuid())throw Error('BACKUP_STORAGE_NOT_PRIVATE');
  const path=name=>{if(!allowedName.test(name))throw Error('BACKUP_OBJECT_NAME_INVALID');return join(directory,name+'.encrypted');};
  return {
    async put(name,value) {
      const envelope=await encryptBackupObject(value,key,{name,exportId}),text=canonical(envelope);
      if(Buffer.byteLength(text)>MAX_ENVELOPE)throw Error('BACKUP_OBJECT_LIMIT');
      // Never overwrite an existing object or follow a symlink.
      const fd=openSync(path(name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      try{writeFileSync(fd,text);fsyncSync(fd);}finally{closeSync(fd);}
      const parent=openSync(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
      try{fsyncSync(parent);}finally{closeSync(parent);}
      return {name,ciphertextBytes:Buffer.byteLength(text),ciphertextSha256:await sha256(text),plaintextBytes:envelope.plaintextBytes,plaintextSha256:envelope.plaintextSha256};
    },
    async get(name,receipt) {
      const fd=openSync(path(name),constants.O_RDONLY|constants.O_NOFOLLOW);
      try {
        const stat=fstatSync(fd);
        if(!stat.isFile()||(stat.mode&0o077)!==0||stat.uid!==process.getuid()||stat.size>MAX_ENVELOPE)throw Error('BACKUP_FILE_NOT_PRIVATE');
        const text=readFileSync(fd,'utf8');
        if(receipt&&(receipt.name!==name||receipt.ciphertextBytes!==Buffer.byteLength(text)||receipt.ciphertextSha256!==await sha256(text)))throw Error('BACKUP_CIPHERTEXT_CHECKSUM_FAILED');
        return await decryptBackupObject(JSON.parse(text),key,{name,exportId});
      }finally{closeSync(fd);}
    },
  };
}
