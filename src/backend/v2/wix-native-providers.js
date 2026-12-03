// Wix Velo binding, never a web method.
import {secrets} from 'wix-secrets-backend.v2';
import {elevate} from 'wix-auth';
import {prepareNativeProviders} from './wix-native-providers-core.js';
const getSecretValue=elevate(secrets.getSecretValue);
export async function prepareWixProviders(options){return prepareNativeProviders({...options,getSecretValue});}
