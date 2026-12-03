import {reconcile} from './release-reconciliation-core.mjs';
import {appendFileSync} from 'node:fs';
const result=await reconcile({request:fetch,githubToken:process.env.GH_TOKEN,repo:process.env.GITHUB_REPOSITORY,ref:process.env.GITHUB_REF});
console.log(JSON.stringify(result));
appendFileSync(process.env.GITHUB_STEP_SUMMARY,'Read-only release reconciliation: '+JSON.stringify(result)+'\n');
