import { crc32 } from './archive.mjs';
import { NekoError,safeRelative,pathKey,sha256 } from './files.mjs';
export function makeBundle(files){
  const local=[],central=[],seen=new Map();let offset=0,count=0,total=0;
  for(const input of files){
    const p=safeRelative(input.path),key=pathKey(p),data=Buffer.from(input.data);
    if(seen.has(key)){if(seen.get(key)!==sha256(data))throw new NekoError(`Несовместимые версии файла зависимости: ${p}`,'DEPENDENCIES');continue;}
    seen.set(key,sha256(data));total+=data.length;if(total>128*1024*1024||++count>5000)throw new NekoError('Набор зависимостей превышает лимит пакета.');
    const name=Buffer.from(p),header=Buffer.alloc(30),dir=Buffer.alloc(46),crc=crc32(data);
    header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt32LE(crc,14);header.writeUInt32LE(data.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(name.length,26);
    dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x800,8);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(data.length,24);dir.writeUInt16LE(name.length,28);dir.writeUInt32LE(offset,42);
    local.push(header,name,data);central.push(dir,name);offset+=30+name.length+data.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}
