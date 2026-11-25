import { response } from 'wix-http-functions';
import { members } from 'wix-members.v2';
import wixData from 'wix-data';
import { getCurriculumProject } from 'backend/curriculum';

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
    scoped('QuizAttempts').limit(1).find(READ),
    scoped('BuildChallenges').limit(1).find(READ),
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
