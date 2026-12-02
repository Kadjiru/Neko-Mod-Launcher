import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CredentialVault } from '../src/credentials.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'neko-dpapi-'));
try{
  const helper=path.join(path.resolve(process.argv[2]),'Neko.Secrets.exe'),vault=new CredentialVault(root,helper);
  await vault.save('nexus','Neko-Credential-Roundtrip-Only');
  assert.equal(await vault.get('nexus'),'Neko-Credential-Roundtrip-Only');
  assert.ok(!(await fs.readFile(vault.file,'utf8')).includes('Neko-Credential-Roundtrip-Only'));
  console.log('PASS: real Windows DPAPI helper encrypts, persists and decrypts credentials without plaintext on disk.');
}finally{await fs.rm(root,{recursive:true,force:true});}
