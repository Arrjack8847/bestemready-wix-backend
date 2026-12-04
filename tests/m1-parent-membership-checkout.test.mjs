import {readInitialMembership} from "../src/backend/m1/membership-status.js";
import {initialMembershipEnd} from "../src/backend/m1/initial-membership.js";
import {createStudentAuthCrypto} from "../src/backend/m1/student-auth/crypto.js";
import {createNicknameIdentity} from "../src/backend/m1/student-nickname-auth.js";
import {createStudentRateLimit} from "../src/backend/m1/student-auth/rate-limit.js";
import {createSandboxPaymentLookup,validateEnrollmentPayment} from "../src/backend/m1/parent-payment-verification.js";
import {test} from "node:test";import assert from "node:assert/strict";import {createSandboxMembershipRequest,createSandboxCheckoutSearch,dispatchParentCheckout,CHECKOUT_TERMS} from "../src/backend/m1/parent-membership-checkout.js";import {createAuthCrypto} from "../src/backend/m1/parent-auth/secure-auth-transport.js";
const setup=(email="parent@example.com")=>{const rows=new Map(),clock={now:()=>1700000000000},crypto=createAuthCrypto({VERCEL_ENV:"preview",PARENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),token=crypto.sessionToken(),accountId=crypto.identityDigest("parent-preview-session",email),parentId="qa-j2-"+accountId,date=x=>({$date:new Date(x).toISOString()});const db={get:async(c,id)=>structuredClone(rows.get(c+"/"+id)??null),insert:async(c,id,row)=>{const k=c+"/"+id;if(rows.has(k))return false;rows.set(k,structuredClone(row));return true;},replaceIfVersion:async(c,id,v,row)=>{const k=c+"/"+id;if(rows.get(k)?.stateVersion!==v)return false;rows.set(k,structuredClone(row));return true;}};rows.set("AuthSessions/"+crypto.sessionDigest(token),{sessionDigest:crypto.sessionDigest(token),accountId,accountType:"parent-test",createdAt:date(clock.now()),expiresAt:date(clock.now()+43200000),revokedAt:null,stateVersion:crypto.newVersion()});rows.set("Parents/"+parentId,{parentId,email:parentId+"@example.invalid",emailVerified:true,accountStatus:"preview-test"});rows.set("PrivacyConsents/"+parentId+"-consent",{parentId,noticeVersion:"preview-fictional-v1",acceptedAt:date(clock.now())});return {db,rows,clock,crypto,token,parentId};};
const input={action:"parent-checkout-create",accepted:true,termsVersion:CHECKOUT_TERMS},url="https://securecheckout.sandbox.hit-pay.com/payment-request/test/checkout";
test("P5 fixed RM360 provider request only to sandbox, no automatic activation",async()=>{let calls=0;const ref="p5-"+"a".repeat(32);const p=createSandboxMembershipRequest({apiKey:"test",request:async(u,o)=>{calls++;assert.equal(u,"https://api.sandbox.hit-pay.com/v1/payment-requests");assert.equal(o.method,"POST");assert.equal(o.redirect,"error");assert.equal(o.headers["Content-Type"],"application/x-www-form-urlencoded");assert.equal(o.headers["X-BUSINESS-API-KEY"],"test");assert.equal(o.headers["X-Requested-With"],"XMLHttpRequest");const b=Object.fromEntries(new URLSearchParams(o.body));assert.equal(b.amount,"360.00");assert.equal(b.send_email,"false");assert.equal(b.send_sms,"false");assert.equal(b.expires_after,"30 mins");assert.equal(b.webhook,undefined);assert.equal(b.currency,"MYR");assert.equal(b.reference_number,ref);assert.equal(b.allow_repeated_payments,"false");assert.equal(b.email,undefined);return new Response(JSON.stringify({id:"test-1",url,reference_number:ref,amount:"360.00",currency:"myr",status:"pending"}));}});assert.deepEqual(await p(ref),{providerId:"test-1",checkoutUrl:url});assert.equal(calls,1);});
test("P5 requires verified consent, prevents duplicate provider dispatch and returns only pending",async()=>{const f=setup();let calls=0;const providerFor=async()=>async()=>{calls++;return {providerId:"test-1",checkoutUrl:url};};assert.equal((await dispatchParentCheckout({...f,token:"",input,providerFor})).http,401);assert.equal((await dispatchParentCheckout({...f,input:{...input,amount:1},providerFor})).http,400);const result=await Promise.all([dispatchParentCheckout({...f,input,providerFor}),dispatchParentCheckout({...f,input,providerFor})]);assert.ok(result.some(x=>x.body.status==="PAYMENT_PENDING"));assert.equal(calls,1);assert.equal((await dispatchParentCheckout({...f,input:{action:"parent-checkout-status"},providerFor})).body.status,"PAYMENT_PENDING");assert.equal((await dispatchParentCheckout({...f,input,providerFor})).body.status,"PAYMENT_PENDING");assert.equal(calls,1);assert.equal([...f.rows.keys()].some(k=>k.startsWith("Membership")||k.startsWith("Children/")),false);f.rows.delete("PrivacyConsents/"+f.parentId+"-consent");assert.equal((await dispatchParentCheckout({...f,input,providerFor})).http,401);});
test("P5 uncertain provider response cannot be retried or treated as paid",async()=>{const f=setup();let calls=0;const providerFor=async()=>async()=>{calls++;throw Error("uncertain");};for(let i=0;i<2;i++)assert.equal((await dispatchParentCheckout({...f,input,providerFor})).body.status,"RECONCILIATION_REQUIRED");assert.equal(calls,1);});

const merchant="merchant-test",verification={action:"parent-payment-verify"};
const evidence=(ref,patch={})=>({merchant,provider:{id:"test-1",business_id:merchant,reference_number:ref,amount:"360.00",currency:"myr",status:"completed",payments:[{id:"payment-1",amount:"360.00",currency:"myr",status:"succeeded",refunded_amount:"0.00"}],...patch}});
test("P6 checks authenticated sandbox GET and exact payment evidence",async()=>{const r="p5-"+"a".repeat(32);const lookup=createSandboxPaymentLookup({apiKey:"test",merchant,request:async(u,o)=>{assert.equal(u,"https://api.sandbox.hit-pay.com/v1/payment-requests/test-1");assert.equal(o.method,"GET");assert.equal(o.headers["X-BUSINESS-API-KEY"],"test");return new Response(JSON.stringify(evidence(r).provider));}});const reservation={providerId:"test-1",reference:r};assert.deepEqual(validateEnrollmentPayment(reservation,await lookup("test-1")),{ok:true,paymentId:"payment-1"});for(const patch of [{business_id:"wrong"},{business_id:null},{amount:"1"},{currency:"SGD"},{reference_number:"wrong"},{status:"failed"},{payments:[]},{payments:[{id:"payment-1",status:"succeeded",amount:360,currency:"MYR",refunded_amount:1}]},{payments:[{id:"payment-1",status:"succeeded",amount:360,currency:"MYR"}]}])assert.equal(validateEnrollmentPayment(reservation,evidence(r,patch)).ok,false);});
test("P6 verifies only owned enrollment, persists one evidence binding, rechecks provider and never activates membership",async()=>{const f=setup();let ref,calls=0;const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};let patch={status:"pending",payments:[]};const lookupFor=async()=>async id=>{assert.equal(id,"test-1");calls++;return evidence(ref,patch);};await dispatchParentCheckout({...f,input,providerFor});assert.equal((await dispatchParentCheckout({...f,token:"",input:verification,lookupFor})).http,401);assert.equal(calls,0);assert.equal((await dispatchParentCheckout({...f,input:verification,lookupFor})).body.status,"PAYMENT_PENDING");patch={};const result=await Promise.all([dispatchParentCheckout({...f,input:verification,lookupFor}),dispatchParentCheckout({...f,input:verification,lookupFor})]);assert.ok(result.every(r=>r.body.status==="PAYMENT_VERIFIED"));const records=[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/")).map(([,v])=>JSON.parse(v.stateJson));assert.equal(records.length,2);assert.equal(records.filter(x=>x.status==="verified").length,1);assert.equal(records.filter(x=>x.scope==="m1-p6-payment-binding").length,1);assert.equal([...f.rows.keys()].some(k=>k.startsWith("Membership")||k.startsWith("Children/")),false);patch={payments:[{id:"payment-1",amount:360,currency:"MYR",status:"partially_refunded",refunded_amount:20}]};assert.equal((await dispatchParentCheckout({...f,input:{action:"parent-checkout-status"},lookupFor})).body.status,"PAYMENT_REVIEW_REQUIRED");assert.equal((await dispatchParentCheckout({...f,input:verification,lookupFor:async()=>{throw Error("offline");}})).body.status,"PAYMENT_LOOKUP_UNAVAILABLE");});

test("P7 requires live settlement evidence and binds exactly one child to payment across retries",async()=>{const f=setup();let ref;const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};let patch={status:"pending",payments:[]};const lookupFor=async()=>async()=>evidence(ref,patch);const details={action:"parent-student-details",name:"Test Student",birthYear:2015};await dispatchParentCheckout({...f,input,providerFor});assert.equal((await dispatchParentCheckout({...f,input:details,lookupFor})).body.status,"PAYMENT_PENDING");assert.equal([...f.rows.keys()].some(k=>k.startsWith("Children/")),false);patch={};const results=await Promise.all([dispatchParentCheckout({...f,input:details,lookupFor}),dispatchParentCheckout({...f,input:details,lookupFor})]);assert.ok(results.every(r=>r.body.status==="STUDENT_DETAILS_SAVED"));assert.deepEqual(results[0].body.student,results[1].body.student);assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,1);assert.equal((await dispatchParentCheckout({...f,input:{...details,name:"Other Student"},lookupFor})).body.status,"STUDENT_DETAILS_CONFLICT");assert.equal((await dispatchParentCheckout({...f,input:{...details,parentId:"forged"},lookupFor})).http,400);assert.equal((await dispatchParentCheckout({...f,token:"",input:details,lookupFor})).http,401);patch={payments:[{id:"payment-1",status:"succeeded",amount:360,currency:"MYR",refunded_amount:10}]};assert.equal((await dispatchParentCheckout({...f,input:details,lookupFor})).body.status,"PAYMENT_REVIEW_REQUIRED");});

test("P8 uses P7 identity for existing nickname login and prevents second nickname or PIN overwrite",async()=>{const f=setup();let reference;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});const studentCryptoFor=async()=>sc;const enroll={action:"parent-student-enroll",nickname:"PaidStudent",pin:"394827",confirmPin:"394827"};await dispatchParentCheckout({...f,input,providerFor});assert.equal((await dispatchParentCheckout({...f,input:enroll,lookupFor,studentCryptoFor})).body.status,"STUDENT_DETAILS_REQUIRED");const d=await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});assert.equal(d.body.status,"STUDENT_DETAILS_SAVED");assert.equal((await dispatchParentCheckout({...f,token:"",input:enroll,lookupFor,studentCryptoFor})).http,401);assert.equal((await dispatchParentCheckout({...f,input:{...enroll,pin:"123456",confirmPin:"123456"},lookupFor,studentCryptoFor})).body.status,"WEAK_PIN");const a=await dispatchParentCheckout({...f,input:enroll,lookupFor,studentCryptoFor});assert.deepEqual(a.body,{ok:true,status:"STUDENT_ENROLLED",student:{id:d.body.student.id,nickname:"PaidStudent"}});assert.deepEqual((await dispatchParentCheckout({...f,input:enroll,lookupFor,studentCryptoFor})).body,a.body);assert.equal((await dispatchParentCheckout({...f,input:{...enroll,nickname:"AnotherStudent"},lookupFor,studentCryptoFor})).body.status,"STUDENT_ALREADY_ENROLLED");assert.equal((await dispatchParentCheckout({...f,input:{...enroll,pin:"483927",confirmPin:"483927"},lookupFor,studentCryptoFor})).body.status,"STUDENT_ALREADY_ENROLLED");const auth=createNicknameIdentity({db:f.db,crypto:sc,clock:f.clock,rate:createStudentRateLimit({db:f.db,crypto:sc,clock:f.clock}),membershipCryptoFor:async()=>f.crypto});const login=await auth.dispatch({action:"nickname-login",nickname:"PaidStudent",pin:"394827"});assert.equal(login.http,200);assert.equal(login.body.student.id,d.body.student.id);assert.equal((await auth.dispatch({action:"nickname-course-select",course:"robot"},login.body.studentToken)).body.status,"LEARNING_SESSION_REQUIRED");assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentAccounts/")).length,1);const memberships=[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/membership-m1-"));assert.equal(memberships.length,1);const m=JSON.parse(memberships[0][1].stateJson);assert.equal(m.studentId,d.body.student.id);assert.equal(m.status,"active");assert.equal(m.environment,"sandbox");assert.equal(m.expiresAt,initialMembershipEnd(m.activatedAt));assert.equal(m.paymentId,"payment-1");});

test("M1 calendar month expiry clamps Malaysia month-end",()=>{assert.equal(new Date(initialMembershipEnd(Date.parse("2026-01-31T03:00:00Z"))).toISOString(),"2026-02-28T03:00:00.000Z");assert.equal(new Date(initialMembershipEnd(Date.parse("2028-01-31T20:00:00Z"))).toISOString(),"2028-02-29T20:00:00.000Z");});
test("M1 no grant before P8 and replay never resets dates, even after time passes",async()=>{const f=setup();let now=f.clock.now(),reference;f.clock.now=()=>now;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),studentCryptoFor=async()=>sc;const enroll={action:"parent-student-enroll",nickname:"MembershipStudent",pin:"394827",confirmPin:"394827"};await dispatchParentCheckout({...f,input,providerFor});await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});const grants=()=>[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/membership-m1-"));assert.equal(grants().length,0);const r=await dispatchParentCheckout({...f,input:enroll,lookupFor,studentCryptoFor});assert.equal(r.body.status,"STUDENT_ENROLLED");const first=grants();assert.equal(first.length,1);now+=1000;assert.equal((await dispatchParentCheckout({...f,input:enroll,lookupFor,studentCryptoFor})).body.status,"STUDENT_ENROLLED");assert.deepEqual(grants(),first);});

test("M2 authoritative expiry projection preserves the original grant and isolates student accounts",async()=>{const f=setup();let now=f.clock.now(),reference;f.clock.now=()=>now;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});await dispatchParentCheckout({...f,input,providerFor});await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});const r=await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"DateStudent",pin:"394827",confirmPin:"394827"},lookupFor,studentCryptoFor:async()=>sc});assert.equal(r.body.status,"STUDENT_ENROLLED");const auth=createNicknameIdentity({db:f.db,crypto:sc,clock:f.clock,rate:createStudentRateLimit({db:f.db,crypto:sc,clock:f.clock}),membershipCryptoFor:async()=>f.crypto});const action={action:"nickname-membership-status"};assert.equal((await auth.dispatch(action)).http,401);const login=await auth.dispatch({action:"nickname-login",nickname:"DateStudent",pin:"394827"});assert.equal(login.http,200);const first=await auth.dispatch(action,login.body.studentToken);assert.equal(first.http,200);const m=first.body.membership;assert.equal(m.status,"active");assert.equal(m.activatedAt,now);assert.equal(m.expiresAt,initialMembershipEnd(now));assert.equal(m.observedAt,now);assert.equal(m.remainingDays,Math.ceil((m.expiresAt-now)/86400000));assert.equal((await auth.dispatch({...action,studentId:"qa-j2-"+"f".repeat(64)},login.body.studentToken)).http,400);const grant=[...f.rows].find(([k])=>k.startsWith("SandboxBillingState/membership-m1-"));const record=JSON.parse(grant[1].stateJson);const params={db:f.db,crypto:f.crypto,clock:f.clock,studentId:record.studentId,accountId:record.accountId};now=m.expiresAt-1;assert.equal((await readInitialMembership(params)).remainingDays,1);now=m.expiresAt;const expired=await readInitialMembership(params);assert.equal(expired.status,"expired");assert.equal(expired.remainingDays,0);assert.equal(expired.expiresAt,m.expiresAt);assert.deepEqual(f.rows.get(grant[0]),grant[1]);assert.equal((await readInitialMembership({...params,studentId:"qa-j2-"+"f".repeat(64)})).status,"not_enrolled");await assert.rejects(()=>readInitialMembership({...params,accountId:"s1-"+"f".repeat(64)}));const next=await auth.dispatch({action:"nickname-login",nickname:"DateStudent",pin:"394827"});assert.equal(next.http,200);assert.equal((await auth.dispatch(action,next.body.studentToken)).body.membership.status,"expired");const binding=[...f.rows.keys()].find(k=>k.startsWith("SandboxBillingState/p6-"));f.rows.delete(binding);assert.equal((await auth.dispatch(action,next.body.studentToken)).http,503);});

test("M4 renewal preserves remaining days, deduplicates payment, and late renewal starts at verified time",async()=>{const f=setup();let now=f.clock.now(),reference;f.clock.now=()=>now;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});await dispatchParentCheckout({...f,input,providerFor});await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});const a=await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"RenewStudent",pin:"394827",confirmPin:"394827"},lookupFor,studentCryptoFor:async()=>sc});assert.equal(a.body.status,"STUDENT_ENROLLED");const initial=JSON.parse([...f.rows].find(([k])=>k.startsWith("SandboxBillingState/membership-m1-"))[1].stateJson);let newRef,posts=0,payment="renew-1";const renewalProvider=async()=>async x=>{newRef=x;posts++;return {providerId:"test-1",checkoutUrl:url};};const renewalLookup=async()=>async()=>evidence(newRef,{payments:[{id:payment,status:"succeeded",amount:360,currency:"MYR",refunded_amount:0}]});const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor:renewalProvider,lookupFor:renewalLookup,...extra});const status={action:"parent-renewal-status"},verify={action:"parent-renewal-verify"};assert.equal((await call(status)).body.expiresAt,initial.expiresAt);assert.equal((await call(status,{token:""})).http,401);const create={action:"parent-renewal-create",accepted:true,expectedExpiresAt:initial.expiresAt};assert.equal((await call(create)).body.status,"RENEWAL_PENDING");assert.equal((await call(create)).body.status,"RENEWAL_PENDING");assert.equal(posts,1);payment="payment-1";assert.equal((await call(verify)).body.status,"PAYMENT_REVIEW_REQUIRED");payment="renew-1";const renewed=await call(verify);assert.equal(renewed.body.status,"RENEWAL_VERIFIED");assert.equal(renewed.body.expiresAt,initialMembershipEnd(initial.expiresAt));assert.equal((await call(verify)).body.expiresAt,renewed.body.expiresAt);assert.equal((await call(create)).body.status,"RENEWAL_REFRESH_REQUIRED");assert.equal(posts,1);now=renewed.body.expiresAt+86400000;const session=f.rows.get("AuthSessions/"+f.crypto.sessionDigest(f.token));session.createdAt={$date:new Date(now).toISOString()};session.expiresAt={$date:new Date(now+43200000).toISOString()};payment="renew-2";assert.equal((await call({...create,expectedExpiresAt:renewed.body.expiresAt})).body.status,"RENEWAL_PENDING");const late=await call(verify);assert.equal(late.body.expiresAt,initialMembershipEnd(now));assert.equal((await readInitialMembership({db:f.db,crypto:f.crypto,clock:f.clock,studentId:initial.studentId,accountId:initial.accountId})).expiresAt,late.body.expiresAt);assert.equal(posts,2);
 const before=JSON.stringify([...f.rows]);const history=await call({action:"parent-membership-history"});assert.equal(history.body.status,"MEMBERSHIP_HISTORY");assert.equal(history.body.history.entries.length,3);assert.equal(history.body.history.entries[0].kind,"initial");assert.equal(history.body.history.entries[1].startsAt,initial.expiresAt);assert.equal(history.body.history.entries[2].startsAt,now);assert.equal(history.body.history.membership.expiresAt,late.body.expiresAt);assert.equal(JSON.stringify([...f.rows]),before);assert.equal(JSON.stringify(history.body).includes("payment-1"),false);assert.equal((await call({action:"parent-membership-history",studentId:initial.studentId})).http,400);assert.equal((await call({action:"parent-membership-history"},{token:""})).http,401);
 const auth=createNicknameIdentity({db:f.db,crypto:sc,clock:f.clock,rate:createStudentRateLimit({db:f.db,crypto:sc,clock:f.clock}),membershipCryptoFor:async()=>f.crypto});const login=await auth.dispatch({action:"nickname-login",nickname:"RenewStudent",pin:"394827"});assert.equal(login.http,200);assert.deepEqual((await auth.dispatch({action:"nickname-membership-history"},login.body.studentToken)).body,history.body);assert.equal((await auth.dispatch({action:"nickname-membership-history"})).http,401);
});

test("B2 parent creates canonical Robotics booking, retries same request and permits consecutive sessions",async()=>{const f=setup();let reference;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});await dispatchParentCheckout({...f,input,providerFor});await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});const enrolled=await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"BookingStudent",pin:"394827",confirmPin:"394827"},lookupFor,studentCryptoFor:async()=>sc});assert.equal(enrolled.body.status,"STUDENT_ENROLLED");const day="2023-11-16",cmd={action:"parent-booking-create",day,hour:10,requestId:"test-booking-000001"};const call=(input,extra={})=>dispatchParentCheckout({...f,input,...extra});assert.equal((await call(cmd,{token:""})).http,401);assert.equal((await call({...cmd,studentId:enrolled.body.student.id})).http,400);const r=await call(cmd);assert.equal(r.body.status,"ALREADY_COMMITTED");assert.equal(r.body.booking.activity,"robotics");assert.deepEqual((await call(cmd)).body,r.body);assert.equal((await call({...cmd,hour:11})).body.status,"REQUEST_ID_CONFLICT");assert.equal((await call({...cmd,requestId:"test-booking-000002"})).body.status,"OVERLAPPING_BOOKING");assert.equal((await call({...cmd,hour:11,requestId:"test-booking-000003"})).http,200);const schedule=JSON.parse(f.rows.get("NizarSchedulingPreview/combined-scheduling-preview-v1").stateJson);assert.equal(schedule.bookings.length,2);assert.equal(schedule.commands.length,2);assert.ok(schedule.bookings.every(b=>b.childId===enrolled.body.student.id));const a=await call({action:"parent-booking-availability"});assert.equal(a.body.availability.days.find(d=>d.day===day).slots.find(s=>s.hour===10).remaining,4);
 const before=JSON.stringify([...f.rows]),upcoming=await call({action:"parent-booking-upcoming"});assert.equal(upcoming.body.status,"UPCOMING_BOOKINGS");assert.equal(upcoming.body.bookings.items.length,2);assert.equal(upcoming.body.bookings.usedUpcoming,2);assert.equal(upcoming.body.bookings.items[0].bookingId,r.body.booking.bookingId);assert.equal(JSON.stringify([...f.rows]),before);assert.equal((await call({action:"parent-booking-upcoming"},{token:""})).http,401);assert.equal((await call({action:"parent-booking-upcoming",studentId:enrolled.body.student.id})).http,400);
 const auth=createNicknameIdentity({db:f.db,crypto:sc,clock:f.clock,rate:createStudentRateLimit({db:f.db,crypto:sc,clock:f.clock}),membershipCryptoFor:async()=>f.crypto});const login=await auth.dispatch({action:"nickname-login",nickname:"BookingStudent",pin:"394827"});assert.equal(login.http,200);assert.deepEqual((await auth.dispatch({action:"nickname-booking-upcoming"},login.body.studentToken)).body,upcoming.body);assert.equal((await auth.dispatch({action:"nickname-booking-upcoming"})).http,401);
});

test("B5 parent cancellation dispatch uses session identity, preserves history and refreshes capacity",async()=>{const f=setup();let reference;const providerFor=async()=>async x=>{reference=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(reference);const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});await dispatchParentCheckout({...f,input,providerFor});await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor});const enrolled=await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"CancelStudent",pin:"394827",confirmPin:"394827"},lookupFor,studentCryptoFor:async()=>sc});assert.equal(enrolled.body.status,"STUDENT_ENROLLED");const call=(input,extra={})=>dispatchParentCheckout({...f,input,...extra});const day="2023-11-16";const created=await call({action:"parent-booking-create",day,hour:10,requestId:"test-booking-000001"});assert.equal(created.http,200);const upcoming=await call({action:"parent-booking-upcoming"});assert.equal(upcoming.http,200);const b=upcoming.body.bookings.items[0],cmd={action:"parent-booking-cancel",bookingId:b.bookingId,revision:b.revision,requestId:"test-cancel-000001"};assert.equal((await call(cmd,{token:""})).http,401);assert.equal((await call({...cmd,studentId:enrolled.body.student.id})).http,400);assert.equal((await call(cmd)).body.booking.bookingStatus,"cancelled");assert.equal((await call({action:"parent-booking-upcoming"})).body.bookings.items.length,0);const a=await call({action:"parent-booking-availability"});assert.equal(a.body.availability.days.find(d=>d.day===day).slots.find(s=>s.hour===10).remaining,5);});

test("B3 renewal form is restricted to the same sandbox and exact reference",async()=>{
 const ref="m4-"+"b".repeat(32);let calls=0;
 const create=createSandboxMembershipRequest({apiKey:"test",request:async(u,o)=>{
  calls++;assert.equal(u,"https://api.sandbox.hit-pay.com/v1/payment-requests");
  const b=Object.fromEntries(new URLSearchParams(o.body));
  assert.deepEqual(b,{amount:"360.00",currency:"MYR",purpose:"BE STEM READY membership renewal sandbox",reference_number:ref,allow_repeated_payments:"false",send_email:"false",send_sms:"false",expires_after:"30 mins"});
  return new Response(JSON.stringify({id:"test-1",url,reference_number:ref,amount:"360.00",currency:"MYR",status:"pending"}));
 }});
 await assert.rejects(create("wrong"));assert.equal(calls,0);
 assert.deepEqual(await create(ref),{providerId:"test-1",checkoutUrl:url});assert.equal(calls,1);
});
test("B3 ambiguous, malformed or unsafe provider responses never become bound checkouts",async()=>{
 const ref="p5-"+"c".repeat(32),valid={id:"test-1",url,reference_number:ref,amount:"360.00",currency:"MYR",status:"pending"};
 for(const response of [()=>new Response("{}",{status:422}),()=>new Response("invalid JSON"),... [{reference_number:"wrong"},{amount:"1.00"},{currency:"SGD"},{status:"completed"},{url:"https://securecheckout.hit-pay.com/payment-request/test/checkout"}].map(patch=>()=>new Response(JSON.stringify({...valid,...patch})))]){
  let calls=0;const create=createSandboxMembershipRequest({apiKey:"test",request:async()=>{calls++;return response();}});
  await assert.rejects(create(ref));assert.equal(calls,1);
 }
});

test("B4 search is sandbox GET only, exact reference, single unambiguous match",async()=>{
 const ref="p5-"+"d".repeat(32);
 for(const [payload,expected] of [[{data:[{id:"existing",reference_number:ref},{id:"partial",reference_number:ref+"x"}],last_page:1,total:2},"existing"],[{data:[]} ,null],[{data:[{id:"one",reference_number:ref},{id:"two",reference_number:ref}]},null]]){
  const search=createSandboxCheckoutSearch({apiKey:"test",request:async(u,o)=>{
   const endpoint=new URL(u);assert.equal(endpoint.origin,"https://api.sandbox.hit-pay.com");assert.equal(endpoint.pathname,"/v1/payment-requests");assert.equal(endpoint.searchParams.get("search"),ref);assert.equal(endpoint.searchParams.get("per_page"),"100");assert.equal(endpoint.searchParams.get("current_page"),"1");assert.equal(o.method,"GET");assert.equal(o.body,undefined);assert.equal(o.headers["X-BUSINESS-API-KEY"],"test");return new Response(JSON.stringify(payload));
  }});
  assert.equal(await search(ref),expected);
 }
 for(const payload of [{data:[{id:"existing",reference_number:ref}],last_page:2},{data:[{id:"existing",reference_number:ref}],total:2},{unexpected:[]}]){
  const search=createSandboxCheckoutSearch({apiKey:"test",request:async()=>new Response(JSON.stringify(payload))});
  await assert.rejects(search(ref));
 }
});
test("B4 reserved checkout can be recovered without another provider POST or premature membership grant",async()=>{
 const f=setup();let reference,creates=0,searches=0;
 const providerFor=async()=>async ref=>{reference=ref;creates++;throw Error("uncertain");};
 assert.equal((await dispatchParentCheckout({...f,input,providerFor})).body.status,"RECONCILIATION_REQUIRED");
 const recoverySearchFor=async()=>async ref=>{searches++;assert.equal(ref,reference);return "test-1";};
 const lookupFor=async()=>async id=>{assert.equal(id,"test-1");return evidence(reference,{url,allow_repeated_payments:false,status:"pending",payments:[]});};
 assert.equal((await dispatchParentCheckout({...f,input:{action:"parent-checkout-status"},providerFor,recoverySearchFor,lookupFor})).body.status,"RECONCILIATION_REQUIRED");assert.equal(searches,0);
 assert.equal((await dispatchParentCheckout({...f,input:verification,providerFor,recoverySearchFor,lookupFor})).body.status,"PAYMENT_PENDING");
 assert.equal(creates,1);assert.equal(searches,1);
 assert.equal([...f.rows.values()].filter(x=>x.stateJson&&JSON.parse(x.stateJson).status==="bound").length,1);
 assert.equal([...f.rows.keys()].some(k=>k.startsWith("Membership")||k.startsWith("Children/")),false);
});
test("B4 absent or inconsistent evidence stays reserved without automatic creation",async()=>{
 for(const mode of ["absent","wrong-merchant","wrong-reference","repeat","expired","unsafe-url"]){
  const f=setup();let reference,creates=0;
  const providerFor=async()=>async ref=>{reference=ref;creates++;throw Error("uncertain");};
  await dispatchParentCheckout({...f,input,providerFor});
  const recoverySearchFor=async()=>async()=>mode==="absent"?null:"test-1";
  const lookupFor=async()=>async()=>evidence(reference,{url,allow_repeated_payments:false,status:"pending",payments:[],...(mode==="wrong-merchant"?{business_id:"other"}:mode==="wrong-reference"?{reference_number:"wrong"}:mode==="repeat"?{allow_repeated_payments:true}:mode==="expired"?{status:"expired",payments:[{id:"uncertain-payment",status:"pending"}]}:mode==="unsafe-url"?{url:"https://example.com/payment-request/test"}:{})});
  assert.equal((await dispatchParentCheckout({...f,input:verification,providerFor,recoverySearchFor,lookupFor})).body.status,"RECONCILIATION_REQUIRED");
  assert.equal(creates,1);assert.equal([...f.rows.values()].filter(x=>x.stateJson&&JSON.parse(x.stateJson).status==="reserved").length,1);
 }
});
test("B4 completed recovery still requires verified payment evidence and durable claim",async()=>{
 const f=setup();let reference,creates=0;
 const providerFor=async()=>async ref=>{reference=ref;creates++;throw Error("uncertain");};
 await dispatchParentCheckout({...f,input,providerFor});
 const recoverySearchFor=async()=>async()=>"test-1";
 const lookupFor=async()=>async()=>evidence(reference,{url,allow_repeated_payments:false});
 assert.equal((await dispatchParentCheckout({...f,input:verification,providerFor,recoverySearchFor,lookupFor})).body.status,"PAYMENT_VERIFIED");
 assert.equal(creates,1);
 const records=[...f.rows.values()].filter(x=>x.stateJson).map(x=>JSON.parse(x.stateJson));
 assert.equal(records.filter(x=>x.scope==="m1-p6-payment-binding").length,1);
 assert.equal(records.filter(x=>x.status==="verified").length,1);
 assert.equal([...f.rows.keys()].some(k=>k.startsWith("Membership")||k.startsWith("Children/")),false);
});

test("B5: merchant proof uses the same authenticated business list and exact request, not assumed ownership",async()=>{
 const reference="p5-"+"e".repeat(32),providerId="existing-request",merchant="merchant-qa";
 const provider={id:providerId,reference_number:reference,currency:"MYR",amount:"360.00",status:"pending"};
 const reservation={reference,providerId};
 for(const mode of ["match","wrong-account","missing-list","other-id","duplicate","explicit-mismatch","partial"]){
  const calls=[];
  const lookup=createSandboxPaymentLookup({apiKey:"test",merchant,request:async(u,o)=>{
   const x=new URL(u);calls.push(x.pathname);assert.equal(x.origin,"https://api.sandbox.hit-pay.com");assert.equal(o.method,"GET");assert.equal(o.headers["X-BUSINESS-API-KEY"],"test");
   if(x.pathname.endsWith("/"+providerId))return new Response(JSON.stringify({...provider,...(mode==="explicit-mismatch"?{business_id:"other"}:{})}));
   if(x.pathname==="/v1/locations")return new Response(JSON.stringify({data:[{business_id:mode==="wrong-account"?"other":merchant}]}));
   assert.equal(x.searchParams.get("search"),reference);
   const data=mode==="missing-list"?[]:mode==="other-id"?[{id:"different",reference_number:reference}]:mode==="duplicate"?[{id:providerId,reference_number:reference},{id:"other",reference_number:reference}]:[{id:providerId,reference_number:reference}];
   return new Response(JSON.stringify({data,last_page:mode==="partial"?2:1,total:data.length}));
  }});
  const observation=await lookup(providerId);
  assert.equal(validateEnrollmentPayment(reservation,observation).status,mode==="match"?"PAYMENT_PENDING":"PAYMENT_REVIEW_REQUIRED");
  if(mode==="explicit-mismatch")assert.equal(calls.length,1);
 }
 assert.equal(validateEnrollmentPayment(reservation,{merchant,provider}).status,"PAYMENT_REVIEW_REQUIRED");
});

test("B5 terminal unpaid reservation is released only for explicit fresh creation, preserving original evidence",async()=>{
 const f=setup();let reference,creates=0,searches=0;
 const providerFor=async()=>async ref=>{creates++;if(creates===1){reference=ref;throw Error("uncertain");}assert.notEqual(ref,reference);return {providerId:"new-request",checkoutUrl:url};};
 await dispatchParentCheckout({...f,input,providerFor});
 const recoverySearchFor=async()=>async ref=>{assert.equal(ref,reference);searches++;return "test-1";};
 const lookupFor=async()=>async()=>evidence(reference,{status:"expired",payments:[]});
 const args={...f,providerFor,recoverySearchFor,lookupFor};
 assert.equal((await dispatchParentCheckout({...args,input:verification})).body.status,"CHECKOUT_AVAILABLE");assert.equal(creates,1);
 assert.equal((await dispatchParentCheckout({...args,input:{action:"parent-checkout-status"}})).body.status,"CHECKOUT_AVAILABLE");
 const results=await Promise.all([dispatchParentCheckout({...args,input}),dispatchParentCheckout({...args,input})]);
 assert.ok(results.some(x=>x.body.status==="PAYMENT_PENDING"));assert.equal(creates,2);
 const records=[...f.rows.values()].filter(x=>x.stateJson).map(x=>JSON.parse(x.stateJson));
 const archive=records.find(x=>x.scope==="m1-p5-closed-checkout-v1");
 assert.equal(archive.reference,reference);assert.equal(archive.providerId,"test-1");assert.equal(archive.status,"expired");assert.equal(records.filter(x=>x.status==="bound").length,1);assert.ok(searches>=2);
});
test("B5 a terminal request with absent or nonempty payment history never unlocks a fresh checkout",async()=>{
 for(const payments of [undefined,null,[{id:"paid",status:"succeeded"}],[{id:"pending",status:"pending"}]]){
  const f=setup();let reference,creates=0;
  const providerFor=async()=>async ref=>{reference=ref;creates++;throw Error("uncertain");};
  await dispatchParentCheckout({...f,input,providerFor});
  const args={...f,providerFor,recoverySearchFor:async()=>async()=>"test-1",lookupFor:async()=>async()=>evidence(reference,{status:"expired",payments})};
  assert.equal((await dispatchParentCheckout({...args,input:verification})).body.status,"RECONCILIATION_REQUIRED");
  assert.equal((await dispatchParentCheckout({...args,input})).body.status,"RECONCILIATION_REQUIRED");assert.equal(creates,1);
 }
});
test("B5 revalidates terminal evidence before a fresh create",async()=>{
 const f=setup();let reference,creates=0,payments=[];
 const providerFor=async()=>async ref=>{reference=ref;creates++;throw Error("uncertain");};
 await dispatchParentCheckout({...f,input,providerFor});
 const args={...f,providerFor,recoverySearchFor:async()=>async()=>"test-1",lookupFor:async()=>async()=>evidence(reference,{status:"expired",payments})};
 assert.equal((await dispatchParentCheckout({...args,input:verification})).body.status,"CHECKOUT_AVAILABLE");
 payments=[{id:"late",status:"succeeded"}];
 assert.equal((await dispatchParentCheckout({...args,input})).body.status,"RECONCILIATION_REQUIRED");assert.equal(creates,1);
});

test("B7.4 simultaneous verification and replay persist exactly one payment binding",async()=>{
 const f=setup();let reference,posts=0;
 const providerFor=async()=>async x=>{reference=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 await dispatchParentCheckout({...f,input,providerFor});
 const args={...f,input:verification,providerFor,lookupFor:async()=>async()=>evidence(reference)};
 const results=await Promise.all(Array.from({length:8},()=>dispatchParentCheckout(args)));
 assert.ok(results.some(x=>x.body.status==="PAYMENT_VERIFIED"));
 assert.equal((await dispatchParentCheckout(args)).body.status,"PAYMENT_VERIFIED");
 const records=[...f.rows.values()].filter(x=>x.stateJson).map(x=>JSON.parse(x.stateJson));
 assert.equal(records.filter(x=>x.scope==="m1-p6-payment-binding").length,1);
 assert.equal(records.filter(x=>x.status==="verified").length,1);
 assert.equal(posts,1);
});
test("B7.4 competing parents cannot consume the same provider payment ID",async()=>{
 const f=setup(),g=setup("other@example.com");
 for(const [k,v] of g.rows)f.rows.set(k,v);
 g.db=f.db;
 let ref1,ref2;
 await dispatchParentCheckout({...f,input,providerFor:async()=>async x=>{ref1=x;return {providerId:"test-1",checkoutUrl:url};}});
 await dispatchParentCheckout({...g,input,providerFor:async()=>async x=>{ref2=x;return {providerId:"test-2",checkoutUrl:url};}});
 assert.notEqual(ref1,ref2);
 const a={...f,input:verification,lookupFor:async()=>async()=>evidence(ref1)};
 const b={...g,input:verification,lookupFor:async()=>async()=>evidence(ref2,{id:"test-2"})};
 const outcomes=await Promise.all([dispatchParentCheckout(a),dispatchParentCheckout(b)]);
 assert.equal(outcomes.filter(x=>x.body.status==="PAYMENT_VERIFIED").length,1);
 assert.equal(outcomes.filter(x=>x.body.status==="PAYMENT_REVIEW_REQUIRED").length,1);
 const records=[...f.rows.values()].filter(x=>x.stateJson).map(x=>JSON.parse(x.stateJson));
 assert.equal(records.filter(x=>x.scope==="m1-p6-payment-binding").length,1);
 assert.equal(records.filter(x=>x.status==="verified").length,1);
});

test("B7.5 interrupted renewal recovers existing payment without creating a second checkout",async()=>{
 const f=setup();let initialRef,renewalRef,posts=0;
 const initialLookup=async()=>async()=>evidence(initialRef);
 const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});
 await dispatchParentCheckout({...f,input,providerFor:async()=>async ref=>{initialRef=ref;return {providerId:"test-1",checkoutUrl:url};}});
 await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor:initialLookup});
 assert.equal((await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"RenewRecovery",pin:"394827",confirmPin:"394827"},lookupFor:initialLookup,studentCryptoFor:async()=>sc})).body.status,"STUDENT_ENROLLED");
 const grant=JSON.parse([...f.rows].find(([k])=>k.startsWith("SandboxBillingState/membership-m1-"))[1].stateJson);
 const providerFor=async()=>async ref=>{posts++;renewalRef=ref;throw Error("uncertain");};
 const create={action:"parent-renewal-create",accepted:true,expectedExpiresAt:grant.expiresAt},verify={action:"parent-renewal-verify"};
 let paymentStatus="pending",lookupReference;
 const recoverySearchFor=async()=>async ref=>{assert.equal(ref,renewalRef);return "renew-existing";};
 const lookupFor=async()=>async providerId=>{assert.equal(providerId,"renew-existing");return evidence(lookupReference??renewalRef,{id:providerId,url,allow_repeated_payments:false,status:paymentStatus,payments:paymentStatus==="completed"?[{id:"renew-payment",status:"succeeded",amount:360,currency:"MYR",refunded_amount:0}]:[]});};
 const call=(input)=>dispatchParentCheckout({...f,input,providerFor,recoverySearchFor,lookupFor});
 assert.equal((await call(create)).body.status,"RECONCILIATION_REQUIRED");
 lookupReference=initialRef;
 assert.equal((await call(verify)).body.status,"RECONCILIATION_REQUIRED");
 lookupReference=undefined;
 assert.equal((await call(verify)).body.status,"RENEWAL_PENDING");
 assert.equal((await call(create)).body.status,"RENEWAL_PENDING");
 paymentStatus="completed";
 const done=await call(verify);
 assert.equal(done.body.status,"RENEWAL_VERIFIED");
 assert.equal(done.body.expiresAt,initialMembershipEnd(grant.expiresAt));
 assert.equal((await call(verify)).body.expiresAt,done.body.expiresAt);
 assert.equal(posts,1);
});

test("B8.2 bound initial checkout expires unpaid and only explicit creation replaces it",async()=>{
 const f=setup();let reference,posts=0,status="expired",payments=[];
 const providerFor=async()=>async ref=>{posts++;reference=ref;return {providerId:"test-"+posts,checkoutUrl:url};};
 await dispatchParentCheckout({...f,input,providerFor});
 const original=reference;
 const lookupFor=async()=>async providerId=>evidence(reference,{id:providerId,status,payments});
 const call=action=>dispatchParentCheckout({...f,input:action,providerFor,lookupFor});
 assert.equal((await call(verification)).body.status,"CHECKOUT_AVAILABLE");assert.equal(posts,1);
 payments=[{id:"late-payment",status:"succeeded"}];
 assert.equal((await call(input)).body.status,"RECONCILIATION_REQUIRED");assert.equal(posts,1);
 payments=[];
 assert.equal((await call(input)).body.status,"PAYMENT_PENDING");assert.equal(posts,2);assert.notEqual(reference,original);
 const records=[...f.rows.values()].filter(x=>x.stateJson).map(x=>JSON.parse(x.stateJson));
 assert.equal(records.find(x=>x.scope==="m1-p5-closed-checkout-v1").original.status,"bound");
});
test("B8.2 expired unpaid renewal preserves dates and archives before replacement",async()=>{
 const f=setup();let initialRef,renewalRef,posts=0,payments=[],status="expired";
 const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});
 const initialLookup=async()=>async()=>evidence(initialRef);
 await dispatchParentCheckout({...f,input,providerFor:async()=>async ref=>{initialRef=ref;return {providerId:"test-1",checkoutUrl:url};}});
 await dispatchParentCheckout({...f,input:{action:"parent-student-details",name:"Test Student",birthYear:2015},lookupFor:initialLookup});
 assert.equal((await dispatchParentCheckout({...f,input:{action:"parent-student-enroll",nickname:"ExpiryRenewal",pin:"394827",confirmPin:"394827"},lookupFor:initialLookup,studentCryptoFor:async()=>sc})).body.status,"STUDENT_ENROLLED");
 const grant=JSON.parse([...f.rows].find(([k])=>k.startsWith("SandboxBillingState/membership-m1-"))[1].stateJson);
 const providerFor=async()=>async ref=>{posts++;renewalRef=ref;return {providerId:"renew-"+posts,checkoutUrl:url};};
 const lookupFor=async()=>async providerId=>evidence(renewalRef,{id:providerId,status,payments});
 const call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor});
 const create={action:"parent-renewal-create",accepted:true,expectedExpiresAt:grant.expiresAt},verify={action:"parent-renewal-verify"};
 assert.equal((await call(create)).body.status,"RENEWAL_PENDING");
 const oldRef=renewalRef;
 assert.equal((await call(verify)).body.status,"RENEWAL_AVAILABLE");assert.equal(posts,1);
 payments=[{id:"late-payment",status:"succeeded"}];
 assert.equal((await call(create)).body.status,"RECONCILIATION_REQUIRED");assert.equal(posts,1);
 payments=[];
 assert.equal((await call(create)).body.status,"RENEWAL_PENDING");assert.equal(posts,2);assert.notEqual(oldRef,renewalRef);
 const ledger=JSON.parse([...f.rows].find(([k])=>k.startsWith("SandboxBillingState/membership-m4-"))[1].stateJson);
 assert.equal(ledger.history.length,0);assert.equal(ledger.closed.length,1);assert.equal(ledger.closed[0].reference,oldRef);
 assert.equal((await call({action:"parent-renewal-status"})).body.expiresAt,grant.expiresAt);
});

test("Recovery search tolerates unrelated null reference rows but still requires an exact unique match",async()=>{
 const reference="p5-"+"f".repeat(32);
 for(const [rows,expected] of [[[{id:"unrelated",reference_number:null},{id:"target",reference_number:reference}],"target"],[[{id:"unrelated"},{id:"target",reference_number:reference}],"target"],[[{id:"unrelated",reference_number:null}],null],[[{id:"target",reference_number:reference},{id:"other",reference_number:reference}],null]]){
  const search=createSandboxCheckoutSearch({apiKey:"fixture",request:async()=>new Response(JSON.stringify({data:rows,total:rows.length,last_page:1}))});
  assert.equal(await search(reference),expected);
 }
});

test("Terminal omitted history is corroborated only by a complete empty exact sandbox charge page",async()=>{
 const {terminalUnpaidHistory}=await import("../src/backend/m1/parent-payment-verification.js");
 const reference="p5-"+"a".repeat(32),providerId="12345678-1234-1234-1234-123456789abc",merchant="merchant-1";
 const provider={id:providerId,business_id:merchant,reference_number:reference,status:"expired",amount:"360.00",currency:"MYR"};
 const empty={data:[],links:{next:null,prev:null},meta:{per_page:25,next_cursor:null,prev_cursor:null}};
 for(const [page,expected] of [[empty,true],[{...empty,data:[{id:"existing"}]},false],[{...empty,links:{next:"more",prev:null}},false],[{...empty,meta:{...empty.meta,next_cursor:"more"}},false],[{data:[]},false],[{...empty,meta:{...empty.meta,total:1}},false]]){
  let requests=0;
  const lookup=createSandboxPaymentLookup({apiKey:"fixture",merchant,request:async(u,o)=>{
   requests++;const x=new URL(u);assert.equal(x.origin,"https://api.sandbox.hit-pay.com");assert.equal(o.method,"GET");
   if(x.pathname==="/v1/charges"){assert.equal(x.searchParams.get("payment_request_id"),providerId);assert.equal(x.searchParams.has("status"),false);return new Response(JSON.stringify(page));}
   return new Response(JSON.stringify(provider));
  }});
  const observation=await lookup(providerId);assert.equal(terminalUnpaidHistory(observation),expected);assert.equal(observation.provider.payments,undefined);assert.equal(requests,2);
  if(expected){assert.equal(terminalUnpaidHistory({...observation,provider:{...provider,payments:[{id:"payment"}]}}),false);assert.equal(terminalUnpaidHistory({...observation,provider:{...provider,reference_number:"different"}}),false);}
 }
});

test("Sandbox checkout URL validation works without a runtime URL constructor and rejects live or ambiguous destinations",async()=>{
 const {sandboxCheckoutUrl,sandboxCheckoutUrlFinding}=await import("../src/backend/m1/parent-membership-checkout.js");
 const good="https://securecheckout.sandbox.hit-pay.com/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout";
 assert.equal(sandboxCheckoutUrl(good),true);
 for(const bad of [null,{},good+"\n",good.replace(".sandbox",""),good.replace("https:","http:"),good.replace(".com/",".com.evil.test/"),good.replace(".com/",".com@evil.test/"),good.replace("/@merchant/","/../"),good.replace("/@merchant/","/%2e%2e/"),good.replace(".com/",".com:444/"),good.replace("/@merchant/","/\\evil/")])assert.equal(sandboxCheckoutUrl(bad),false);
 assert.equal(sandboxCheckoutUrlFinding(null),"URL_MISSING");
 assert.equal(sandboxCheckoutUrlFinding(good),"URL_ACCEPTED");
});

 test("PAY3 accepts exact alternate sandbox origin and rejects unsafe lookalikes",async()=>{const {sandboxCheckoutUrl,sandboxCheckoutUrlFinding}=await import("../src/backend/m1/parent-membership-checkout.js");const good="https://checkout.sandbox.hit-pay.com/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout";assert.equal(sandboxCheckoutUrl(good),true);assert.equal(sandboxCheckoutUrlFinding(good),"URL_ACCEPTED");for(const bad of ["https://checkout.hit-pay.com/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","http://checkout.sandbox.hit-pay.com/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com.evil.test/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com@evil.test/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com:443/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com/payment-request/../974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com/payment-request/%2e%2e/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com/other/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout","https://checkout.sandbox.hit-pay.com/payment-request/@merchant/974ee233-bc3e-4aac-a212-15af0d155133/checkout\n"])assert.equal(sandboxCheckoutUrl(bad),false);});

test("PAY5.2 receipt generated once from authenticated settlement, stable on replay and legacy backfill",async()=>{
 const f=setup();let reference,posts=0,paid=false;
 const providerFor=async()=>async x=>{reference=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>paid?evidence(reference,{payments:[{id:"payment-1",amount:"360.00",currency:"myr",status:"succeeded",refunded_amount:"0.00",payment_type:"touch_n_go",created_at:"2023-11-14T22:13:20Z"}]}):evidence(reference,{status:"pending",payments:[]});
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,lookupFor,...extra});
 const state=()=>[...f.rows].find(([k,v])=>k.startsWith("SandboxBillingState/p5-")&&JSON.parse(v.stateJson).scope==="m1-p5-parent-enrollment-v1");
 await call(input);assert.equal((await call(verification)).body.status,"PAYMENT_PENDING");assert.equal(JSON.parse(state()[1].stateJson).receipt,undefined);
 paid=true;assert.equal((await call(verification,{token:""})).http,401);
 const result=await Promise.all([call(verification),call(verification)]);assert.ok(result.every(r=>r.body.status==="PAYMENT_VERIFIED"));
 const [key,row]=state(),verified=JSON.parse(row.stateJson),receipt=verified.receipt;
 assert.deepEqual(receipt,{schema:"bsr-initial-receipt-v1",receiptNumber:"BSR-SBX-"+reference.slice(3).toUpperCase(),environment:"sandbox",description:"Initial Robotics membership",amountMinor:36000,currency:"MYR",status:"paid",reference,providerId:"test-1",paymentId:"payment-1",paymentMethod:"touch_n_go",providerReportedCreatedAt:"2023-11-14T22:13:20Z",verifiedAt:verified.verifiedAt});
 assert.equal(posts,1);await call(verification);assert.deepEqual(state()[1],row);
 const {receipt:removed,...legacy}=verified;f.rows.set(key,{...row,stateJson:JSON.stringify(legacy)});
 assert.equal((await call(verification)).body.status,"PAYMENT_VERIFIED");assert.deepEqual(JSON.parse(state()[1].stateJson).receipt,receipt);assert.equal(posts,1);
 assert.equal(result[0].body.receipt,undefined);
});
test("PAY5.2 optional provider metadata stays unknown, and invalid settlement cannot produce a receipt",async()=>{
 const {initialPaymentReceipt}=await import("../src/backend/m1/parent-membership-checkout.js");
 const reference="p5-"+"a".repeat(32),record={status:"verified",providerId:"test-1",reference,paymentId:"payment-1",verifiedAt:1700000000000};
 const receipt=initialPaymentReceipt(record,evidence(reference));assert.equal(receipt.paymentMethod,null);assert.equal(receipt.providerReportedCreatedAt,null);
 assert.throws(()=>initialPaymentReceipt(record,evidence(reference,{status:"pending"})));
 assert.throws(()=>initialPaymentReceipt({...record,paymentId:"different"},evidence(reference)));
});


test("REG 1.4 storage read failure returns a safe registration-specific diagnostic",async()=>{
 const f=setup();let ref;const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(ref);
 await dispatchParentCheckout({...f,input,providerFor});
 assert.equal((await dispatchParentCheckout({...f,input:verification,lookupFor})).body.status,"PAYMENT_VERIFIED");
 const original=f.db.get.bind(f.db);f.db.get=async(c,id)=>{if(c==="Children")throw Error("private database failure");return original(c,id);};
 const details={action:"parent-student-details",name:"Test Student",birthYear:2015};
 const result=await dispatchParentCheckout({...f,input:details,lookupFor});
 assert.deepEqual(result,{http:503,body:{ok:false,status:"STUDENT_DETAILS_STORAGE_UNCONFIRMED"}});
 f.db.get=original;
 assert.equal((await dispatchParentCheckout({...f,input:details,lookupFor})).body.status,"STUDENT_DETAILS_SAVED");
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,1);
});


test("REG 1.5.1 recovers existing paid student without writes, refuses missing or conflicting binding and unauthorized requests",async()=>{
 const f=setup();let ref,posts=0;const providerFor=async()=>async x=>{posts++;ref=x;return {providerId:"test-1",checkoutUrl:url};};let patch={};const lookupFor=async()=>async()=>evidence(ref,patch);
 const recover={action:"parent-student-recover"},call=(input,extra={})=>dispatchParentCheckout({...f,input,lookupFor,providerFor,...extra});
 await call(input);assert.equal((await call(recover)).body.status,"PAYMENT_VERIFICATION_REQUIRED");
 await call(verification);assert.equal((await call(recover)).body.status,"STUDENT_DETAILS_REQUIRED");
 const d=await call({action:"parent-student-details",name:"Test Student",birthYear:2015});assert.equal(d.body.status,"STUDENT_DETAILS_SAVED");
 const before=JSON.stringify([...f.rows]);assert.deepEqual((await call(recover)).body,{ok:true,status:"STUDENT_DETAILS_RECOVERED",student:d.body.student});assert.equal(JSON.stringify([...f.rows]),before);assert.equal(posts,1);
 assert.equal((await call(recover,{token:""})).http,401);assert.equal((await call({...recover,studentId:d.body.student.id})).http,400);
 patch={payments:[{id:"payment-1",status:"succeeded",amount:360,currency:"MYR",refunded_amount:10}]};assert.equal((await call(recover)).body.status,"PAYMENT_REVIEW_REQUIRED");patch={};
 f.rows.get("Children/"+d.body.student.id).birthYear=2016;assert.equal((await call(recover)).body.status,"RECONCILIATION_REQUIRED");
});

const combinedRegInput={action:"parent-registration-checkout",name:"Test Student",birthDate:"2015-04-12",guardianConsent:true,noticeVersion:"preview-fictional-v1",termsVersion:CHECKOUT_TERMS};
test("REG2.3 saves draft and binds exact checkout before sandbox provider dispatch; replay never creates a second request",async()=>{
 const f=setup();let ref,calls=0;
 const providerFor=async()=>async x=>{ref=x;calls++;const records=[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/")).map(([,v])=>JSON.parse(v.stateJson));assert.ok(records.some(r=>r.status==="pending-payment"&&r.registration.birthDate===combinedRegInput.birthDate));assert.ok(records.some(r=>r.reference===x&&/^[a-f0-9]{64}$/.test(r.registrationDigest)));return {providerId:"test-1",checkoutUrl:url};};
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,...extra});
 assert.equal((await call({...combinedRegInput,birthDate:"2015-02-30"})).http,400);
 assert.equal((await call(combinedRegInput,{token:""})).http,401);
 const results=await Promise.all([call(combinedRegInput),call(combinedRegInput)]);assert.ok(results.some(r=>r.body.status==="PAYMENT_PENDING"));
 assert.equal(calls,1);assert.equal((await call(combinedRegInput)).body.status,"PAYMENT_PENDING");
 assert.equal((await call({...combinedRegInput,name:"Different Student"})).body.status,"REGISTRATION_DETAILS_CONFLICT");
 assert.equal((await call(input)).body.status,"REGISTRATION_CHECKOUT_REQUIRED");
 assert.equal((await call(verification,{lookupFor:async()=>async()=>evidence(ref)})).body.status,"PAYMENT_VERIFIED");
 assert.equal((await call({action:"parent-student-details",name:"Different Student",birthYear:2015})).body.status,"REGISTRATION_FINALIZATION_REQUIRED");
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,1);assert.equal(calls,1);
});
test("REG2.3 uncertain provider response preserves the draft and binding; explicit lookup recovers the same request",async()=>{
 const f=setup();let ref,calls=0;
 const providerFor=async()=>async x=>{ref=x;calls++;throw Error("lost response");};
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,...extra});
 assert.equal((await call(combinedRegInput)).body.status,"RECONCILIATION_REQUIRED");
 assert.equal((await call(combinedRegInput)).body.status,"RECONCILIATION_REQUIRED");
 const lookupFor=async()=>async()=>evidence(ref,{status:"pending",payments:[],url,allow_repeated_payments:false});
 assert.equal((await call(verification,{lookupFor,recoverySearchFor:async()=>async()=> "test-1"})).body.status,"PAYMENT_PENDING");
 assert.equal(calls,1);
});
test("REG2.3 does not adopt an existing legacy checkout or dispatch a second provider request",async()=>{
 const f=setup();let calls=0;const providerFor=async()=>async()=>{calls++;return {providerId:"test-1",checkoutUrl:url};};
 await dispatchParentCheckout({...f,input,providerFor});
 const r=await dispatchParentCheckout({...f,input:combinedRegInput,providerFor});assert.equal(r.body.status,"LEGACY_CHECKOUT_REQUIRES_RECOVERY");assert.equal(calls,1);
});

test("REG2.5 expired unpaid combined checkout can be replaced once with unchanged registration binding",async()=>{
 const f=setup();let refs=[],expired=false;
 const providerFor=async()=>async ref=>{refs.push(ref);return {providerId:"test-"+refs.length,checkoutUrl:url};};
 const lookupFor=async()=>async id=>evidence(refs[Number(id.slice(5))-1],{id,status:expired?"expired":"pending",payments:[]});
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,lookupFor,...extra});
 assert.equal((await call(combinedRegInput)).body.status,"PAYMENT_PENDING");
 const draftKey=[...f.rows.keys()].find(k=>k.startsWith("SandboxBillingState/reg2-")),draft=structuredClone(f.rows.get(draftKey));
 expired=true;assert.equal((await call(verification)).body.status,"CHECKOUT_AVAILABLE");
 assert.equal((await call({...combinedRegInput,birthDate:"2015-04-13"})).body.status,"REGISTRATION_DETAILS_CONFLICT");
 assert.equal(refs.length,1);
 const outcomes=await Promise.all([call(combinedRegInput),call(combinedRegInput)]);
 assert.ok(outcomes.some(x=>x.body.status==="PAYMENT_PENDING"));assert.equal(refs.length,2);assert.notEqual(refs[0],refs[1]);
 assert.deepEqual(f.rows.get(draftKey),draft);
 const closed=[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/p5-closed-"));assert.equal(closed.length,1);
 const archived=JSON.parse(closed[0][1].stateJson).original;
 const active=JSON.parse([...f.rows].find(([k,v])=>k.startsWith("SandboxBillingState/p5-")&&JSON.parse(v.stateJson).scope==="m1-p5-parent-enrollment-v1")[1].stateJson);
 assert.equal(active.registrationDigest,archived.registrationDigest);
});
test("REG2.5 resume identifies legacy payment even if an orphan draft exists",async()=>{
 const f=setup(),{dispatchPendingRegistration}=await import("../src/backend/m1/pending-registration.js");
 const call=input=>dispatchPendingRegistration({...f,input});
 const providerFor=async()=>async()=>({providerId:"test-1",checkoutUrl:url});
 await dispatchParentCheckout({...f,input,providerFor});
 assert.equal((await dispatchParentCheckout({...f,input:combinedRegInput,providerFor})).body.status,"LEGACY_CHECKOUT_REQUIRES_RECOVERY");
 assert.equal([...f.rows.keys()].some(k=>k.startsWith("SandboxBillingState/reg2-")),false);
 await call({...combinedRegInput,action:"parent-registration-save"});
 assert.deepEqual((await call({action:"parent-registration-resume"})).body,{ok:true,status:"REGISTRATION_RESUME",mode:"legacy",registration:null});
});
test("REG2.5 resume restores combined draft and refuses inconsistent binding",async()=>{
 const f=setup(),{dispatchPendingRegistration}=await import("../src/backend/m1/pending-registration.js");
 const providerFor=async()=>async()=>({providerId:"test-1",checkoutUrl:url});
 await dispatchParentCheckout({...f,input:combinedRegInput,providerFor});
 const input={action:"parent-registration-resume"};
 const r=await dispatchPendingRegistration({...f,input});assert.equal(r.body.mode,"combined");assert.equal(r.body.registration.birthDate,combinedRegInput.birthDate);
 const key=[...f.rows.keys()].find(k=>k.startsWith("SandboxBillingState/reg2-"));f.rows.delete(key);
 assert.equal((await dispatchPendingRegistration({...f,input})).body.status,"REGISTRATION_RECONCILIATION_REQUIRED");
});

test("REG 1.5.4 paid nickname check is scoped, case insensitive and advisory",async()=>{
 const f=setup();let ref;const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(ref);
 const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),studentCryptoFor=async()=>sc;
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,lookupFor,studentCryptoFor,...extra});
 const check={action:"parent-nickname-check",nickname:"TestNick"};
 await call(input);assert.equal((await call(check)).body.status,"PAYMENT_VERIFICATION_REQUIRED");
 await call(verification);assert.equal((await call(check)).body.status,"STUDENT_DETAILS_REQUIRED");
 await call({action:"parent-student-details",name:"Test Student",birthYear:2015});
 assert.equal((await call(check,{token:""})).http,401);assert.equal((await call({...check,pin:"394827"})).http,400);
 assert.deepEqual((await call(check)).body,{ok:true,status:"NICKNAME_AVAILABLE"});
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentAccounts/")).length,0);
 const enrolled=await call({action:"parent-student-enroll",nickname:"TestNick",pin:"394827",confirmPin:"394827"});assert.equal(enrolled.body.status,"STUDENT_ENROLLED");
 assert.equal((await call({...check,nickname:"testnick"})).body.status,"NICKNAME_RESUMABLE");
 assert.equal((await call({...check,nickname:"DifferentNick"})).body.status,"STUDENT_ALREADY_ENROLLED");
});


test("REG 1.5.5 recovers committed nickname reservation and PIN hash after lost write responses",async()=>{
 const f=setup();let ref,posts=0;const providerFor=async()=>async x=>{ref=x;posts++;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(ref);
 const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),studentCryptoFor=async()=>sc;
 const call=(input)=>dispatchParentCheckout({...f,input,providerFor,lookupFor,studentCryptoFor});
 await call(input);await call(verification);const d=await call({action:"parent-student-details",name:"Test Student",birthYear:2015});
 const insert=f.db.insert.bind(f.db);f.db.insert=async(c,id,row)=>{const saved=await insert(c,id,row);if(saved&&(c==="M1StudentAccounts"||(c==="SandboxBillingState"&&id.startsWith("p8-"))))throw Error("lost write response");return saved;};
 const cmd={action:"parent-student-enroll",nickname:"RecoveryNick",pin:"394827",confirmPin:"394827"};
 const first=await call(cmd);assert.equal(first.body.status,"STUDENT_ENROLLED");assert.equal(first.body.student.id,d.body.student.id);
 const accounts=()=>[...f.rows].filter(([k])=>k.startsWith("M1StudentAccounts/"));assert.equal(accounts().length,1);const row=accounts()[0][1];assert.match(row.pinHash,/^[a-f0-9]{32}:[a-f0-9]{64}$/);assert.equal(Object.hasOwn(row,"pin"),false);assert.equal(Object.hasOwn(row,"confirmPin"),false);assert.equal(await sc.verifyPin(d.body.student.id,cmd.pin,row.pinHash),true);assert.equal(await sc.verifyPin("qa-j2-"+"f".repeat(64),cmd.pin,row.pinHash),false);
 assert.deepEqual((await call(cmd)).body,first.body);assert.equal(accounts()[0][1].pinHash,row.pinHash);assert.equal((await call({...cmd,pin:"483927",confirmPin:"483927"})).body.status,"STUDENT_ALREADY_ENROLLED");assert.equal(accounts()[0][1].pinHash,row.pinHash);assert.equal(posts,1);
});
test("REG 1.5.5 interrupted account creation preserves reservation and retries without duplicate payment",async()=>{
 const f=setup();let ref;const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};const lookupFor=async()=>async()=>evidence(ref);
 const sc=createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)}),studentCryptoFor=async()=>sc,call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor,studentCryptoFor});
 await call(input);await call(verification);await call({action:"parent-student-details",name:"Test Student",birthYear:2015});
 const insert=f.db.insert.bind(f.db);f.db.insert=async(c,...args)=>{if(c==="M1StudentAccounts")throw Error("write not confirmed");return insert(c,...args);};
 const cmd={action:"parent-student-enroll",nickname:"PendingNick",pin:"394827",confirmPin:"394827"};
 assert.equal((await call(cmd)).body.status,"ACCOUNT_CREATION_UNCONFIRMED");assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentAccounts/")).length,0);assert.equal([...f.rows.keys()].filter(k=>k.startsWith("SandboxBillingState/p8-")).length,1);
 f.db.insert=insert;assert.equal((await call(cmd)).body.status,"STUDENT_ENROLLED");assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentAccounts/")).length,1);
});

test("REG2.6 verifies payment then automatically creates the bound child with exact birthday in private enrollment ledger",async()=>{
 const f=setup();let ref,posts=0,paid=false;
 const providerFor=async()=>async x=>{ref=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>paid?evidence(ref):evidence(ref,{status:"pending",payments:[]});
 const call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor});
 await call(combinedRegInput);await call(verification);
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,0);
 paid=true;assert.equal((await call(verification)).body.status,"PAYMENT_VERIFIED");
 const recovered=await call({action:"parent-student-recover"});assert.equal(recovered.body.status,"STUDENT_DETAILS_RECOVERED");
 assert.equal(recovered.body.student.birthYear,2015);
 const binding=JSON.parse([...f.rows].find(([k])=>k.startsWith("SandboxBillingState/p7-"))[1].stateJson);
 assert.equal(binding.birthDate,combinedRegInput.birthDate);assert.equal(binding.childId,recovered.body.student.id);
 await call(verification);assert.deepEqual((await call({action:"parent-student-recover"})).body,recovered.body);
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,1);assert.equal(posts,1);
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith("M1StudentAccounts/")).length,0);
});
test("REG2.6 retains verified payment on interrupted child storage and resumes without a second payment",async()=>{
 const f=setup();let ref,posts=0;
 const providerFor=async()=>async x=>{ref=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>evidence(ref),call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor});
 await call(combinedRegInput);
 const insert=f.db.insert.bind(f.db);f.db.insert=async(c,...args)=>{if(c==="Children")throw Error("temporary storage failure");return insert(c,...args);};
 assert.equal((await call(verification)).body.status,"PAYMENT_VERIFIED");
 assert.notEqual((await call({action:"parent-student-recover"})).body.status,"STUDENT_DETAILS_RECOVERED");
 f.db.insert=insert;
 assert.equal((await call({action:"parent-student-recover"})).body.status,"STUDENT_DETAILS_RECOVERED");
 assert.equal(posts,1);assert.equal([...f.rows.keys()].filter(k=>k.startsWith("Children/")).length,1);
});

test("REG2.7 real receipt adapter sends only after verified combined payment, once, with no child details in email",async()=>{
 const {sendInitialReceiptEmail}=await import("../src/backend/m1/initial-receipt-email.js");
 const f=setup();let ref,posts=0,paid=false;const messages=[];
 const providerFor=async()=>async x=>{ref=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>paid?evidence(ref):evidence(ref,{status:"pending",payments:[]});
 const receiptEmailFor=args=>sendInitialReceiptEmail({...args,db:f.db,crypto:f.crypto,clock:f.clock,configFor:async()=>({enabled:"1",recipient:"parent@example.com",sender:"sender@example.com",apiKey:"fixture-key"}),request:async(u,o)=>{
  assert.equal(u,"https://api.resend.com/emails");
  messages.push(JSON.parse(o.body));return Response.json({id:"message-1"});
 }});
 const call=(input,extra={})=>dispatchParentCheckout({...f,input,providerFor,lookupFor,receiptEmailFor,...extra});
 await call(combinedRegInput);await call(verification);assert.equal(messages.length,0);
 paid=true;assert.equal((await call(verification,{token:""})).http,401);assert.equal(messages.length,0);
 assert.equal((await call(verification)).body.status,"PAYMENT_VERIFIED");
 assert.equal(messages.length,1);assert.deepEqual(messages[0].to,["parent@example.com"]);assert.match(messages[0].text,/MYR 360\.00/);assert.ok(!messages[0].text.includes(combinedRegInput.name)&&!messages[0].text.includes(combinedRegInput.birthDate));
 const delivery=JSON.parse(f.rows.get("SandboxBillingState/receipt-email-"+ref).stateJson);assert.equal(delivery.status,"provider-accepted");
 const child=await call({action:"parent-student-recover"});assert.equal(child.body.status,"STUDENT_DETAILS_RECOVERED");
 await call(verification);assert.equal(messages.length,1);assert.equal(posts,1);
});
test("REG2.7 email transport failure does not revoke payment or block automatic student finalization",async()=>{
 const {sendInitialReceiptEmail}=await import("../src/backend/m1/initial-receipt-email.js");
 const f=setup();let ref,attempts=0;
 const providerFor=async()=>async x=>{ref=x;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>evidence(ref);
 const receiptEmailFor=args=>sendInitialReceiptEmail({...args,db:f.db,crypto:f.crypto,clock:f.clock,configFor:async()=>({enabled:"1",recipient:"parent@example.com",sender:"sender@example.com",apiKey:"fixture-key"}),request:async()=>{attempts++;throw Error("fixture timeout");}});
 const call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor,receiptEmailFor});
 await call(combinedRegInput);assert.equal((await call(verification)).body.status,"PAYMENT_VERIFIED");
 assert.equal((await call({action:"parent-student-recover"})).body.status,"STUDENT_DETAILS_RECOVERED");
 assert.equal(attempts,1);assert.equal(JSON.parse(f.rows.get("SandboxBillingState/receipt-email-"+ref).stateJson).status,"reserved");
});

test("REG2.9 combined enrollment activates one sandbox membership and recovers an uncertain grant response",async()=>{
 const f=setup();let reference,posts=0;
 const providerFor=async()=>async x=>{reference=x;posts++;return {providerId:"test-1",checkoutUrl:url};};
 const lookupFor=async()=>async()=>evidence(reference);
 const studentCryptoFor=async()=>createStudentAuthCrypto({VERCEL_ENV:"preview",STUDENT_AUTH_SECRET:"0123456789abcdef".repeat(4)});
 const call=input=>dispatchParentCheckout({...f,input,providerFor,lookupFor,studentCryptoFor});
 await call(combinedRegInput);await call(verification);
 const child=await call({action:"parent-student-recover"});assert.equal(child.body.status,"STUDENT_DETAILS_RECOVERED");
 const memberships=()=>[...f.rows].filter(([k])=>k.startsWith("SandboxBillingState/membership-m1-"));
 assert.equal(memberships().length,0);
 const insert=f.db.insert.bind(f.db);
 f.db.insert=async(c,id,row)=>{const won=await insert(c,id,row);if(won&&id.startsWith("membership-m1-"))throw Error("fixture lost response");return won;};
 const cmd={action:"parent-student-enroll",nickname:"CombinedStudent",pin:"394827",confirmPin:"394827"};
 const first=await call(cmd);assert.equal(first.body.status,"STUDENT_ENROLLED");assert.equal(first.body.student.id,child.body.student.id);
 assert.equal(memberships().length,1);
 const grant=JSON.parse(memberships()[0][1].stateJson);assert.equal(grant.environment,"sandbox");assert.equal(grant.studentId,child.body.student.id);assert.equal(grant.status,"active");assert.equal(grant.expiresAt,initialMembershipEnd(grant.activatedAt));
 assert.deepEqual((await call(cmd)).body,first.body);assert.equal(memberships().length,1);assert.deepEqual(JSON.parse(memberships()[0][1].stateJson),grant);assert.equal(posts,1);
});
