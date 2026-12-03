// Wix Velo binding, never a web method.
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {prepareNativeProviders} from './wix-native-providers-core.js';
import {createWixEmailBudget} from './wix-email-budget.js';
const getSecretValue=elevate(secrets.getSecretValue);
export async function prepareWixProviders(options){
 const budget=createWixEmailBudget({runtime:options?.runtime});
 // Native entrypoint cannot accept a caller-selected budget or secrets resolver.
 return prepareNativeProviders({...options,getSecretValue,reserveEmail:(_request,email)=>budget.reserve(email)});
}
