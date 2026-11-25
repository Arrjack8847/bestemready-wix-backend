import { response } from 'wix-http-functions';
import { handleSandboxWebhook } from 'backend/hitpay-sandbox-webhook';
import { members } from 'wix-members.v2';
import wixData from 'wix-data';
import { getCurriculumProject, getCurriculumProjects } from 'backend/curriculum';
import { getQuizBank } from 'backend/quiz-banks';
import { getChallengeCandidates } from 'backend/challenge-candidates';
import { evaluateFinalBuild, TIME_LIMIT_SECONDS } from 'backend/challenge-rules';

const READ = { suppressAuth: true, consistentRead: true };
const WRITE = { suppressAuth: true };
const VERSION = 'v1';

function json(status, body) {
  return response({
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  });
}

// Authentication always comes from Wix, never request headers parsed by us,
// request body, query string, or a caller-supplied member ID.
async function identity() {
  let member;
  try { member = await members.getCurrentMember(); }
  catch { return { error: json(401, { error: 'MEMBER_AUTH_REQUIRED' }) }; }
  if (!member || typeof member._id !== 'string' || !member._id) {
    return { error: json(401, { error: 'MEMBER_AUTH_REQUIRED' }) };
  }
  if (member.status !== 'APPROVED') {
    return { error: json(403, { error: 'MEMBER_NOT_APPROVED' }) };
  }
  return { member };
}

async function findProfile(memberId) {
  const result = await wixData.query('StudentProfiles')
    .eq('_id', memberId).eq('memberId', memberId).limit(1).find(READ);
  return result.items[0] || null;
}

// The member ID is the unique item ID. A concurrent or repeated initialization
// cannot overwrite an existing record, reset progress, or create duplicates.
async function ensureProfile(member) {
  const existing = await findProfile(member._id);
  if (existing) return existing;
  const now = new Date();
  const item = {
    _id: member._id,
    memberId: member._id,
    studentCode: 'STEM-' + member._id,
    displayName: String(member.profile?.nickname || 'Student').slice(0, 100),
    accountStatus: 'Active',
    enrolledAt: now,
    lastActiveAt: now,
    progressVersion: 1
  };
  try {
    return await wixData.insert('StudentProfiles', item, WRITE);
  } catch (error) {
    const concurrent = await findProfile(member._id);
    if (concurrent) return concurrent;
    throw error;
  }
}

function active(profile) {
  return profile.accountStatus === 'Active';
}

function publicProfile(profile) {
  return {
    studentCode: profile.studentCode,
    displayName: profile.displayName,
    accountStatus: profile.accountStatus,
    enrolledAt: profile.enrolledAt,
    progressVersion: profile.progressVersion
  };
}

// Only known, fixed collections and authenticated member IDs are used.
async function dashboard(profile) {
  const id = profile.memberId;
  const scoped = collection => wixData.query(collection)
    .eq('memberId', id).eq('curriculumVersion', VERSION);
  const [levels, learning, building, quizzes, challenges, awards] = await Promise.all([
    scoped('LevelProgress').limit(50).find(READ),
    scoped('LearningProgress').eq('status', 'Completed').limit(1000).find(READ),
    scoped('BuildingProgress').eq('status', 'Completed').limit(1000).find(READ),
    scoped('QuizAttempts').isNotEmpty('submittedAt').descending('submittedAt').limit(10).find(READ),
    scoped('BuildChallenges').eq('status', 'Submitted').descending('submittedAt').limit(10).find(READ),
    scoped('Achievements').limit(50).find(READ)
  ]);
  // Missing levels are virtual defaults; no unnecessary empty rows.
  const levelProgress = Array.from({length: 6}, (_, i) => {
    const level = i + 1;
    const matches = levels.items.filter(row => row.level === level);
    if (matches.length > 1) throw new Error('DUPLICATE_LEVEL');
    const row = matches[0];
    return {
      level,
      status: row ? row.status : level === 1 ? 'Unlocked' : 'Locked',
      learningCompleted: learning.items.filter(item => item.level === level).length,
      buildingCompleted: building.items.filter(item => item.level === level).length,
      quizPassed: row?.quizPassed === true,
      challengePassed: row?.challengePassed === true
    };
  });
  if (levels.hasNext() || learning.hasNext() || building.hasNext()) throw new Error('INVALID_PROGRESS_RECORDS');
  return {
    profile: publicProfile(profile),
    curriculumVersion: VERSION,
    levels: levelProgress,
    totals: {
      learningCompleted: learning.totalCount,
      buildingCompleted: building.totalCount,
      quizAttempts: quizzes.totalCount,
      buildChallenges: challenges.totalCount,
      achievements: awards.totalCount
    },
    recentQuizzes: quizzes.items.map(q => ({projectId:q.quizId,level:q.level,scorePercent:q.scorePercent,passed:q.passed,submittedAt:q.submittedAt})),
    recentChallenges: challenges.items.map(q => ({projectId:q.projectId,level:q.level,criteriaMet:q.criteriaMet,passed:q.passed,elapsedSeconds:q.elapsedSeconds,overtimeSeconds:q.overtimeSeconds,submittedAt:q.submittedAt})),
    achievements: awards.items.map(a => ({
      achievementId: a.achievementId, level: a.level, awardedAt: a.awardedAt
    })),
    hasMoreAchievements: awards.hasNext()
  };
}

function failure() {
  // Do not disclose database details, student IDs, or tokens in errors.
  return json(500, { error: 'LMS_REQUEST_FAILED' });
}

export function get_lmsHealth() {
  return json(200, { service: 'bestemready-lms', version: 1 });
}

export async function get_lmsIdentity() {
  const auth = await identity();
  if (auth.error) return auth.error;
  return json(200, { memberId: auth.member._id });
}

// POST only; ignores all caller-provided data.
export async function post_lmsInitialize() {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await ensureProfile(auth.member);
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    return json(200, { profile: publicProfile(profile) });
  } catch { return failure(); }
}

// GET only; does not create rows or reset progress.
export async function get_lmsDashboard() {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await findProfile(auth.member._id);
    if (!profile) return json(404, { error: 'STUDENT_NOT_INITIALIZED' });
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    return json(200, await dashboard(profile));
  } catch { return failure(); }
}

// Immutable milestones prevent stale tabs, retries and concurrent devices from
// overwriting completed progress. Each activity has at most one start and one
// completion milestone per curriculum version. Physical builds are self-reported.
function milestoneId(memberId, projectId, phase) {
  return memberId + '-' + VERSION + '-' + projectId + '-' + phase;
}

async function findMilestone(collection, memberId, projectId, phase) {
  const result = await wixData.query(collection)
    .eq('_id', milestoneId(memberId, projectId, phase))
    .eq('memberId', memberId).eq('curriculumVersion', VERSION)
    .limit(1).find(READ);
  return result.items[0] || null;
}

async function insertMilestone(collection, item, phase) {
  try {
    return await wixData.insert(collection, item, WRITE);
  } catch (error) {
    const existing = await findMilestone(collection, item.memberId, item.projectId, phase);
    if (existing) return existing;
    throw error;
  }
}

async function isLevelAccessible(memberId, level) {
  const result = await wixData.query('LevelProgress')
    .eq('memberId', memberId).eq('curriculumVersion', VERSION)
    .eq('level', level).limit(2).find(READ);
  if (result.items.length > 1) return false;
  if (!result.items.length) return level === 1;
  return ['Unlocked', 'In progress', 'Completed'].includes(result.items[0].status);
}

function activityView(row, mode) {
  return {
    projectId: row.projectId, level: row.level, mode, status: row.status,
    progressPercent: row.status === 'In progress' ? 0 : 100,
    startedAt: row.startedAt, completedAt: row.completedAt || null
  };
}

async function recordActivity(request, mode) {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await findProfile(auth.member._id);
    if (!profile) return json(404, { error: 'STUDENT_NOT_INITIALIZED' });
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    let body;
    try { body = await request.body.json(); }
    catch { return json(400, { error: 'INVALID_JSON' }); }
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['projectId', 'action'].includes(key)) ||
        typeof body.projectId !== 'string' || body.projectId.length > 100 ||
        !['start', 'complete'].includes(body.action)) {
      return json(400, { error: 'INVALID_ACTIVITY_REQUEST' });
    }
    const project = getCurriculumProject(body.projectId);
    if (!project || !project[mode]) return json(404, { error: 'ACTIVITY_NOT_AVAILABLE' });
    const memberId = auth.member._id;
    if (!await isLevelAccessible(memberId, project.level)) {
      return json(403, { error: 'LEVEL_LOCKED' });
    }
    const collection = mode === 'learning' ? 'LearningProgress' : 'BuildingProgress';
    const projectId = body.projectId;
    const completed = await findMilestone(collection, memberId, projectId, 'done');
    if (completed) return json(200, { activity: activityView(completed, mode) });
    let started = await findMilestone(collection, memberId, projectId, 'start');
    if (!started) {
      if (body.action === 'complete') return json(409, { error: 'ACTIVITY_NOT_STARTED' });
      const now = new Date();
      const record = {
        _id: milestoneId(memberId, projectId, 'start'),
        memberId, projectId, level: project.level, curriculumVersion: VERSION,
        status: 'In progress', startedAt: now
      };
      if (mode === 'learning') {
        record.progressPercent = 0;
        record.lastActivityAt = now;
      }
      started = await insertMilestone(collection, record, 'start');
    }
    if (body.action === 'start') {
      const latest = await findMilestone(collection, memberId, projectId, 'done');
      return json(200, { activity: activityView(latest || started, mode) });
    }
    const now = new Date();
    const record = {
      _id: milestoneId(memberId, projectId, 'done'),
      memberId, projectId, level: project.level, curriculumVersion: VERSION,
      status: mode === 'building' && project.building === 'reference' ? 'ReferenceReviewed' : 'Completed',
      startedAt: started.startedAt, completedAt: now
    };
    if (mode === 'learning') {
      record.progressPercent = 100;
      record.lastActivityAt = now;
    }
    // Client claims are not proof of a physical build. Never grant level access
    // here; quiz and challenge validation must run in separate trusted handlers.
    const saved = await insertMilestone(collection, record, 'done');
    return json(200, { activity: activityView(saved, mode) });
  } catch { return failure(); }
}

export async function post_lmsLearning(request) {
  return recordActivity(request, 'learning');
}

export async function post_lmsBuilding(request) {
  return recordActivity(request, 'building');
}

// Return the latest milestone for each activity owned by the current member.
export async function get_lmsProgress() {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await findProfile(auth.member._id);
    if (!profile) return json(404, { error: 'STUDENT_NOT_INITIALIZED' });
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    const result = await Promise.all(['LearningProgress', 'BuildingProgress'].map(collection =>
      wixData.query(collection).eq('memberId', auth.member._id)
        .eq('curriculumVersion', VERSION).limit(1000).find(READ)
    ));
    if (result.some(page => page.hasNext())) throw new Error('PROGRESS_LIMIT_EXCEEDED');
    const activities = result.flatMap((page, i) => {
      const mode = i === 0 ? 'learning' : 'building';
      const latest = new Map();
      for (const row of page.items) {
        const previous = latest.get(row.projectId);
        if (!previous || row.status !== 'In progress') latest.set(row.projectId, row);
      }
      return [...latest.values()].map(row => activityView(row, mode));
    });
    return json(200, { curriculumVersion: VERSION, activities });
  } catch { return failure(); }
}

// Quiz attempts use immutable start and submission records. Client-generated
// request UUIDs are idempotency keys, scoped to the authenticated student.
const QUIZ_COUNT = 5;
const PASS_COUNT = 4;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quizId(memberId, requestId, phase) {
  return memberId + '-' + VERSION + '-' + requestId.toLowerCase() + '-' + phase;
}
async function quizRow(memberId, requestId, phase) {
  const result = await wixData.query('QuizAttempts')
    .eq('_id', quizId(memberId, requestId, phase))
    .eq('memberId', memberId).eq('curriculumVersion', VERSION)
    .limit(1).find(READ);
  return result.items[0] || null;
}
async function insertQuiz(row, requestId, phase) {
  try { return await wixData.insert('QuizAttempts', row, WRITE); }
  catch (error) {
    const existing = await quizRow(row.memberId, requestId, phase);
    if (existing) return existing;
    throw error;
  }
}
function pickQuizQuestions(bank, previous) {
  const chosen = [...new Set(bank.questions.map(q => q.topic))].map(topic => {
    const group = bank.questions.filter(q => q.topic === topic);
    const fresh = group.filter(q => !previous.includes(q.id));
    const pool = fresh.length ? fresh : group;
    return pool[Math.floor(Math.random() * pool.length)];
  });
  if (chosen.length !== QUIZ_COUNT) throw new Error('INVALID_QUIZ_BANK');
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen.map(q => q.id);
}
function publicQuestion(q) {
  return {
    id: q.id, topic: q.topic, prompt: q.prompt, choices: q.choices,
    hint: q.hint, learningSlide: q.learningSlide,
    ...(q.diagram ? { diagram: q.diagram } : {})
  };
}
function questionsFor(bank, ids) {
  const selected = ids.map(id => bank.questions.find(q => q.id === id));
  if (selected.length !== QUIZ_COUNT || selected.some(q => !q) ||
      new Set(ids).size !== QUIZ_COUNT ||
      new Set(selected.map(q => q.topic)).size !== QUIZ_COUNT) {
    throw new Error('INVALID_QUIZ_SELECTION');
  }
  return selected;
}
function quizResult(row, bank) {
  const selected = questionsFor(bank, row.answers.questionIds);
  return {
    projectId: row.quizId, correctCount: row.correctCount,
    questionCount: row.questionCount, scorePercent: row.scorePercent,
    passed: row.passed, submittedAt: row.submittedAt,
    review: selected.map(q => ({
      ...publicQuestion(q), correctIndex: q.correctIndex,
      explanation: q.explanation, selectedIndex: row.answers.selected[q.id]
    }))
  };
}
async function quizContext(request, allowedKeys) {
  const auth = await identity();
  if (auth.error) return auth;
  const profile = await findProfile(auth.member._id);
  if (!profile) return {error: json(404, {error:'STUDENT_NOT_INITIALIZED'})};
  if (!active(profile)) return {error: json(403, {error:'STUDENT_NOT_ACTIVE'})};
  let body;
  try { body = await request.body.json(); }
  catch { return {error: json(400, {error:'INVALID_JSON'})}; }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !allowedKeys.includes(key)) ||
      typeof body.projectId !== 'string' || body.projectId.length > 100 ||
      typeof body.requestId !== 'string' || !UUID_PATTERN.test(body.requestId)) {
    return {error: json(400, {error:'INVALID_QUIZ_REQUEST'})};
  }
  const project = getCurriculumProject(body.projectId);
  const bank = getQuizBank(body.projectId);
  if (!project || !project.learning || !bank) {
    return {error: json(404, {error:'QUIZ_NOT_AVAILABLE'})};
  }
  if (!await isLevelAccessible(auth.member._id, project.level)) {
    return {error: json(403, {error:'LEVEL_LOCKED'})};
  }
  return {memberId:auth.member._id, body, project, bank};
}

export async function post_lmsQuizStart(request) {
  try {
    const ctx = await quizContext(request, ['projectId','requestId']);
    if (ctx.error) return ctx.error;
    const {memberId,body,project,bank} = ctx;
    const done = await quizRow(memberId, body.requestId, 'done');
    if (done) {
      if (done.quizId !== body.projectId) return json(409,{error:'REQUEST_ID_REUSED'});
      return json(200,{state:'submitted',result:quizResult(done,bank)});
    }
    let row = await quizRow(memberId,body.requestId,'start');
    if (!row) {
      const last = await wixData.query('QuizAttempts').eq('memberId',memberId)
        .eq('curriculumVersion',VERSION).eq('quizId',body.projectId)
        .isNotEmpty('submittedAt').descending('submittedAt').limit(1).find(READ);
      const previous = last.items[0]?.answers?.questionIds || [];
      row = await insertQuiz({
        _id:quizId(memberId,body.requestId,'start'),memberId,
        level:project.level,quizId:body.projectId,curriculumVersion:VERSION,
        answers:{questionIds:pickQuizQuestions(bank,previous)},questionCount:QUIZ_COUNT,
        startedAt:new Date()
      },body.requestId,'start');
    }
    if (row.quizId !== body.projectId) return json(409,{error:'REQUEST_ID_REUSED'});
    return json(200,{
      state:'started',requestId:body.requestId,projectId:body.projectId,
      startedAt:row.startedAt,questions:questionsFor(bank,row.answers.questionIds).map(publicQuestion)
    });
  } catch { return failure(); }
}
export async function post_lmsQuizSubmit(request) {
  try {
    const ctx = await quizContext(request,['projectId','requestId','answers']);
    if (ctx.error) return ctx.error;
    const {memberId,body,project,bank} = ctx;
    const start = await quizRow(memberId,body.requestId,'start');
    if (!start || start.quizId !== body.projectId) return json(409,{error:'QUIZ_NOT_STARTED'});
    const done = await quizRow(memberId,body.requestId,'done');
    if (done) return json(200,quizResult(done,bank));
    const selected = questionsFor(bank,start.answers.questionIds);
    const answers = body.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers) ||
        Object.keys(answers).length !== QUIZ_COUNT ||
        selected.some(q => !Object.prototype.hasOwnProperty.call(answers,q.id) ||
          !Number.isInteger(answers[q.id]) || answers[q.id]<0 || answers[q.id]>3)) {
      return json(400,{error:'INVALID_QUIZ_ANSWERS'});
    }
    const correctCount = selected.filter(q => answers[q.id] === q.correctIndex).length;
    const submittedAt = new Date();
    const row = await insertQuiz({
      _id:quizId(memberId,body.requestId,'done'),memberId,
      level:project.level,quizId:body.projectId,curriculumVersion:VERSION,
      answers:{questionIds:start.answers.questionIds,selected:Object.fromEntries(selected.map(q=>[q.id,answers[q.id]]))},
      correctCount,questionCount:QUIZ_COUNT,scorePercent:correctCount*20,
      passed:correctCount>=PASS_COUNT,startedAt:start.startedAt,submittedAt,
      durationSeconds:Math.max(0,Math.floor((submittedAt-new Date(start.startedAt))/1000))
    },body.requestId,'done');
    // The first committed submission wins even across concurrent devices.
    // Only server-side level rules may grant access to the next level.
    return json(200,quizResult(row,bank));
  } catch { return failure(); }
}

// Immutable challenge phases: selection, timer start, finish acknowledgement,
// and submitted assessment. A retry with the same UUID returns its original phase.
function challengeId(memberId, requestId, phase) {
  return memberId + '-' + VERSION + '-' + requestId.toLowerCase() + '-' + phase;
}
async function challengeRow(memberId, requestId, phase) {
  const result = await wixData.query('BuildChallenges')
    .eq('_id', challengeId(memberId,requestId,phase))
    .eq('memberId', memberId).eq('curriculumVersion', VERSION).limit(1).find(READ);
  return result.items[0] || null;
}
async function insertChallenge(row, requestId, phase) {
  try { return await wixData.insert('BuildChallenges', row, WRITE); }
  catch(error) {
    const existing = await challengeRow(row.memberId,requestId,phase);
    if (existing) return existing;
    throw error;
  }
}
async function challengeContext(request, keys) {
  const auth = await identity();
  if (auth.error) return auth;
  const profile = await findProfile(auth.member._id);
  if (!profile) return {error:json(404,{error:'STUDENT_NOT_INITIALIZED'})};
  if (!active(profile)) return {error:json(403,{error:'STUDENT_NOT_ACTIVE'})};
  let body;
  try { body = await request.body.json(); }
  catch { return {error:json(400,{error:'INVALID_JSON'})}; }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(k=>!keys.includes(k)) ||
      typeof body.requestId !== 'string' || !UUID_PATTERN.test(body.requestId) ||
      !Number.isInteger(body.level) || body.level<1 || body.level>6) {
    return {error:json(400,{error:'INVALID_CHALLENGE_REQUEST'})};
  }
  if (!await isLevelAccessible(auth.member._id,body.level)) {
    return {error:json(403,{error:'LEVEL_LOCKED'})};
  }
  return {memberId:auth.member._id,body};
}
function challengeBase(ctx, phase, projectId, variantId, status) {
  return {
    _id:challengeId(ctx.memberId,ctx.body.requestId,phase),
    memberId:ctx.memberId,level:ctx.body.level,projectId,curriculumVersion:VERSION,
    status,timeLimitSeconds:TIME_LIMIT_SECONDS,assessment:{variantId}
  };
}
function sameChallenge(row, selected) {
  return row && row.level===selected.level && row.projectId===selected.projectId &&
    row.assessment?.variantId===selected.assessment?.variantId;
}
function candidateFor(row) {
  return getChallengeCandidates(row.level).find(c=>
    c.projectId===row.projectId && c.variantId===row.assessment?.variantId);
}
function challengeView(row) {
  const candidate=candidateFor(row);
  if (!candidate) throw new Error('CHALLENGE_CANDIDATE_UNAVAILABLE');
  return {level:row.level,projectId:row.projectId,variantId:candidate.variantId,
    sourceUrl:candidate.sourceUrl,imageUrl:candidate.imageUrl,checks:candidate.questions,
    status:row.status,timeLimitSeconds:TIME_LIMIT_SECONDS,
    ...(row.startedAt ? {startedAt:row.startedAt,
      deadline:new Date(new Date(row.startedAt).getTime()+TIME_LIMIT_SECONDS*1000)} : {}),
    ...(row.assessment?.finishedAt ? {finishedAt:row.assessment.finishedAt} : {}),
    ...(row.status==='Submitted' ? {passed:row.passed,criteriaMet:row.criteriaMet,
      elapsedSeconds:row.elapsedSeconds,overtimeSeconds:row.overtimeSeconds,
      submittedAt:row.submittedAt,selfReported:true} : {})};
}
async function selectedChallenge(ctx) {
  const row=await challengeRow(ctx.memberId,ctx.body.requestId,'selected');
  if (!row || row.level!==ctx.body.level || !candidateFor(row)) return null;
  return row;
}
export async function post_lmsChallengeDiscover(request) {
  try {
    const ctx=await challengeContext(request,['level','requestId','retryRequestId']);
    if(ctx.error)return ctx.error;
    const {memberId,body}=ctx;
    const existing=await challengeRow(memberId,body.requestId,'selected');
    if(existing){
      if(existing.level!==body.level)return json(409,{error:'REQUEST_ID_REUSED'});
      return json(200,challengeView(existing));
    }
    const candidates=getChallengeCandidates(body.level);
    if(!candidates.length)return json(503,{error:'CHALLENGE_POOL_NOT_READY'});
    let candidate;
    if(body.retryRequestId!==undefined){
      if(typeof body.retryRequestId!=='string'||!UUID_PATTERN.test(body.retryRequestId))
        return json(400,{error:'INVALID_RETRY_ID'});
      const previous=await challengeRow(memberId,body.retryRequestId,'submitted');
      if(!previous||previous.level!==body.level)return json(409,{error:'RETRY_NOT_AVAILABLE'});
      candidate=candidateFor(previous);
      if(!candidate)return json(409,{error:'RETRY_CANDIDATE_UNAVAILABLE'});
    }else{
      // Draw uniformly over projects, then choose an approved variant.
      const projects=[...new Set(candidates.map(c=>c.projectId))];
      const id=projects[Math.floor(Math.random()*projects.length)];
      const variants=candidates.filter(c=>c.projectId===id);
      candidate=variants[Math.floor(Math.random()*variants.length)];
    }
    const row=await insertChallenge(challengeBase(ctx,'selected',candidate.projectId,candidate.variantId,'Selected'),body.requestId,'selected');
    if(row.level!==body.level)return json(409,{error:'REQUEST_ID_REUSED'});
    return json(200,challengeView(row));
  }catch{return failure();}
}
export async function post_lmsChallengeStart(request) {
  try {
    const ctx=await challengeContext(request,['level','requestId']);
    if(ctx.error)return ctx.error;
    const selected=await selectedChallenge(ctx);
    if(!selected)return json(409,{error:'CHALLENGE_NOT_SELECTED'});
    const base=challengeBase(ctx,'started',selected.projectId,selected.assessment.variantId,'Building');
    const row=await challengeRow(ctx.memberId,ctx.body.requestId,'started')||
      await insertChallenge({...base,startedAt:new Date()},ctx.body.requestId,'started');
    if(!sameChallenge(row,selected))return json(409,{error:'CHALLENGE_MISMATCH'});
    return json(200,challengeView(row));
  }catch{return failure();}
}
export async function post_lmsChallengeFinish(request) {
  try{
    const ctx=await challengeContext(request,['level','requestId','acknowledgedFinish']);
    if(ctx.error)return ctx.error;
    if(typeof ctx.body.acknowledgedFinish!=='boolean')return json(400,{error:'INVALID_FINISH'});
    const selected=await selectedChallenge(ctx);
    const start=await challengeRow(ctx.memberId,ctx.body.requestId,'started');
    if(!selected||!sameChallenge(start,selected))return json(409,{error:'CHALLENGE_NOT_STARTED'});
    const base=challengeBase(ctx,'finished',start.projectId,start.assessment.variantId,'Assessment');
    const row=await challengeRow(ctx.memberId,ctx.body.requestId,'finished')||
      await insertChallenge({...base,startedAt:start.startedAt,assessment:{
        ...base.assessment,finishedAt:new Date().toISOString(),
        acknowledgedFinish:ctx.body.acknowledgedFinish}},ctx.body.requestId,'finished');
    if(!sameChallenge(row,selected))return json(409,{error:'CHALLENGE_MISMATCH'});
    return json(200,challengeView(row));
  }catch{return failure();}
}
export async function post_lmsChallengeSubmit(request) {
  try{
    const ctx=await challengeContext(request,['level','requestId','checks']);
    if(ctx.error)return ctx.error;
    const selected=await selectedChallenge(ctx);
    const finished=await challengeRow(ctx.memberId,ctx.body.requestId,'finished');
    if(!selected||!sameChallenge(finished,selected))return json(409,{error:'CHALLENGE_NOT_FINISHED'});
    const existing=await challengeRow(ctx.memberId,ctx.body.requestId,'submitted');
    if(existing){
      if(!sameChallenge(existing,selected))return json(409,{error:'CHALLENGE_MISMATCH'});
      return json(200,challengeView(existing));
    }
    if(!Array.isArray(ctx.body.checks)||ctx.body.checks.length!==5||
      !ctx.body.checks.every(c=>typeof c==='boolean'))return json(400,{error:'INVALID_CHECKS'});
    const score=evaluateFinalBuild(new Date(finished.startedAt),
      new Date(finished.assessment.finishedAt),ctx.body.checks,finished.assessment.acknowledgedFinish);
    const base=challengeBase(ctx,'submitted',finished.projectId,finished.assessment.variantId,'Submitted');
    const row=await insertChallenge({...base,...score,startedAt:finished.startedAt,submittedAt:new Date(),
      assessment:{...base.assessment,...score.assessment,finishedAt:finished.assessment.finishedAt}},
      ctx.body.requestId,'submitted');
    if(!sameChallenge(row,selected))return json(409,{error:'CHALLENGE_MISMATCH'});
    return json(200,challengeView(row));
  }catch{return failure();}
}
export async function post_lmsChallengeResume(request) {
  try{
    const ctx=await challengeContext(request,['level','requestId']);
    if(ctx.error)return ctx.error;
    const selected=await selectedChallenge(ctx);
    if(!selected)return json(404,{error:'CHALLENGE_NOT_FOUND'});
    for(const phase of ['submitted','finished','started']){
      const row=await challengeRow(ctx.memberId,ctx.body.requestId,phase);
      if(row){
        if(!sameChallenge(row,selected))return json(409,{error:'CHALLENGE_MISMATCH'});
        return json(200,challengeView(row));
      }
    }
    return json(200,challengeView(selected));
  }catch{return failure();}
}

// Proposed completion policy, deliberately read-only until the owner confirms
// thresholds and the full verified quiz/candidate migrations have passed QA.
async function levelReadiness(memberId, level) {
  const projects = getCurriculumProjects(level);
  const learningIds = projects.filter(p => p.learning).map(p => p.projectId);
  const buildingIds = projects.filter(p => p.building === 'manual').map(p => p.projectId);
  const quizIds = learningIds;
  const candidateRows = getChallengeCandidates(level);
  const availableQuizIds = quizIds.filter(id => Boolean(getQuizBank(id)));
  const scoped = collection => wixData.query(collection)
    .eq('memberId', memberId).eq('curriculumVersion', VERSION).eq('level', level);
  const [learning,building,quizzes,challenge] = await Promise.all([
    scoped('LearningProgress').eq('status','Completed').limit(1000).distinct('projectId', READ),
    scoped('BuildingProgress').eq('status','Completed').limit(1000).distinct('projectId', READ),
    scoped('QuizAttempts').eq('passed',true).isNotEmpty('submittedAt').limit(1000).distinct('quizId', READ),
    scoped('BuildChallenges').eq('status','Submitted').eq('passed',true).limit(1).find(READ)
  ]);
  if ([learning,building,quizzes].some(result => result.hasNext())) throw new Error('INCOMPLETE_PROGRESS_QUERY');
  const measure = (required, actual) => {
    const done = new Set(actual);
    const missing = required.filter(id => !done.has(id));
    return { required:required.length, completed:required.length-missing.length,
      satisfied:required.length>0 && missing.length===0, remainingProjectIds:missing };
  };
  const requirements = {
    learning:measure(learningIds,learning.items),
    building:measure(buildingIds,building.items),
    quizzes:measure(quizIds,quizzes.items),
    challenge:{ satisfied:challenge.items.length>0 }
  };
  const quizCoverageComplete = availableQuizIds.length===quizIds.length && quizIds.length>0;
  const coverage = {
    quizBanksAvailable:availableQuizIds.length, quizBanksRequired:quizIds.length,
    quizCoverageComplete,
    challengeCandidateVariants:candidateRows.length,
    // No level's full approved candidate inventory has been certified yet.
    challengeCoverageVerified:false
  };
  const requirementsMet = Object.values(requirements).every(r=>r.satisfied);
  return {
    level, nextLevel:level<6?level+1:null,
    policy:'proposed-all-activities-and-final-build-v1',
    requirements, coverage, requirementsMet,
    unlockEnabled:false,
    blockers:[
      ...(!quizCoverageComplete?['QUIZ_MIGRATION_INCOMPLETE']:[]),
      'CHALLENGE_POOL_VERIFICATION_PENDING',
      'LEVEL_POLICY_CONFIRMATION_PENDING',
      'RUNTIME_QA_PENDING'
    ]
  };
}

export async function post_lmsLevelReadiness(request) {
  try {
    const auth = await identity();
    if (auth.error) return auth.error;
    const profile = await findProfile(auth.member._id);
    if (!profile) return json(404,{error:'STUDENT_NOT_INITIALIZED'});
    if (!active(profile)) return json(403,{error:'STUDENT_NOT_ACTIVE'});
    let body;
    try { body = await request.body.json(); }
    catch { return json(400,{error:'INVALID_JSON'}); }
    if (!body || typeof body!=='object' || Array.isArray(body) ||
        Object.keys(body).length!==1 || !Number.isInteger(body.level) ||
        body.level<1 || body.level>6) {
      return json(400,{error:'INVALID_LEVEL_REQUEST'});
    }
    if (!await isLevelAccessible(auth.member._id,body.level)) {
      return json(403,{error:'LEVEL_LOCKED'});
    }
    // No LevelProgress writes: fail closed even if every pilot task is passed.
    return json(200,await levelReadiness(auth.member._id,body.level));
  } catch { return failure(); }
}

// J3 isolated sandbox inbox. POST only.
export async function post_hitpaySandbox(request) { return handleSandboxWebhook(request); }
