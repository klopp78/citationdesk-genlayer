import test from 'node:test';
import assert from 'node:assert/strict';
import {canonical,sha,checkFinal,checkRecord,adapterFactory} from '../docs/client-core.js';
const owner='0x'+'1'.repeat(40), address='0x'+'2'.repeat(40), hash='0x'+'3'.repeat(64);
const final=()=>({hash,from_address:owner,to_address:address,statusName:'FINALIZED',lifecycle:{state:'finalized',outcome:'accepted'},txExecutionResultName:'FINISHED_WITH_RETURN',consensus_data:{leader_receipt:[{mode:'leader',execution_result:'SUCCESS',result:{status:'return',payload:{raw:[1,2,3]}}}]}});
test('canonical ASCII encoding matches Python sorted compact JSON',()=>assert.equal(canonical({z:'中',a:[{b:2,a:1}]}),'{"a":[{"a":1,"b":2}],"z":"\\u4e2d"}'));
test('Python canonical encoding also escapes DEL',()=>assert.equal(canonical({text:'\x7f'}),'{"text":"\\u007f"}'));
test('finalized successful identity-bound receipt',()=>assert.deepEqual([...checkFinal(final(),hash,owner,address)],[1,2,3]));
for(const [field,value] of [['statusName','ACCEPTED'],['txExecutionResultName','CONTRACT_ERROR'],['hash','0xwrong'],['from_address',address],['to_address',owner]])test('reject '+field,()=>{const tx=final();tx[field]=value;assert.throws(()=>checkFinal(tx,hash,owner,address))});
test('lifecycle failure rejected',()=>{const tx=final();tx.lifecycle.outcome='rejected';assert.throws(()=>checkFinal(tx,hash,owner,address))});
test('missing successful leader rejected',()=>{const tx=final();tx.consensus_data.leader_receipt=[];assert.throws(()=>checkFinal(tx,hash,owner,address))});
test('document readback bound to full statement',async()=>{const statement={body:'Technical memo',owner};const id='cdv_'+await sha(canonical(statement));await checkRecord({id,statement},'document',id);await assert.rejects(checkRecord({id,statement:{...statement,body:'Changed'}},'document',id))});
test('review and release bind returned IDs and exact version',async()=>{for(const kind of ['review','release']){const payload={version_id:'v1',review_id:'r1',statement_hash:'abc'};const id=(kind==='review'?'cdr_':'cdp_')+await sha(canonical(payload));await checkRecord({id,...payload},kind,id,{versionId:'v1'});await assert.rejects(checkRecord({id,...payload},kind,id,{versionId:'v2'}))}});
function adapter({chainId='0xf22f',accounts=[owner],version='citationdesk.v1.1',tx=final()}={}){let sent=0;const client={readContract:async()=>version,estimateTransactionFeesForWrite:async()=>({distribution:{},feeValue:9n}),writeContract:async()=>{sent++;return hash},waitForTransactionReceipt:async()=>tx};const provider={request:async({method})=>method==='eth_chainId'?chainId:accounts};const C=adapterFactory({createClient:()=>client,chain:{id:61999},finalState:'LATEST_FINAL',decode:()=> 'returned-id'});return{c:new C(address,provider),sent:()=>sent}}
test('writes estimate fees, transfer zero value and return finalized ID',async()=>{const {c,sent}=adapter();await c.connect();const p=await c.prepare('register_document',['exact']);assert.equal(p.call.value,0n);let notified;assert.equal((await c.send(p,h=>notified=h)).id,'returned-id');assert.equal(notified,hash);assert.equal(sent(),1)});
test('wrong chain blocks writes',async()=>{const {c,sent}=adapter({chainId:'0x1'});await assert.rejects(c.connect());assert.equal(sent(),0)});
test('wrong contract version blocks writes',async()=>{const {c,sent}=adapter({version:'other'});await assert.rejects(c.connect());assert.equal(sent(),0)});
test('accepted is not finalized success',async()=>{const tx=final();tx.statusName='ACCEPTED';const {c}=adapter({tx});await c.connect();await assert.rejects(c.finish(hash))});
