export const VERSION='citationdesk.v1.1';
export const canonical=v=>{const sort=x=>Array.isArray(x)?x.map(sort):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sort(x[k])])):x;return JSON.stringify(sort(v)).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))};
export async function sha(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
export function checkFinal(tx,hash,owner,address){
  if(tx.statusName!=='FINALIZED'||tx.lifecycle?.state!=='finalized'||tx.lifecycle?.outcome!=='accepted'||tx.txExecutionResultName!=='FINISHED_WITH_RETURN')throw Error('Execution has not finalized successfully.');
  if((tx.hash||tx.txId)?.toLowerCase()!==hash.toLowerCase()||(tx.from_address||tx.sender)?.toLowerCase()!==owner.toLowerCase()||(tx.to_address||tx.recipient)?.toLowerCase()!==address.toLowerCase())throw Error('Transaction identity mismatch.');
  let leaders=tx.consensus_data?.leader_receipt?.filter(x=>x.mode==='leader')||[];
  if(tx.last_leader)leaders=leaders.filter(x=>x.node_config.address.toLowerCase()===tx.last_leader.toLowerCase());
  if(leaders.length!==1||leaders[0].execution_result!=='SUCCESS')throw Error('Successful leader receipt missing.');
  const result=leaders[0].result;
  if(result?.status==='return')return Uint8Array.from(result.payload.raw);
  const bytes=Uint8Array.from(atob(result),c=>c.charCodeAt(0));
  if(bytes[0]!==0)throw Error('Execution returned an error.');
  return bytes.slice(1);
}
export async function checkRecord(record,kind,id,expected={}){
  if(!record||record.id!==id)throw Error('Final record ID mismatch.');
  const copy={...record};delete copy.id;
  const computed=kind==='document'?'cdv_'+await sha(canonical(record.statement)):(kind==='review'?'cdr_':'cdp_')+await sha(canonical(copy));
  if(computed!==id)throw Error('Final record commitment mismatch.');
  if(expected.versionId&&record.version_id!==expected.versionId)throw Error('Wrong document version.');
  if(expected.reviewId&&record.review_id!==expected.reviewId)throw Error('Wrong citation review.');
  if(expected.statementHash&&record.statement_hash!==expected.statementHash)throw Error('Wrong document commitment.');
  return record;
}
export function adapterFactory({createClient,chain,finalState,decode}){
  return class CitationClient{
    constructor(address,provider){if(!/^0x[\da-f]{40}$/i.test(address))throw Error('Select a deployed contract.');this.address=address;this.provider=provider;this.reader=createClient({chain})}
    async read(name,args=[]){return this.reader.readContract({address:this.address,functionName:name,args,transactionHashVariant:finalState})}
    async identity(){if(await this.read('get_version')!==VERSION)throw Error('Selected contract is not CitationDesk v1.');}
    async connect(){if(!this.provider)throw Error('No browser wallet found.');this.account=(await this.provider.request({method:'eth_requestAccounts'}))?.[0];if(!this.account)throw Error('No account selected.');await this.checkWallet();this.writer=createClient({chain,provider:this.provider,account:this.account});return this.account}
    async checkWallet(){if(Number(BigInt(await this.provider.request({method:'eth_chainId'})))!==chain.id)throw Error('Select GenLayer Studionet (61999) in your wallet.');const accounts=await this.provider.request({method:'eth_accounts'});if(accounts?.[0]?.toLowerCase()!==this.account?.toLowerCase())throw Error('Account changed. Reconnect.');await this.identity()}
    async prepare(method,args){await this.checkWallet();const call={address:this.address,functionName:method,args,value:0n};const fee=await this.writer.estimateTransactionFeesForWrite(call);return{call,fees:{distribution:fee.distribution,feeValue:fee.feeValue}}}
    async send(prepared,onHash){await this.checkWallet();const hash=await this.writer.writeContract({...prepared.call,fees:prepared.fees});onHash(hash);return this.finish(hash)}
    async finish(hash){if(!this.account)throw Error('Connect the original signing account first.');const tx=await this.reader.waitForTransactionReceipt({hash,waitUntil:'finalized',fullTransaction:true});return{hash,id:decode(checkFinal(tx,hash,this.account,this.address))}}
  }
}
