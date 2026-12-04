import { createClient,abi } from 'https://esm.sh/genlayer-js@2.0.0?bundle';
import { studionet } from 'https://esm.sh/genlayer-js@2.0.0/chains?bundle';
import { TransactionHashVariant } from 'https://esm.sh/genlayer-js@2.0.0/types?bundle';
import { adapterFactory } from './client-core.js';
export const CitationClient=adapterFactory({createClient,chain:studionet,finalState:TransactionHashVariant.LATEST_FINAL,decode:bytes=>abi.calldata.decode(bytes)});
