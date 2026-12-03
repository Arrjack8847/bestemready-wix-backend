import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {catalog} from "../src/backend/m1/student-progress-catalog.js";
const source="cb28edbc5949bfe88f1e221fa1925885c1c45b80",input=process.argv[2];assert.ok(input);
const {getQuizBank}=await import(pathToFileURL(resolve(input)).href);
const ids=[...catalog.learning].sort();assert.equal(ids.length,321);assert.equal(new Set(ids).size,321);
const out=resolve("src/backend/m1"),dir=resolve(out,"quiz-banks");await mkdir(dir,{recursive:true});
const groups=Array.from({length:6},()=>({}));for(const id of ids){const bank=getQuizBank(id);assert.ok(bank,id);assert.equal(bank.projectId,id);assert.equal(bank.questions.length,10);assert.equal(new Set(bank.questions.map(q=>q.id)).size,10);const level=Number(id.match(/^level-([2-6])-/)?.[1]??1);groups[level-1][id]=bank;}
assert.deepEqual(groups.map(g=>Object.keys(g).length),[60,60,51,56,51,43]);
for(let i=0;i<6;i++)await writeFile(resolve(dir,"level-"+(i+1)+".js"),"// Server-only quiz banks from "+source+"\nexport default "+JSON.stringify(groups[i])+";\n");
await writeFile(resolve(out,"quiz-bank-data.js"),"// Private server-only quiz registry. Pinned to "+source+"\n"+groups.map((_,i)=>'import l'+(i+1)+' from "./quiz-banks/level-'+(i+1)+'.js";').join("\n")+"\nexport const bankRevision="+JSON.stringify(source)+";\nconst banks={...l1,...l2,...l3,...l4,...l5,...l6};\nexport const bankCount=Object.keys(banks).length;\nexport const getQuizBank=id=>Object.hasOwn(banks,id)?banks[id]:null;\n");
console.log("Imported "+ids.length+" verified banks into six private modules; no PDFs copied.");
