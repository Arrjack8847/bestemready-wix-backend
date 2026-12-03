import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync('wix.config.json','utf8'));
assert.equal(process.env.GITHUB_REPOSITORY,'Arrjack8847/bestemready-wix-backend');
assert.equal(process.env.GITHUB_REF,'refs/heads/integration/v2-cloud-backend');
assert.match(process.env.GITHUB_SHA??'',/^[a-f0-9]{40}$/);
assert.equal(config.siteId,'09d613aa-3a95-42ff-9ee3-2aa0c706c447');
assert.equal(config.uiVersion,'7');
assert.notEqual(config.siteId,'a329295b-02db-4a70-ad6e-e5490c7d755d');
