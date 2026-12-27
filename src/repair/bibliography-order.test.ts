import {expect,test} from 'vitest';
import {localBibliographyOrder} from './bibliography-order';
const e=(i:number,key:string,rawText=key)=>({id:String(i),paragraphIndices:[i],rawText,sortKey:key});
test('redoslijed po hrvatskoj abecedi uz očuvanje zasebnih skupina',()=>{
  const entries=[e(1,'šime'),e(2,'sara'),e(4,'barić'),e(5,'ana')];
  expect(localBibliographyOrder(entries)).toEqual(['2','1','5','4']);
  expect(entries.map(x=>x.id)).toEqual(['1','2','4','5']);
});
test('ne prebacuje izvore preko nejasnog zapisa i ručne numeracije',()=>{
  for(const barrier of [e(2,''),e(2,'a','[Dopuniti]'),e(2,'a','2. Ana'),{...e(2,'a'),paragraphIndices:[2,3]}])
    expect(localBibliographyOrder([e(1,'z'),barrier,e(3,'a')])).toEqual(['1','2','3']);
});
