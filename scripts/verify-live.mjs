// Public read-only evidence verifier. No account, signer, wallet or private key input.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createClient,abi} from 'genlayer-js';
import {studionet} from 'genlayer-js/chains';
import {TransactionHashVariant} from 'genlayer-js/types';
import {canonical,sha,checkFinal,checkRecord} from '../docs/client-core.js';
const deployment=JSON.parse(await readFile(new URL('../docs/deployment.json',import.meta.url)));
const manifest=JSON.parse(await readFile(new URL('../deployments/workflow.json',import.meta.url)));
const client=createClient({chain:studionet});
const pause=()=>new Promise(r=>setTimeout(r,2400));
async function read(method,args=[]){await pause();return client.readContract({address:deployment.contract,functionName:method,args,transactionHashVariant:TransactionHashVariant.LATEST_FINAL})}
assert.equal(await read('get_version'),'citationdesk.v1.1');
const doc=await checkRecord(JSON.parse(await read('get_document',[manifest.version_id])),'document',manifest.version_id);
assert.equal(doc.statement.contract,deployment.contract.toLowerCase());
assert(doc.review_id&&doc.release_id,'Complete a genuine review and publication before claiming success');
const review=await checkRecord(JSON.parse(await read('get_review',[doc.review_id])),'review',doc.review_id,{versionId:doc.id,statementHash:await sha(canonical(doc.statement))});
assert.equal(review.assessment.publishable,true);
assert.equal(review.assessment.statement_hash,review.statement_hash);
assert.equal(review.assessment.findings.length,doc.statement.citations.length);
for(const [index,f] of review.assessment.findings.entries()){
  const citation=doc.statement.citations[index];
  assert.equal(f.index,index);assert.equal(f.citation_hash,await sha(canonical(citation)));
  assert.equal(f.relation,'supported');assert.equal(f.source.state,'ok');assert.equal(f.source.status,200);
  assert.equal(f.source.hash,await sha(f.source.body));assert.equal(f.source.hash,citation.source_sha256);
  assert(f.source.body.includes(citation.quote));assert.equal(f.support_quote,citation.quote);
}
const release=await checkRecord(JSON.parse(await read('get_release',[doc.release_id])),'release',doc.release_id,{versionId:doc.id,reviewId:review.id,statementHash:review.statement_hash});
assert.equal(release.assessment_hash,await sha(canonical(review)));
assert(release.published_at<review.valid_until);
const checked=[];
for(const s of manifest.transactions){await pause();const tx=await client.waitForTransactionReceipt({hash:s.hash,waitUntil:'finalized',fullTransaction:true,retries:2,interval:2500});const result=abi.calldata.decode(checkFinal(tx,s.hash,doc.statement.owner,deployment.contract));assert.equal(result,s.method==='assess_document'?review.id:s.method==='publish_document'?release.id:doc.id);checked.push({...s,returned_id:result,status:'FINALIZED',execution:'SUCCESS'});console.log(s.method+': finalized identity and exact returned record verified')}
assert(manifest.transactions.some(t=>t.method==='register_document'));
assert(manifest.transactions.some(t=>t.method==='assess_document'));
assert(manifest.transactions.some(t=>t.method==='publish_document'));
await writeFile(new URL('../deployments/live-proof.json',import.meta.url),JSON.stringify({checked_at:new Date().toISOString(),synthetic:true,contract:deployment.contract,chain_id:studionet.id,transactions:checked,document:doc,review,release},null,2)+'\n');
console.log('CitationDesk complete workflow verified with the official SDK; no signing performed.');
